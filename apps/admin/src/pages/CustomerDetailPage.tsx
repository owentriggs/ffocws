import { useCallback, useState } from 'react'
import { ArrowLeftIcon, EnvelopeSimpleIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Input, Label, Textarea } from '@/components/ui/input'
import { EmptyState, ErrorNotice, Toast } from '@/components/feedback'
import { StatusBadge } from '@/components/status'
import { api, ApiError, type AccountStatus, type AdminUser, type Permission } from '@/lib/api'
import { useStaff } from '@/lib/session'
import { formatDate, formatSeen, languageName } from '@/lib/format'
import { href } from '@/lib/route'
import { useLoad } from '@/lib/use-load'

type Action = 'pause' | 'suspend' | 'resume' | 'delete' | 'reset'

/** What the customer can do in each state (services/api/README.md, "Account states"). */
function capabilities(user: AdminUser): { label: string; value: string }[] {
  const s = user.status
  const signedIn = s === 'active' || s === 'paused'
  return [
    { label: 'Sign in', value: signedIn ? 'Yes' : 'Blocked, and signed out everywhere' },
    { label: 'Session syncing', value: s === 'active' ? 'On' : 'Off' },
    { label: 'Dock', value: s === 'active' ? 'On' : s === 'paused' ? 'Off (charging still works)' : 'Off' },
    {
      label: 'Data',
      value:
        s === 'pending_deletion'
          ? `Removed for good on ${formatDate(user.deletionScheduledAt, 'the deletion date')}`
          : 'Kept',
    },
  ]
}

/** Which actions the API allows from each state (routes/admin.ts `transitions`). */
const allowed: Record<AccountStatus, Action[]> = {
  active: ['pause', 'suspend', 'delete', 'reset'],
  paused: ['resume', 'suspend', 'delete', 'reset'],
  suspended: ['resume', 'delete'],
  pending_deletion: ['resume', 'delete'],
}

/** The staff permission each action needs from each state (services/api/src/routes/admin.ts). */
function permissionFor(action: Action, status: AccountStatus): Permission {
  switch (action) {
    case 'pause':
      return 'customers.pause'
    case 'suspend':
      return 'customers.suspend'
    case 'reset':
      return 'customers.password_help'
    case 'delete':
      return status === 'pending_deletion' ? 'customers.delete_now' : 'customers.delete'
    case 'resume':
      return status === 'suspended' ? 'customers.suspend' : status === 'pending_deletion' ? 'customers.delete' : 'customers.pause'
  }
}

export function CustomerDetailPage({ id }: { id: string }) {
  const staff = useStaff()
  const { data, error, loading, reload } = useLoad(() => api.getUser(id), [id])
  const [action, setAction] = useState<Action | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const dismissToast = useCallback(() => setToast(null), [])

  const back = (
    <a href={href('customers')} className="inline-flex items-center gap-1.5 font-medium text-ink-muted hover:text-ink">
      <ArrowLeftIcon size={16} aria-hidden /> Customers
    </a>
  )

  if (error) {
    const gone = error instanceof ApiError && error.code === 'not_found'
    return (
      <div className="flex flex-col gap-4">
        {back}
        {gone ? (
          <EmptyState title="Account not found" body="It may have been deleted. Search the customer list again." />
        ) : (
          <ErrorNotice error={error} title="Couldn’t load this customer" onRetry={reload} />
        )}
      </div>
    )
  }
  if (loading && !data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        {back}
        <Card className="h-28 animate-pulse" />
        <Card className="h-64 animate-pulse" />
      </div>
    )
  }
  const { user, counts } = data!
  // What the account's state allows, narrowed to what this staff member's role allows.
  const can = allowed[user.status].filter((a) => staff.can(permissionFor(a, user.status)))
  const stateAllowsReset = allowed[user.status].includes('reset')

  return (
    <div className="flex flex-col gap-4">
      {back}

      <Card className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[22px] font-[680] tracking-[-0.02em] break-all">{user.email}</h2>
            <StatusBadge user={user} className="bg-chalk-100" />
          </div>
          <p className="text-ink-muted">
            {languageName(user.language)} · Customer since {formatDate(user.createdAt)} · Last seen{' '}
            {formatSeen(user.lastSeenAt).toLowerCase()}
          </p>
          {user.statusReason && user.status !== 'active' && (
            <p className="text-ink-muted">
              Reason: <span className="text-ink">{user.statusReason}</span>
              {user.statusChangedAt && ` · ${formatDate(user.statusChangedAt)}`}
            </p>
          )}
        </div>
        {can.includes('reset') && (
          <Button variant="secondary" className="bg-chalk-100" onClick={() => setAction('reset')}>
            <EnvelopeSimpleIcon aria-hidden /> Send password reset
          </Button>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <div>
              <CardTitle className="text-ink">Account status</CardTitle>
              <p className="text-ink-muted">What they can do right now.</p>
            </div>
            <dl className="grid gap-2 sm:grid-cols-2">
              {capabilities(user).map((c) => (
                <div key={c.label} className="rounded-md bg-chalk-100 p-3">
                  <dt className="text-[13px] text-ink-muted">{c.label}</dt>
                  <dd className="font-semibold">{c.value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card className="flex flex-col gap-2">
            <CardTitle className="mb-2 text-ink">Change status</CardTitle>
            {!can.some((a) => a !== 'reset') && (
              <p className="rounded-md bg-chalk-100 p-3 text-ink-muted">Your role can’t change this account’s status.</p>
            )}
            {can.includes('pause') && (
              <ActionRow
                title="Pause account"
                body="They can sign in, but syncing and the dock are off. Charging still works. Use for a lost or returned dock."
                cta="Pause"
                onClick={() => setAction('pause')}
              />
            )}
            {can.includes('resume') && (
              <ActionRow
                title={
                  user.status === 'paused'
                    ? 'Resume account'
                    : user.status === 'suspended'
                      ? 'Lift suspension'
                      : 'Cancel deletion'
                }
                body={
                  user.status === 'paused'
                    ? 'Turns syncing and the dock back on.'
                    : user.status === 'suspended'
                      ? 'They can sign in again and everything turns back on.'
                      : `Deleted for good on ${formatDate(user.deletionScheduledAt)}. Cancel to restore the account as it was.`
                }
                cta={user.status === 'paused' ? 'Resume' : user.status === 'suspended' ? 'Lift suspension' : 'Cancel deletion'}
                onClick={() => setAction('resume')}
              />
            )}
            {can.includes('suspend') && (
              <ActionRow
                title="Suspend account"
                body="Signs them out everywhere and blocks sign-in. Data is kept."
                cta="Suspend"
                onClick={() => setAction('suspend')}
              />
            )}
            {can.includes('delete') && (
              <ActionRow
                title={user.status === 'pending_deletion' ? 'Delete now' : 'Delete account'}
                body={
                  user.status === 'pending_deletion'
                    ? 'Removes the account and all its data now instead of waiting. This can’t be undone.'
                    : 'Signs them out now. The account and all its data are removed after 30 days.'
                }
                cta={user.status === 'pending_deletion' ? 'Delete now' : 'Delete'}
                onClick={() => setAction('delete')}
              />
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-2">
            <CardTitle className="text-ink">Sign-in help</CardTitle>
            <p className="text-ink-muted">
              Staff never see or set a password. Emails go out in their language ({languageName(user.language)}).
            </p>
            {can.includes('reset') ? (
              <div className="mt-1 flex items-center justify-between gap-3 rounded-md bg-chalk-100 p-3">
                <div>
                  <p className="font-semibold">Password reset link</p>
                  <p className="text-[13px] text-ink-muted">Works for 1 hour.</p>
                </div>
                <Button size="sm" onClick={() => setAction('reset')}>
                  Send link
                </Button>
              </div>
            ) : (
              <p className="rounded-md bg-chalk-100 p-3 text-ink-muted">
                {stateAllowsReset
                  ? 'Your role can’t send reset links.'
                  : `Not available while the account is ${user.status === 'suspended' ? 'suspended' : 'being deleted'}.`}
              </p>
            )}
          </Card>

          <Card className="flex flex-col gap-2">
            <CardTitle className="text-ink">Profile</CardTitle>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <Field label="Email" value={user.email} />
              <Field
                label="Email verified"
                value={user.emailVerifiedAt ? formatDate(user.emailVerifiedAt) : 'Not yet'}
              />
              <Field label="App language" value={languageName(user.language)} />
              <Field label="Password" value={user.hasPassword ? 'Set' : 'Not set (email link sign-in)'} />
              <Field label="Shortcut tokens" value={String(counts.tokens)} />
              <Field label="Focus sessions" value={counts.focusSessions.toLocaleString('en-GB')} />
              <Field label="Account ID" value={user.id} mono />
            </dl>
          </Card>
        </div>
      </div>

      <ActionDialog
        user={user}
        canDeleteNow={staff.can('customers.delete_now')}
        action={action}
        onClose={() => setAction(null)}
        onDone={(message, deleted) => {
          setAction(null)
          setToast(message)
          if (deleted) window.location.hash = href('customers')
          else reload()
        }}
      />
      <Toast message={toast} onDismiss={dismissToast} />
    </div>
  )
}

function ActionRow({ title, body, cta, onClick }: { title: string; body: string; cta: string; onClick: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-chalk-100 p-3">
      <div className="max-w-prose flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-ink-muted">{body}</p>
      </div>
      <Button onClick={onClick}>{cta}</Button>
    </div>
  )
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className={mono ? 'font-mono text-[13px] break-all' : 'font-semibold break-all'}>{value}</dd>
    </>
  )
}

const copy: Record<Action, { title: (e: string) => string; body: string; cta: string; reason: boolean }> = {
  pause: {
    title: (e) => `Pause ${e}?`,
    body: 'They can still sign in, but syncing and the dock turn off. Their data is kept. You can resume at any time.',
    cta: 'Pause account',
    reason: true,
  },
  suspend: {
    title: (e) => `Suspend ${e}?`,
    body: 'They’re signed out on every device and can’t sign in until you lift the suspension. Their data is kept.',
    cta: 'Suspend account',
    reason: true,
  },
  resume: {
    title: (e) => `Turn ${e} back on?`,
    body: 'The account goes back to active: they can sign in, and syncing and the dock turn back on.',
    cta: 'Make active',
    reason: false,
  },
  delete: {
    title: (e) => `Delete ${e}’s account?`,
    body: 'They’re signed out now. After 30 days the account, all sessions and paired docks are removed for good. You can cancel until then.',
    cta: 'Delete account',
    reason: true,
  },
  reset: {
    title: (e) => `Email a password reset link to ${e}?`,
    body: 'They get a one-time link, in their language, that works for 1 hour. Nothing else changes.',
    cta: 'Send link',
    reason: false,
  },
}

function ActionDialog({
  user,
  canDeleteNow,
  action,
  onClose,
  onDone,
}: {
  user: AdminUser
  canDeleteNow: boolean
  action: Action | null
  onClose: () => void
  onDone: (message: string, deleted?: boolean) => void
}) {
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const [immediate, setImmediate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [lastAction, setLastAction] = useState(action)

  // Fresh form each time a dialog opens.
  if (action !== lastAction) {
    setLastAction(action)
    setReason('')
    setTyped('')
    setImmediate(user.status === 'pending_deletion')
    setError(undefined)
  }

  const a = action ?? lastAction ?? 'pause'
  const c = copy[a]
  const alreadyDeleting = user.status === 'pending_deletion'
  const isDelete = a === 'delete'
  const emailOk = typed.trim().toLowerCase() === user.email.toLowerCase()
  const body = isDelete && (immediate || alreadyDeleting)
    ? 'The account and all its data (sessions, docks, tokens) are removed right now. This can’t be undone.'
    : c.body

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (isDelete && !emailOk) return
    setBusy(true)
    setError(undefined)
    const r = reason.trim() || undefined
    try {
      switch (a) {
        case 'pause':
          await api.pause(user.id, r)
          onDone(`${user.email} is paused.`)
          break
        case 'suspend':
          await api.suspend(user.id, r)
          onDone(`${user.email} is suspended.`)
          break
        case 'resume':
          await api.resume(user.id)
          onDone(`${user.email} is active again.`)
          break
        case 'reset':
          await api.passwordHelp(user.id)
          onDone(`Reset link sent to ${user.email}.`)
          break
        case 'delete': {
          const now = immediate || alreadyDeleting
          await api.remove(user.id, { reason: r, immediate: now })
          onDone(now ? `${user.email} was deleted.` : `${user.email} will be deleted in 30 days.`, now)
          break
        }
      }
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={action !== null} onClose={busy ? () => {} : onClose} title={c.title(user.email)}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-ink-muted">{body}</p>
        {c.reason && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="action-reason">Reason, for the audit log</Label>
            <Textarea id="action-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        {isDelete && !alreadyDeleting && canDeleteNow && (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-[var(--ff-ink)]"
              checked={immediate}
              onChange={(e) => setImmediate(e.target.checked)}
            />
            <span>Delete now instead of in 30 days. This can’t be undone.</span>
          </label>
        )}
        {isDelete && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="action-confirm-email">
              Type <span className="font-semibold text-ink">{user.email}</span> to confirm
            </Label>
            <Input
              id="action-confirm-email"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
        {error !== undefined && <ErrorNotice error={error} title={`Couldn’t ${a === 'reset' ? 'send the link' : a} the account`} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || (isDelete && !emailOk)}>
            {busy ? 'Working…' : isDelete && (immediate || alreadyDeleting) ? 'Delete now' : c.cta}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
