/**
 * Line-based USB serial console for a flashed FfocwsB-1 dock (docs/ble-protocol.md, sections 3-4).
 * Opens the port at 115200, reads lines, sends one command per line and waits for its `OK`/`ERR`.
 */

export const feedbackModes = ['buzzer', 'led', 'both', 'off'] as const
export type FeedbackMode = (typeof feedbackModes)[number]
export const buzzerKinds = ['passive', 'active'] as const
export type BuzzerKind = (typeof buzzerKinds)[number]

/** The parsed info line: `FfocwsB-1 <version> <feedback> id=<dockId> paired=<0|1>`. */
export type DockInfo = {
  board: string
  version: string
  feedback: string
  id: string
  paired: boolean
  raw: string
}

/** Parses an info line, with or without the `OK ` (reply) or `FFOCWS ` (boot banner) prefix. */
export function parseInfoLine(line: string): DockInfo | null {
  const raw = line.trim().replace(/^(OK|FFOCWS)\s+/, '')
  const [board, version, feedback, ...rest] = raw.split(/\s+/)
  if (!board || !version || !feedback) return null
  const kv = new Map<string, string>()
  for (const part of rest) {
    const eq = part.indexOf('=')
    if (eq > 0) kv.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const id = kv.get('id')?.toLowerCase()
  if (!id || !/^[0-9a-f]{12}$/.test(id)) return null
  return { board, version, feedback, id, paired: kv.get('paired') === '1', raw }
}

/** `a1b2c3d4e5f6` -> `A1:B2:C3:D4:E5:F6`. */
export const formatDockId = (id: string) => id.toUpperCase().match(/../g)!.join(':')
/** `a1b2c3d4e5f6` -> `ffocws-E5F6`, the dock's BLE name. */
export const dockName = (id: string) => `ffocws-${id.slice(-4).toUpperCase()}`

/** Lines the firmware prints on its own (boot, NFC reader trouble), not replies to a command. */
const UNSOLICITED_ERR = /^ERR (PN532|BLE)\b/

export class SerialTimeoutError extends Error {}
export class DockCommandError extends Error {}

type Waiter = {
  from: number
  match: (line: string) => boolean
  resolve: (line: string) => void
  reject: (err: Error) => void
}

export class DockSerial {
  private lines: string[] = []
  private waiters: Waiter[] = []
  private partial = ''
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private closed = false
  private readonly decoder = new TextDecoder()
  private readonly encoder = new TextEncoder()
  private readonly port: SerialPort
  private readonly onLine?: (line: string, dir: 'in' | 'out') => void

  private constructor(port: SerialPort, onLine?: (line: string, dir: 'in' | 'out') => void) {
    this.port = port
    this.onLine = onLine
  }

  /** Opens the port and starts reading. Leaves DTR/RTS released so the board runs, not resets. */
  static async open(port: SerialPort, onLine?: (line: string, dir: 'in' | 'out') => void): Promise<DockSerial> {
    await port.open({ baudRate: 115200 })
    await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {})
    const s = new DockSerial(port, onLine)
    void s.readLoop()
    return s
  }

  private async readLoop() {
    while (!this.closed && this.port.readable) {
      this.reader = this.port.readable.getReader()
      try {
        for (;;) {
          const { value, done } = await this.reader.read()
          if (done) break
          if (value) this.push(this.decoder.decode(value, { stream: true }))
        }
      } catch {
        // A framing error or the board resetting; carry on reading unless closed.
      } finally {
        this.reader.releaseLock()
        this.reader = null
      }
    }
  }

  private push(text: string) {
    this.partial += text
    const parts = this.partial.split(/\r?\n/)
    this.partial = parts.pop() ?? ''
    for (const p of parts) {
      const line = p.replace(/\r/g, '').trimEnd()
      if (!line) continue
      this.lines.push(line)
      this.onLine?.(line, 'in')
      const index = this.lines.length - 1
      this.waiters = this.waiters.filter((w) => {
        if (index >= w.from && w.match(line)) {
          w.resolve(line)
          return false
        }
        return true
      })
    }
  }

  /** Position to pass as `from` so that only lines received after this point count. */
  mark(): number {
    return this.lines.length
  }

  /** Waits for a line (received at or after `from`) that matches. */
  waitFor(match: (line: string) => boolean, timeoutMs: number, from = this.mark()): Promise<string> {
    const seen = this.lines.slice(from).find(match)
    if (seen !== undefined) return Promise.resolve(seen)
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        from,
        match,
        resolve: (line) => {
          clearTimeout(timer)
          resolve(line)
        },
        reject: (err) => {
          clearTimeout(timer)
          reject(err)
        },
      }
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter)
        reject(new SerialTimeoutError(`No answer from the board within ${Math.round(timeoutMs / 1000)} s.`))
      }, timeoutMs)
      this.waiters.push(waiter)
    })
  }

  async send(command: string) {
    const writer = this.port.writable!.getWriter()
    try {
      await writer.write(this.encoder.encode(`${command}\n`))
    } finally {
      writer.releaseLock()
    }
    this.onLine?.(command, 'out')
  }

  /** Sends one command and returns its `OK ...` line. Throws DockCommandError on `ERR ...`. */
  async command(command: string, timeoutMs = 3000): Promise<string> {
    const from = this.mark()
    await this.send(command)
    const isReply = (l: string) => l.startsWith('OK') || (l.startsWith('ERR') && !UNSOLICITED_ERR.test(l))
    const line = await this.waitFor(isReply, timeoutMs, from)
    if (line.startsWith('ERR')) throw new DockCommandError(`The board refused “${command.split('=')[0]}”: ${line}`)
    return line
  }

  /** Asks for `info` (retrying, since the board may still be booting) and parses the reply. */
  async info(attempts = 4): Promise<DockInfo> {
    let lastError: unknown
    for (let i = 0; i < attempts; i++) {
      try {
        const line = await this.command('info', 2500)
        const info = parseInfoLine(line)
        if (!info) throw new DockCommandError(`The board’s info line wasn’t recognised: ${line}`)
        return info
      } catch (err) {
        lastError = err
        if (err instanceof DockCommandError) throw err
      }
    }
    throw lastError
  }

  /** Waits for the `FFOCWS ...` boot banner that the board prints after a reboot. */
  waitForBanner(timeoutMs: number, from = this.mark()): Promise<DockInfo | null> {
    return this.waitFor((l) => l.startsWith('FFOCWS '), timeoutMs, from).then(parseInfoLine)
  }

  /** Waits for the `READY` line the firmware prints once setup has finished. */
  waitForReady(timeoutMs: number, from = this.mark()): Promise<boolean> {
    return this.waitFor((l) => l.startsWith('READY'), timeoutMs, from).then(
      () => true,
      () => false,
    )
  }

  async close() {
    if (this.closed) return
    this.closed = true
    for (const w of this.waiters) w.reject(new Error('The USB connection was closed.'))
    this.waiters = []
    await this.reader?.cancel().catch(() => {})
    await this.port.close().catch(() => {})
  }
}
