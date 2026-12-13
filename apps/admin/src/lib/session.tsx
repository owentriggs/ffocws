import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, SIGNED_OUT_EVENT, staffApi, type Permission, type StaffMe } from '@/lib/api'

/**
 * Who is signed in to the admin. `checking` while the first /staff/me call is out;
 * `signedOut` shows the sign-in page; `error` when the API couldn't be reached at all.
 */
export type SessionState =
  | { kind: 'checking' }
  | { kind: 'signedOut'; expired?: boolean }
  | { kind: 'error'; error: unknown }
  | { kind: 'signedIn'; me: StaffMe }

type SessionValue = {
  state: SessionState
  signedIn: (me: StaffMe) => void
  signOut: () => Promise<void>
  retry: () => void
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ kind: 'checking' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let current = true
    staffApi.me().then(
      (me) => current && setState({ kind: 'signedIn', me }),
      (err: unknown) => {
        if (!current) return
        if (err instanceof ApiError && err.status === 401) setState({ kind: 'signedOut' })
        else setState({ kind: 'error', error: err })
      },
    )
    return () => {
      current = false
    }
  }, [tick])

  // Any API call that finds the sign-in gone sends the person back to the sign-in page.
  useEffect(() => {
    const onSignedOut = () => setState((s) => (s.kind === 'signedIn' ? { kind: 'signedOut', expired: true } : s))
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut)
  }, [])

  const signedIn = useCallback((me: StaffMe) => setState({ kind: 'signedIn', me }), [])
  const signOut = useCallback(async () => {
    await staffApi.signOut().catch(() => {})
    setState({ kind: 'signedOut' })
  }, [])
  const retry = useCallback(() => {
    setState({ kind: 'checking' })
    setTick((t) => t + 1)
  }, [])

  const value = useMemo(() => ({ state, signedIn, signOut, retry }), [state, signedIn, signOut, retry])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext)
  if (!v) throw new Error('useSession outside SessionProvider')
  return v
}

/** The signed-in staff member. Only use inside the signed-in app. */
export function useStaff(): StaffMe & { can: (p: Permission) => boolean } {
  const { state } = useSession()
  if (state.kind !== 'signedIn') throw new Error('useStaff while signed out')
  const { me } = state
  return { ...me, can: (p) => me.permissions.includes(p) }
}

export const roleLabel = { owner: 'Owner', admin: 'Admin', support: 'Support', bench: 'Bench' } as const
