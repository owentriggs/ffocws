/**
 * Flashing a FfocwsB-1 (classic ESP32) over Web Serial with esptool-js.
 *
 * Two image kinds are accepted:
 *  - **factory** (`firmware.factory.bin` from `pio run`): bootloader + partition table + app,
 *    written at 0x0. Use this for a new board, because the firmware uses the `min_spiffs`
 *    partition table and a board straight from the factory has a different one.
 *  - **app** (`firmware.bin`): the app alone, written at 0x10000. Only for a board that already
 *    has the FfocwsB-1 bootloader and partition table (a re-flash).
 */
import { ESPLoader, Transport, type IEspLoaderTerminal } from 'esptool-js'
import type { FirmwareRelease } from '@/lib/api'
import { md5Hex } from '@/lib/md5'

export type ImageKind = 'factory' | 'app'

export type FirmwareImage = {
  name: string
  data: Uint8Array
  kind: ImageKind
  address: number
  sha256: string
  source: 'release' | 'file'
  release?: FirmwareRelease
}

const ESP_IMAGE_MAGIC = 0xe9

/** Works out where an image goes from its contents. Throws if it isn't an ESP32 image. */
export function detectImage(data: Uint8Array): { kind: ImageKind; address: number } {
  const isFactory =
    data.length > 0x10000 &&
    data[0x1000] === ESP_IMAGE_MAGIC && // bootloader at 0x1000
    data[0x8000] === 0xaa && // partition table at 0x8000
    data[0x8001] === 0x50
  if (isFactory) return { kind: 'factory', address: 0x0 }
  if (data[0] === ESP_IMAGE_MAGIC) return { kind: 'app', address: 0x10000 }
  throw new Error('This file isn’t an ESP32 firmware image. Choose firmware.factory.bin (or firmware.bin).')
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function imageFromFile(file: File): Promise<FirmwareImage> {
  const data = new Uint8Array(await file.arrayBuffer())
  return { name: file.name, data, ...detectImage(data), sha256: await sha256Hex(data), source: 'file' }
}

/** The API has no download route for release binaries yet (see services/api/src/routes/firmware.ts). */
export class HostedImageUnavailableError extends Error {
  constructor() {
    super('Downloading release binaries from the API isn’t available yet. Choose a local .bin file instead.')
  }
}

/**
 * Downloads a release's binary through the admin API and checks it against the recorded SHA-256.
 * PENDING: expects `GET /admin/firmware/:id/image` (streams the R2 object at `release.r2Key`),
 * which the API doesn't serve yet; until it does this throws HostedImageUnavailableError.
 */
export async function imageFromRelease(release: FirmwareRelease): Promise<FirmwareImage> {
  let res: Response
  try {
    res = await fetch(`/api/admin/firmware/${encodeURIComponent(release.id)}/image`, { credentials: 'same-origin' })
  } catch {
    throw new Error('The server didn’t answer. Try again in a moment, or choose a local .bin file.')
  }
  const type = res.headers.get('Content-Type') ?? ''
  if (res.status === 404 || res.status === 405 || (res.ok && type.includes('json'))) throw new HostedImageUnavailableError()
  if (res.status === 401) throw new Error('Admin sign-in has expired. Reload the page to sign in again.')
  if (!res.ok) throw new Error(`Couldn’t download the firmware (HTTP ${res.status}).`)
  const data = new Uint8Array(await res.arrayBuffer())
  const sha256 = await sha256Hex(data)
  if (sha256 !== release.sha256.toLowerCase()) {
    throw new Error('The downloaded firmware doesn’t match the release’s SHA-256. Nothing was flashed.')
  }
  const name = release.r2Key.split('/').pop() ?? `${release.board}-${release.version}.bin`
  return { name, data, ...detectImage(data), sha256, source: 'release', release }
}

export type ChipInfo = { chip: string; mac: string }

function terminal(log: (line: string) => void): IEspLoaderTerminal {
  let pending = ''
  return {
    clean: () => {},
    write: (data) => {
      pending += data
    },
    writeLine: (data) => {
      log(pending + data)
      pending = ''
    },
  }
}

async function withLoader<T>(port: SerialPort, log: (line: string) => void, fn: (l: ESPLoader) => Promise<T>) {
  const transport = new Transport(port)
  const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal: terminal(log) })
  try {
    return await fn(loader)
  } finally {
    await transport.disconnect().catch(() => {})
  }
}

async function checkChip(loader: ESPLoader): Promise<ChipInfo> {
  const chip = await loader.main()
  if (loader.chip.CHIP_NAME !== 'ESP32') {
    throw new Error(`This is an ${loader.chip.CHIP_NAME}. FfocwsB-1 firmware is built for the classic ESP32.`)
  }
  const mac = await loader.chip.readMac(loader)
  return { chip, mac }
}

/** Reads the chip type and base MAC, then resets the board so its firmware runs. */
export function readChip(port: SerialPort, log: (line: string) => void): Promise<ChipInfo> {
  return withLoader(port, log, async (loader) => {
    const info = await checkChip(loader)
    await loader.after('hard_reset')
    return info
  })
}

/**
 * Writes the image, then has the ROM loader read it back and compare MD5s (esptool-js throws
 * "MD5 of file does not match data in flash!" if it differs), then resets the board.
 * Flash mode, frequency and size are kept as built, so the bytes written are the file's bytes.
 */
export function flashImage(
  port: SerialPort,
  image: FirmwareImage,
  opts: { eraseAll: boolean; onProgress: (fraction: number) => void; log: (line: string) => void },
): Promise<ChipInfo> {
  return withLoader(port, opts.log, async (loader) => {
    const info = await checkChip(loader)
    await loader.writeFlash({
      fileArray: [{ data: image.data, address: image.address }],
      flashMode: 'keep',
      flashFreq: 'keep',
      flashSize: 'keep',
      eraseAll: opts.eraseAll,
      compress: true,
      reportProgress: (_i, written, total) => opts.onProgress(total ? written / total : 0),
      calculateMD5Hash: md5Hex,
    })
    await loader.after('hard_reset')
    return info
  })
}
