import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CheckCircleIcon,
  CircleIcon,
  CircleNotchIcon,
  MinusCircleIcon,
  PrinterIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { FirmwareTable } from '@/components/firmware-table'
import { api } from '@/lib/api'
import { deviceApi, deviceErrorMessage } from '@/lib/device-api'
import {
  DockSerial,
  dockName,
  feedbackModes,
  formatDockId,
  type BuzzerKind,
  type DockInfo,
  type FeedbackMode,
} from '@/lib/dock-serial'
import {
  flashImage,
  HostedImageUnavailableError,
  imageFromFile,
  imageFromRelease,
  readChip,
  type ChipInfo,
  type FirmwareImage,
} from '@/lib/flash'
import { groupCode, printLabel } from '@/lib/label'
import { useStaff } from '@/lib/session'
import { useLoad } from '@/lib/use-load'
import { cn } from '@/lib/utils'

/**
 * Flash and register a FfocwsB-1 dock over USB (docs/ble-protocol.md, section 4). Chrome or Edge
 * on a computer (Web Serial).
 *
 *   1. Connect   chip type and base MAC from the ROM loader, then the running firmware's info line
 *   2. Firmware  a release from the API (download pending, see lib/flash.ts) or a local .bin
 *   3. Settings  feedback mode (saved on the board) and buzzer kind
 *   4. Run       write -> verify (MD5 read-back) -> read dockId -> register (setup code) ->
 *                pair= + feedback= -> check info (paired=1, version, feedback)
 *   5. Label     show the setup code once and print it
 */

const BOARD = 'FfocwsB-1'
const feedbackLabel: Record<FeedbackMode, string> = { buzzer: 'Buzzer', led: 'LED', both: 'Buzzer and LED', off: 'Off' }

type StepId = 'flash' | 'verify' | 'read' | 'register' | 'pair' | 'check'
type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped'
type Step = { id: StepId; label: string; state: StepState; detail?: string }

const stepLabels: Record<StepId, string> = {
  flash: 'Write the firmware',
  verify: 'Verify the flash (MD5 read back from the chip)',
  read: 'Read the dock id',
  register: 'Register with the API and get a setup code',
  pair: 'Send the setup code and settings to the board',
  check: 'Check the board reports paired=1',
}
const stepOrder: StepId[] = ['flash', 'verify', 'read', 'register', 'pair', 'check']

type Result = { info: DockInfo; setupCode: string; owner: string | null }
type LogLine = { text: string; dir: 'in' | 'out' | 'note' }

class StepError extends Error {}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function FlashPage() {
  const supported = typeof navigator !== 'undefined' && 'serial' in navigator
  const canFlash = useStaff().can('devices.flash')
  const [port, setPort] = useState<SerialPort | null>(null)
  const [chip, setChip] = useState<ChipInfo | null>(null)
  const [current, setCurrent] = useState<DockInfo | null | undefined>(undefined)
  const [connectStatus, setConnectStatus] = useState('')
  const [connecting, setConnecting] = useState(false)

  const firmware = useLoad(() => api.listFirmware(), [])
  const [source, setSource] = useState<'release' | 'file'>('release')
  const [releaseId, setReleaseId] = useState<string>()
  const currentRelease = firmware.data?.releases.find((r) => r.isCurrent && r.board === BOARD)
  const chosen = firmware.data?.releases.find((r) => r.id === (releaseId ?? currentRelease?.id))
  const hosted = useLoad(
    () => (source === 'release' && chosen ? imageFromRelease(chosen) : Promise.resolve(null)),
    [source, chosen?.id],
  )
  const [fileImage, setFileImage] = useState<FirmwareImage | null>(null)
  const [fileError, setFileError] = useState('')
  const image = source === 'release' ? (hosted.data ?? null) : fileImage

  const [feedback, setFeedback] = useState<FeedbackMode>('buzzer')
  const [buzzer, setBuzzer] = useState<BuzzerKind | 'keep'>('keep')
  const [skipFlash, setSkipFlash] = useState(false)
  const [eraseAll, setEraseAll] = useState(false)

  const [steps, setSteps] = useState<Step[] | null>(null)
  const [progress, setProgress] = useState(0)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [log, setLog] = useState<LogLine[]>([])
  const [printBlocked, setPrintBlocked] = useState(false)
  const flashed = useRef<FirmwareImage | null>(null)

  const addLog = useCallback((text: string, dir: LogLine['dir'] = 'note') => {
    setLog((l) => [...l.slice(-400), { text, dir }])
  }, [])
  const serialLog = useCallback((line: string, dir: 'in' | 'out') => addLog(line, dir), [addLog])

  async function pickPort(): Promise<SerialPort> {
    if (port) return port
    const p = await navigator.serial.requestPort()
    setPort(p)
    return p
  }

  /** Reads the running firmware's info line, if it has FfocwsB-1 firmware (null if not). */
  async function readCurrentInfo(p: SerialPort): Promise<DockInfo | null> {
    const s = await DockSerial.open(p, serialLog)
    try {
      return await s.info(2)
    } catch {
      return null
    } finally {
      await s.close()
    }
  }

  async function connect() {
    setConnecting(true)
    setConnectStatus('Pick the board in the browser’s port list.')
    try {
      const p = await pickPort()
      setConnectStatus('Reading the chip…')
      const c = await readChip(p, (l) => addLog(l))
      setChip(c)
      setConnectStatus('Asking the firmware for its info line…')
      await sleep(1500)
      const info = await readCurrentInfo(p)
      setCurrent(info)
      if (info && (feedbackModes as readonly string[]).includes(info.feedback)) setFeedback(info.feedback as FeedbackMode)
      setConnectStatus('Connected.')
    } catch (err) {
      setConnectStatus(`Couldn’t connect: ${errText(err)}`)
    } finally {
      setConnecting(false)
    }
  }

  async function chooseFile(file: File | undefined) {
    setFileError('')
    setFileImage(null)
    if (!file) return
    try {
      setFileImage(await imageFromFile(file))
    } catch (err) {
      setFileError(errText(err))
    }
  }

  function startSteps(from: StepId) {
    const fromIndex = stepOrder.indexOf(from)
    setSteps(
      stepOrder.map((id, i) => ({ id, label: stepLabels[id], state: i < fromIndex ? 'skipped' : 'pending' })),
    )
  }
  const mark = (id: StepId, state: StepState, detail?: string) =>
    setSteps((all) => all && all.map((s) => (s.id === id ? { ...s, state, detail } : s)))

  /** Runs the flow from `from`. "read" onward re-registers, which always issues a new code. */
  async function run(from: StepId) {
    setRunning(true)
    setResult(null)
    setProgress(0)
    startSteps(from)
    let step: StepId = from
    let serial: DockSerial | null = null
    try {
      const p = await pickPort()

      if (from === 'flash') {
        if (!image) throw new StepError('Choose the firmware first.')
        step = 'flash'
        mark('flash', 'running', `${image.name} at 0x${image.address.toString(16)}`)
        addLog(`Flashing ${image.name} (${image.kind}, ${image.data.length} bytes) at 0x${image.address.toString(16)}`)
        let verifying = false
        const c = await flashImage(p, image, {
          eraseAll,
          log: (l) => addLog(l),
          onProgress: (f) => {
            setProgress(f)
            if (f >= 1 && !verifying) {
              verifying = true
              mark('flash', 'done', `${image.name} at 0x${image.address.toString(16)}`)
              step = 'verify'
              mark('verify', 'running')
            }
          },
        })
        setChip(c)
        mark('flash', 'done', `${image.name} at 0x${image.address.toString(16)}`)
        step = 'verify'
        mark('verify', 'done', 'MD5 of the flash matches the file.')
        flashed.current = image
        await sleep(1500)
      }

      step = 'read'
      mark('read', 'running')
      serial = await DockSerial.open(p, serialLog)
      // The boot banner may already have gone by while the port was closed; info asks again.
      await serial.waitForBanner(3000, 0).catch(() => null)
      const info = await serial.info()
      if (info.board !== BOARD) throw new StepError(`The board reports “${info.board}”, not ${BOARD}.`)
      const expectVersion = flashed.current?.release?.version
      if (from === 'flash' && expectVersion && info.version !== expectVersion) {
        throw new StepError(`The board runs ${info.version}, but release ${expectVersion} was flashed.`)
      }
      mark('read', 'done', `${formatDockId(info.id)} (${dockName(info.id)}), firmware ${info.version}`)

      step = 'register'
      mark('register', 'running')
      let reg
      try {
        reg = await deviceApi.register({
          deviceId: info.id,
          feedback,
          firmwareVersion: info.version,
          board: info.board,
        })
      } catch (err) {
        throw new StepError(deviceErrorMessage(err))
      }
      const owner = reg.device.owner?.email ?? null
      mark('register', 'done', owner ? `Registered again; still owned by ${owner}.` : 'Registered. Setup code issued.')

      step = 'pair'
      mark('pair', 'running', 'Sending the setup code; the board reboots.')
      const before = serial.mark()
      await serial.command(`pair=${reg.setupCode}`, 4000)
      const banner = await serial.waitForBanner(12000, before).catch(() => null)
      if (!banner) addLog('No boot banner seen after pair=; carrying on.')
      // Let setup finish (BLE starts with the new passkey) before the next command.
      if (!(await serial.waitForReady(8000, before))) addLog('No READY line seen after the reboot; carrying on.')
      const fb = await serial.command(`feedback=${feedback}`)
      if (fb.trim() !== `OK feedback=${feedback}`) throw new StepError(`Unexpected answer to feedback=: ${fb}`)
      if (buzzer !== 'keep') await serial.command(`buzzer=${buzzer}`)
      mark('pair', 'done', `Setup code sent; feedback ${feedbackLabel[feedback].toLowerCase()}${buzzer !== 'keep' ? `, ${buzzer} buzzer` : ''}.`)

      step = 'check'
      mark('check', 'running')
      const after = await serial.info()
      const problems = [
        after.id !== info.id && `id is ${after.id}, expected ${info.id}`,
        !after.paired && 'paired=0',
        after.version !== info.version && `version is ${after.version}`,
        after.feedback !== feedback && `feedback is ${after.feedback}`,
      ].filter(Boolean)
      if (problems.length) throw new StepError(`The board’s info doesn’t match: ${problems.join(', ')}.`)
      mark('check', 'done', after.raw)

      setResult({ info: after, setupCode: reg.setupCode, owner })
      setCurrent(after)
    } catch (err) {
      const msg = err instanceof StepError ? err.message : errText(err)
      mark(step, 'failed', msg)
      addLog(`Failed at “${stepLabels[step]}”: ${msg}`)
    } finally {
      await serial?.close()
      setRunning(false)
    }
  }

  function reset() {
    setSteps(null)
    setResult(null)
    setProgress(0)
    setLog([])
    setCurrent(undefined)
    setChip(null)
    flashed.current = null
  }

  const failedAt = steps?.find((s) => s.state === 'failed')?.id
  const canRetryRegistration =
    !!failedAt && stepOrder.indexOf(failedAt) >= stepOrder.indexOf('read') && !running
  const ready = supported && !running && (skipFlash || !!image)
  const hostedPending = hosted.error instanceof HostedImageUnavailableError

  const imageSummary = useMemo(() => {
    if (!image) return null
    const kb = Math.round(image.data.length / 1024)
    return image.kind === 'factory'
      ? `${image.name}: ${kb} KB, full image (bootloader, partitions and app) written at 0x0.`
      : `${image.name}: ${kb} KB, app only, written at 0x10000.`
  }, [image])

  if (!canFlash) {
    return (
      <Card>
        <p>Your role can see firmware but can’t flash or register boards. Ask an owner for a role that can.</p>
      </Card>
    )
  }

  if (!supported) {
    return (
      <Card>
        <p>This browser can’t use USB serial. Open admin in Chrome or Edge on a computer.</p>
      </Card>
    )
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {/* 1. Connect */}
      <Card className="flex flex-col items-start gap-3">
        <CardTitle>1 · Connect the board over USB</CardTitle>
        <p className="text-ink-muted">
          Plug the dock’s ESP32 into this computer with a data USB cable. If connecting times out, hold the board’s
          BOOT button while you press Connect.
        </p>
        <div className="flex items-center gap-3">
          <Button onClick={connect} disabled={connecting || running}>
            {chip ? 'Connect again' : 'Connect'}
          </Button>
          {connectStatus && (
            <p className="text-ink-muted" role="status">
              {connectStatus}
            </p>
          )}
        </div>
        {chip && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-ink-muted">Chip</dt>
            <dd className="font-semibold">{chip.chip}</dd>
            <dt className="text-ink-muted">Base MAC</dt>
            <dd className="font-semibold tabular-nums">
              {chip.mac} <span className="font-normal text-ink-muted">(not the dock id; that comes from the firmware)</span>
            </dd>
            <dt className="text-ink-muted">Firmware</dt>
            <dd className="font-semibold">
              {current === undefined
                ? '—'
                : current
                  ? `${current.board} ${current.version}, ${current.feedback}, ${current.paired ? 'paired' : 'not paired'} (${formatDockId(current.id)})`
                  : 'No FfocwsB-1 firmware answered (a new board, or it’s still booting).'}
            </dd>
          </dl>
        )}
      </Card>

      {/* 2. Firmware */}
      <Card className="flex flex-col gap-3">
        <CardTitle>2 · Choose the firmware</CardTitle>
        <div role="radiogroup" aria-label="Firmware source" className="flex flex-wrap gap-4">
          {(
            [
              ['release', 'A release from the API'],
              ['file', 'A .bin file on this computer'],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex items-center gap-2">
              <input
                type="radio"
                name="source"
                className="size-4 accent-[var(--ff-ink)]"
                checked={source === v}
                onChange={() => setSource(v)}
                disabled={running}
              />
              {label}
            </label>
          ))}
        </div>

        {source === 'release' ? (
          <div className="flex flex-col gap-3">
            <FirmwareTable load={firmware} selected={chosen?.id} onSelect={(r) => setReleaseId(r.id)} />
            {chosen && hosted.loading && <p className="text-ink-muted">Downloading {chosen.version}…</p>}
            {hostedPending && (
              <Notice tone="warn">
                Downloading release binaries isn’t wired up in the API yet (it needs{' '}
                <code>GET /admin/firmware/:id/image</code> to stream the file from R2). Choose “A .bin file on this
                computer” for now.
              </Notice>
            )}
            {hosted.error !== undefined && !hostedPending && <Notice tone="warn">{errText(hosted.error)}</Notice>}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <input
              type="file"
              accept=".bin,application/octet-stream"
              disabled={running}
              onChange={(e) => void chooseFile(e.target.files?.[0])}
              className="text-[14px] file:mr-3 file:h-10 file:rounded-md file:border-0 file:bg-chalk-100 file:px-4 file:font-semibold"
            />
            <p className="text-[13px] text-ink-muted">
              Use <code>firmware.factory.bin</code> from the firmware build (<code>pio run</code> or the CI artifact) for
              a new board. <code>firmware.bin</code> (app only) is only for re-flashing a board that already runs
              FfocwsB-1.
            </p>
            {fileError && <Notice tone="warn">{fileError}</Notice>}
          </div>
        )}
        {imageSummary && (
          <p className="text-ink-muted">
            {imageSummary} <span className="font-mono text-[12px]">sha256 {image!.sha256.slice(0, 12)}…</span>
          </p>
        )}
        {image?.kind === 'app' && current === null && (
          <Notice tone="warn">
            This is an app-only image and the board isn’t running FfocwsB-1 yet. Use firmware.factory.bin, or the board
            may not boot.
          </Notice>
        )}
      </Card>

      {/* 3. Settings */}
      <Card className="flex flex-col gap-4">
        <CardTitle>3 · Dock settings (saved on the board)</CardTitle>
        <fieldset className="flex flex-col gap-2" disabled={running}>
          <legend className="mb-2 font-semibold">Feedback when a phone is placed or lifted</legend>
          <div className="flex flex-wrap gap-2">
            {feedbackModes.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={feedback === m}
                onClick={() => setFeedback(m)}
                className={cn(
                  'h-10 rounded-md px-4 font-semibold',
                  feedback === m ? 'bg-ink text-chalk-100' : 'bg-chalk-100 hover:bg-chalk-300',
                )}
              >
                {feedbackLabel[m]}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-wrap items-center gap-3">
          <span className="font-semibold">Buzzer fitted</span>
          <select
            value={buzzer}
            disabled={running}
            onChange={(e) => setBuzzer(e.target.value as BuzzerKind | 'keep')}
            className="h-10 rounded-md bg-chalk-100 px-3"
          >
            <option value="keep">Leave as the board has it</option>
            <option value="passive">Passive piezo</option>
            <option value="active">Active buzzer</option>
          </select>
        </label>
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--ff-ink)]"
              checked={skipFlash}
              disabled={running}
              onChange={(e) => setSkipFlash(e.target.checked)}
            />
            Don’t flash: the board already runs the right firmware (register and pair only)
          </label>
          <label className={cn('flex items-center gap-2', skipFlash && 'opacity-45')}>
            <input
              type="checkbox"
              className="size-4 accent-[var(--ff-ink)]"
              checked={eraseAll}
              disabled={running || skipFlash}
              onChange={(e) => setEraseAll(e.target.checked)}
            />
            Erase the whole flash first (refurbished board: clears its old setup code, bonds and settings)
          </label>
        </div>
      </Card>

      {/* 4. Run */}
      <Card className="flex flex-col items-start gap-4">
        <CardTitle>4 · {skipFlash ? 'Register and pair' : 'Flash, register and pair'}</CardTitle>
        <p className="text-ink-muted">
          Registering issues a new 6-digit setup code. It is shown once, so print the label before leaving this page.
          Registering a board again replaces its old code but keeps its owner.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void run(skipFlash ? 'read' : 'flash')} disabled={!ready}>
            {running ? 'Working…' : skipFlash ? 'Register and pair' : 'Flash and register'}
          </Button>
          {canRetryRegistration && (
            <Button variant="secondary" className="bg-chalk-100" onClick={() => void run('read')}>
              Register and pair again
            </Button>
          )}
        </div>
        {!skipFlash && !image && <p className="text-[13px] text-ink-muted">Choose the firmware in step 2 first.</p>}

        {steps && (
          <ol className="flex w-full flex-col gap-2" aria-live="polite">
            {steps.map((s) => (
              <li key={s.id} className="flex items-start gap-3">
                <StepIcon state={s.state} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('font-medium', s.state === 'skipped' && 'text-ink-muted line-through')}>
                    {s.label}
                  </span>
                  {s.id === 'flash' && s.state === 'running' && (
                    <progress className="mt-1 h-2 w-full max-w-md accent-[var(--ff-ink)]" value={progress} max={1} />
                  )}
                  {s.detail && (
                    <span className={cn('text-[13px] break-words', s.state === 'failed' ? 'font-semibold' : 'text-ink-muted')}>
                      {s.detail}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        {failedAt && !running && (
          <Notice tone="warn">
            {stepOrder.indexOf(failedAt) >= stepOrder.indexOf('register')
              ? 'Any setup code issued in this run is not usable. Run “Register and pair again”: it issues a fresh code.'
              : 'Check the cable and port, then try again. If the board won’t connect, hold BOOT while starting.'}
          </Notice>
        )}
        {log.length > 0 && (
          <details className="w-full">
            <summary className="cursor-pointer text-[13px] text-ink-muted">Serial log ({log.length} lines)</summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-chalk-100 p-3 font-mono text-[12px] leading-5">
              {log
                .map((l) => (l.dir === 'out' ? `> ${l.text}` : l.dir === 'in' ? `  ${l.text}` : `# ${l.text}`))
                .join('\n')}
            </pre>
          </details>
        )}
      </Card>

      {/* 5. Label */}
      {result && (
        <Card className="flex flex-col items-start gap-4">
          <CardTitle>5 · Setup code for the box</CardTitle>
          <div className="flex flex-wrap items-end gap-8">
            <div>
              <p className="text-[13px] text-ink-muted">Setup code (shown only now)</p>
              <p className="font-mono text-[40px] leading-none font-bold tracking-[0.08em] tabular-nums">
                {groupCode(result.setupCode)}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-ink-muted">Name</dt>
              <dd className="font-semibold">{dockName(result.info.id)}</dd>
              <dt className="text-ink-muted">Dock id</dt>
              <dd className="font-mono text-[13px]">{formatDockId(result.info.id)}</dd>
              <dt className="text-ink-muted">Firmware</dt>
              <dd>
                {result.info.version}, {feedbackLabel[result.info.feedback as FeedbackMode] ?? result.info.feedback}
              </dd>
              {result.owner && (
                <>
                  <dt className="text-ink-muted">Owner</dt>
                  <dd>{result.owner} (unchanged)</dd>
                </>
              )}
            </dl>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setPrintBlocked(!printLabel(result.info.id, result.setupCode))}>
              <PrinterIcon aria-hidden /> Print label
            </Button>
            <Button variant="secondary" className="bg-chalk-100" onClick={reset}>
              Flash another board
            </Button>
          </div>
          {printBlocked && (
            <Notice tone="warn">The browser blocked the label window. Allow pop-ups for this site and try again.</Notice>
          )}
        </Card>
      )}
    </div>
  )
}

function StepIcon({ state }: { state: StepState }) {
  const common = { size: 20, 'aria-hidden': true, className: 'mt-0.5 shrink-0' } as const
  switch (state) {
    case 'done':
      return <CheckCircleIcon {...common} weight="fill" />
    case 'running':
      return <CircleNotchIcon {...common} className={cn(common.className, 'animate-spin')} />
    case 'failed':
      return <WarningCircleIcon {...common} weight="fill" className={cn(common.className, 'text-brand')} />
    case 'skipped':
      return <MinusCircleIcon {...common} className={cn(common.className, 'text-ink-muted')} />
    default:
      return <CircleIcon {...common} className={cn(common.className, 'text-ink-muted')} />
  }
}

function Notice({ tone, children }: { tone: 'warn'; children: ReactNode }) {
  return (
    <div role={tone === 'warn' ? 'alert' : undefined} className="flex w-full items-start gap-3 rounded-md bg-chalk-300 p-3">
      <WarningCircleIcon size={20} weight="fill" aria-hidden className="mt-0.5 shrink-0" />
      <div className="text-[14px]">{children}</div>
    </div>
  )
}
