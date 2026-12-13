/**
 * Typed client for the staff sign-in (`/staff/*`) and admin (`/admin/*`) routes of services/api.
 *
 * Every call goes to `/api/...` on this site's own origin. In production the Pages Function
 * (functions/api/[[path]].ts) forwards it to the API Worker; in local dev the Vite proxy forwards
 * it to wrangler dev. Either way the HttpOnly `ffocws_staff` sign-in cookie belongs to this site
 * and rides along by itself: page scripts never see it.
 */

export const accountStatuses = ['active', 'paused', 'suspended', 'pending_deletion'] as const
export type AccountStatus = (typeof accountStatuses)[number]

export type AdminUser = {
  id: string
  email: string
  language: 'cy' | 'en'
  status: AccountStatus
  statusReason: string | null
  statusChangedAt: string | null
  deletionScheduledAt: string | null
  hasPassword: boolean
  emailVerifiedAt: string | null
  lastSeenAt: string | null
  createdAt: string
}

export type AdminUserDetail = {
  user: AdminUser
  counts: { tokens: number; focusSessions: number }
}

export type Device = {
  mac: string
  board: string
  feedback: 'buzzer' | 'led' | 'both' | 'off'
  firmwareVersion: string
  flashedBy: string
  flashedAt: string
}

export type FirmwareRelease = {
  id: string
  version: string
  board: string
  r2Key: string
  sha256: string
  notes: string | null
  isCurrent: boolean
  createdAt: string
}

/** An error the API answered with (`{ error: code }`), or `network_error` when it didn't answer. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

export const staffRoles = ['owner', 'admin', 'support', 'bench'] as const
export type StaffRole = (typeof staffRoles)[number]

/** Mirrors `permissions` in services/api/src/lib/staff.ts. */
export type Permission =
  | 'customers.view'
  | 'customers.pause'
  | 'customers.password_help'
  | 'customers.suspend'
  | 'customers.delete'
  | 'customers.delete_now'
  | 'devices.view'
  | 'devices.flash'
  | 'devices.unpair'
  | 'firmware.view'
  | 'staff.manage'

export type Staff = {
  id: string
  email: string
  name: string
  role: StaffRole
  disabled: boolean
  lastActiveAt: string | null
  createdAt: string
}

export type StaffMe = { staff: Staff; permissions: Permission[] }

/** Fired when the API says the staff sign-in is gone (expired, signed out elsewhere, access removed). */
export const SIGNED_OUT_EVENT = 'ffocws:staff-signed-out'

export async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'network_error')
  }
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const code =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : 'http_error'
    if (res.status === 401 && code === 'staff_sign_in_required') window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
    throw new ApiError(res.status, code)
  }
  return data as T
}

export type UserQuery = { q?: string; status?: AccountStatus; limit?: number }

export const staffApi = {
  setupStatus: () => request<{ needed: boolean; enabled: boolean }>('GET', '/staff/setup'),
  setup: (input: { setupToken: string; name: string; email: string; password: string }) =>
    request<StaffMe>('POST', '/staff/setup', input),
  signIn: (email: string, password: string) => request<StaffMe>('POST', '/staff/sign-in', { email, password }),
  signOut: () => request<null>('POST', '/staff/sign-out'),
  me: () => request<StaffMe>('GET', '/staff/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/staff/me/password', { currentPassword, newPassword }),
  list: () => request<{ staff: Staff[] }>('GET', '/admin/staff'),
  add: (input: { email: string; name: string; role: StaffRole; password: string }) =>
    request<{ staff: Staff }>('POST', '/admin/staff', input),
  update: (id: string, changes: { name?: string; role?: StaffRole }) =>
    request<{ staff: Staff }>('POST', `/admin/staff/${encodeURIComponent(id)}`, changes),
  disable: (id: string) => request<{ staff: Staff }>('POST', `/admin/staff/${encodeURIComponent(id)}/disable`),
  enable: (id: string) => request<{ staff: Staff }>('POST', `/admin/staff/${encodeURIComponent(id)}/enable`),
  resetPassword: (id: string, password: string) =>
    request<{ ok: true }>('POST', `/admin/staff/${encodeURIComponent(id)}/password`, { password }),
}

export const api = {
  listUsers({ q, status, limit }: UserQuery = {}) {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (status) params.set('status', status)
    if (limit) params.set('limit', String(limit))
    const qs = params.toString()
    return request<{ users: AdminUser[] }>('GET', `/admin/users${qs ? `?${qs}` : ''}`)
  },
  getUser: (id: string) => request<AdminUserDetail>('GET', `/admin/users/${encodeURIComponent(id)}`),
  pause: (id: string, reason?: string) =>
    request<{ user: AdminUser }>('POST', `/admin/users/${encodeURIComponent(id)}/pause`, { reason }),
  suspend: (id: string, reason?: string) =>
    request<{ user: AdminUser }>('POST', `/admin/users/${encodeURIComponent(id)}/suspend`, { reason }),
  resume: (id: string) => request<{ user: AdminUser }>('POST', `/admin/users/${encodeURIComponent(id)}/resume`),
  remove: (id: string, opts: { reason?: string; immediate?: boolean }) =>
    request<{ user: AdminUser } | { deleted: true }>('POST', `/admin/users/${encodeURIComponent(id)}/delete`, opts),
  passwordHelp: (id: string) => request<{ sent: true }>('POST', `/admin/users/${encodeURIComponent(id)}/password-help`),
  listDevices: () => request<{ devices: Device[] }>('GET', '/admin/devices'),
  listFirmware: () => request<{ releases: FirmwareRelease[] }>('GET', '/admin/firmware'),
}

/** Plain-language copy for the API's error codes. */
export function errorMessage(err: unknown): string {
  const code = err instanceof ApiError ? err.code : 'unknown'
  switch (code) {
    case 'staff_sign_in_required':
      return 'Your sign-in has expired. Sign in again to carry on.'
    case 'forbidden':
      return 'Your role doesn’t allow this. Ask an owner if you need it.'
    case 'invalid_credentials':
      return 'That email and password don’t match a staff account.'
    case 'too_many_attempts':
      return 'Too many wrong passwords. Sign-in is locked for 15 minutes.'
    case 'password_too_short':
      return 'Use at least 12 characters for a staff password.'
    case 'password_too_long':
      return 'That password is too long. Use 200 characters or fewer.'
    case 'wrong_password':
      return 'Your current password isn’t right.'
    case 'invalid_email':
      return 'Enter a full email address, like name@example.com.'
    case 'invalid_name':
      return 'Enter a name of 80 characters or fewer.'
    case 'invalid_setup_token':
      return 'That setup code isn’t right. Check the STAFF_SETUP_TOKEN secret you set on the API.'
    case 'setup_disabled':
      return 'Setup isn’t switched on. Set the STAFF_SETUP_TOKEN secret on the API first.'
    case 'setup_done':
      return 'An owner already exists. Sign in instead.'
    case 'email_taken':
      return 'Someone on the team already uses that email.'
    case 'last_owner':
      return 'There must always be at least one owner. Make someone else an owner first.'
    case 'cannot_disable_self':
      return 'You can’t remove your own access.'
    case 'bad_origin':
      return 'This request came from the wrong address. Open the admin from its usual link and try again.'
    case 'network_error':
      return 'The server didn’t answer. Nothing changed. Try again in a moment.'
    case 'not_found':
      return 'That account no longer exists.'
    case 'invalid_transition':
      return 'The account changed since this page loaded, so that action no longer applies. Reload to see its current state.'
    case 'email_throttled':
      return 'An email went to this address very recently. Wait a minute and try again.'
    case 'api_url_not_set':
      return 'The admin site isn’t connected to the API yet (API_URL is not set).'
    case 'invalid_status':
      return 'That status filter isn’t recognised.'
    default:
      return 'Something went wrong on the server. Nothing changed. Try again in a moment.'
  }
}
