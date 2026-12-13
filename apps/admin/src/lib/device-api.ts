/** Admin device routes used by the Flash page (docs/ble-protocol.md, section 4). */
import { ApiError, request } from '@/lib/api'
import type { FeedbackMode } from '@/lib/dock-serial'

/** A dock as `POST /admin/devices` answers it. `id` is the 12-hex dockId, `mac` the colon form. */
export type AdminDevice = {
  id: string
  mac: string
  board: string
  feedback: FeedbackMode
  firmwareVersion: string
  name: string | null
  userId: string | null
  owner: { id: string; email: string; name: string | null } | null
  pairedAt: string | null
  setupCodeSetAt: string
  flashedBy: string
  flashedAt: string
}

export type Registration = { device: AdminDevice; setupCode: string }

export const deviceApi = {
  /** Registers a flashed dock (or re-registers it) and returns a new setup code, shown only this once. */
  register: (body: { deviceId: string; feedback: FeedbackMode; firmwareVersion: string; board: string }) =>
    request<Registration>('POST', '/admin/devices', body),
}

/** Plain-language copy for errors from the device routes. */
export function deviceErrorMessage(err: unknown): string {
  const code = err instanceof ApiError ? err.code : 'unknown'
  switch (code) {
    case 'invalid_device_id':
      return 'The API didn’t accept the board’s id. Check the info line in the log.'
    case 'invalid_feedback':
      return 'The API didn’t accept that feedback mode.'
    case 'invalid_firmware_version':
      return 'The API didn’t accept the firmware version the board reported.'
    case 'invalid_board':
      return 'The API didn’t accept the board type the board reported.'
    case 'staff_sign_in_required':
      return 'Your staff sign-in has expired. Sign in again, then run “Register and pair again”.'
    case 'forbidden':
      return 'Your role can’t register boards. Ask an owner for a role that can flash boards.'
    case 'network_error':
      return 'The server didn’t answer, so the board wasn’t registered. Try again.'
    default:
      return err instanceof ApiError
        ? `Registration failed on the server (${err.code}). Try again.`
        : err instanceof Error
          ? err.message
          : String(err)
  }
}
