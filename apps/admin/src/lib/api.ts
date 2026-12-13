/**
 * Typed client for the admin routes of services/api (`/admin/*`).
 *
 * Every call goes to `/api/...` on this site's own origin. In production the Pages Function
 * (functions/api/[[path]].ts) forwards it to the API Worker, and Cloudflare Access has already
 * added the `Cf-Access-Jwt-Assertion` header that the API checks. In local dev the Vite proxy
 * forwards to wrangler dev and adds that header from ADMIN_ACCESS_JWT (see apps/admin/README.md).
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
    throw new ApiError(res.status, code)
  }
  return data as T
}

export type UserQuery = { q?: string; status?: AccountStatus; limit?: number }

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
    case 'admin_access_required':
      return 'Admin sign-in is missing or has expired. Reload the page to sign in with Cloudflare Access again.'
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
