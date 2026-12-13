import { useCallback, useState, type FormEvent } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { Table, Td, Th, Tr } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ErrorNotice, SkeletonRows, Toast } from '@/components/feedback'
import { staffApi, staffRoles, type Staff, type StaffRole } from '@/lib/api'
import { formatSeen } from '@/lib/format'
import { roleLabel, useStaff } from '@/lib/session'
import { useLoad } from '@/lib/use-load'
import { PasswordField } from '@/pages/SignInPage'

/** What each role can do; mirrors ROLE_PERMISSIONS in services/api/src/lib/staff.ts. */
const roleDescriptions: Record<StaffRole, string> = {
  owner: 'Everything, including settings, staff and deleting accounts now.',
  admin: 'Customers and devices: pause, suspend, delete after 30 days, flash boards.',
  support: 'View customers, send reset links, pause and resume. No suspend or delete.',
  bench: 'Flash boards and see Devices only.',
}

export function SettingsPage() {
  const { can } = useStaff()
  const [toast, setToast] = useState<string | null>(null)
  const dismiss = useCallback(() => setToast(null), [])
  return (
    <>
      <Tabs defaultValue="account">
        <TabsList>
          <TabsTrigger value="account">Your account</TabsTrigger>
          {can('staff.manage') && <TabsTrigger value="staff">Staff and roles</TabsTrigger>}
        </TabsList>
        <TabsContent value="account">
          <YourAccount onDone={setToast} />
        </TabsContent>
        {can('staff.manage') && (
          <TabsContent value="staff">
            <StaffAndRoles onDone={setToast} />
          </TabsContent>
        )}
      </Tabs>
      <Toast message={toast} onDismiss={dismiss} />
    </>
  )
}

// ---------------------------------------------------------------- your account

function YourAccount({ onDone }: { onDone: (message: string) => void }) {
  const { staff } = useStaff()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      await staffApi.changePassword(current, next)
      setCurrent('')
      setNext('')
      onDone('Password changed. You’re signed out on your other devices.')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-3">
        <CardTitle className="text-ink">Signed in as</CardTitle>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-ink-muted">Name</dt>
          <dd className="font-semibold">{staff.name}</dd>
          <dt className="text-ink-muted">Email</dt>
          <dd className="font-semibold break-all">{staff.email}</dd>
          <dt className="text-ink-muted">Role</dt>
          <dd className="font-semibold">{roleLabel[staff.role]}</dd>
        </dl>
        <p className="text-ink-muted">{roleDescriptions[staff.role]}</p>
      </Card>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <CardTitle className="text-ink">Change your password</CardTitle>
          <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} />
          <PasswordField
            label="New password"
            hint="At least 12 characters. Signs you out on your other devices."
            autoComplete="new-password"
            value={next}
            onChange={setNext}
          />
          {error !== undefined && <ErrorNotice error={error} title="Password not changed" />}
          <div>
            <Button type="submit" disabled={busy || !current || next.length < 12}>
              {busy ? 'Saving…' : 'Change password'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- staff and roles (owners)

type StaffDialog = { kind: 'add' } | { kind: 'password'; staff: Staff } | null

function StaffAndRoles({ onDone }: { onDone: (message: string) => void }) {
  const { staff: me } = useStaff()
  const { data, error, loading, reload } = useLoad(() => staffApi.list(), [])
  const [dialog, setDialog] = useState<StaffDialog>(null)
  const [rowError, setRowError] = useState<unknown>()

  async function run(fn: () => Promise<unknown>, message: string) {
    setRowError(undefined)
    try {
      await fn()
      onDone(message)
      reload()
    } catch (err) {
      setRowError(err)
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-ink-muted">People who can sign in to this admin.</p>
          <Button onClick={() => setDialog({ kind: 'add' })}>
            <PlusIcon aria-hidden /> Add staff
          </Button>
        </div>
        {error !== undefined && <ErrorNotice error={error} title="Couldn’t load staff" onRetry={reload} />}
        {rowError !== undefined && <ErrorNotice error={rowError} title="That change didn’t save" />}
        <Table aria-busy={loading}>
          <thead>
            <tr>
              <Th>Person</Th>
              <Th>Role</Th>
              <Th>Last active</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <SkeletonRows rows={3} cols={4} />
            ) : (
              data?.staff.map((s) => {
                const self = s.id === me.id
                return (
                  <Tr key={s.id} className={s.disabled ? 'text-ink-muted' : undefined}>
                    <Td>
                      <p className="font-semibold">
                        {s.name}
                        {self && <span className="font-normal text-ink-muted"> (you)</span>}
                      </p>
                      <p className="text-[13px] text-ink-muted break-all">{s.email}</p>
                    </Td>
                    <Td>
                      <label className="sr-only" htmlFor={`role-${s.id}`}>
                        Role for {s.name}
                      </label>
                      <select
                        id={`role-${s.id}`}
                        value={s.role}
                        disabled={s.disabled}
                        onChange={(e) =>
                          void run(
                            () => staffApi.update(s.id, { role: e.target.value as StaffRole }),
                            `${s.name} is now ${roleLabel[e.target.value as StaffRole]}.`,
                          )
                        }
                        className="h-9 rounded-md bg-chalk-100 px-2 font-medium text-ink disabled:opacity-45"
                      >
                        {staffRoles.map((r) => (
                          <option key={r} value={r}>
                            {roleLabel[r]}
                          </option>
                        ))}
                      </select>
                    </Td>
                    <Td className="whitespace-nowrap">{s.disabled ? 'Access removed' : formatSeen(s.lastActiveAt)}</Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        {!s.disabled && !self && (
                          <Button size="sm" variant="secondary" className="bg-chalk-100" onClick={() => setDialog({ kind: 'password', staff: s })}>
                            Reset password
                          </Button>
                        )}
                        {!self &&
                          (s.disabled ? (
                            <Button size="sm" variant="secondary" className="bg-chalk-100" onClick={() => void run(() => staffApi.enable(s.id), `${s.name} can sign in again.`)}>
                              Restore access
                            </Button>
                          ) : (
                            <Button size="sm" onClick={() => void run(() => staffApi.disable(s.id), `${s.name} can no longer sign in.`)}>
                              Remove access
                            </Button>
                          ))}
                      </div>
                    </Td>
                  </Tr>
                )
              })
            )}
          </tbody>
        </Table>
      </div>

      <Card className="flex flex-col">
        <CardTitle className="mb-2 text-ink">What each role can do</CardTitle>
        {staffRoles.map((r) => (
          <div key={r} className="border-t border-chalk-300 py-2.5">
            <p className="font-semibold">{roleLabel[r]}</p>
            <p className="text-ink-muted">{roleDescriptions[r]}</p>
          </div>
        ))}
      </Card>

      <AddStaffDialog
        open={dialog?.kind === 'add'}
        onClose={() => setDialog(null)}
        onDone={(s) => {
          setDialog(null)
          onDone(`${s.name} added. Give them their temporary password.`)
          reload()
        }}
      />
      <ResetPasswordDialog
        staff={dialog?.kind === 'password' ? dialog.staff : null}
        onClose={() => setDialog(null)}
        onDone={(s) => {
          setDialog(null)
          onDone(`New password set for ${s.name}. They’ve been signed out.`)
        }}
      />
    </div>
  )
}

function AddStaffDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (s: Staff) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRole>('support')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      const { staff } = await staffApi.add({ name: name.trim(), email: email.trim(), role, password })
      setName('')
      setEmail('')
      setPassword('')
      setRole('support')
      onDone(staff)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={busy ? () => {} : onClose} title="Add staff">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-name">Name</Label>
          <Input id="add-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-email">Email</Label>
          <Input id="add-email" type="email" autoComplete="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="add-role">Role</Label>
          <select
            id="add-role"
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
            className="h-10 rounded-md bg-chalk-100 px-3 font-medium text-ink"
          >
            {staffRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabel[r]}: {roleDescriptions[r]}
              </option>
            ))}
          </select>
        </div>
        <PasswordField
          label="Temporary password"
          hint="At least 12 characters. Give it to them yourself; they change it under Settings."
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
        />
        {error !== undefined && <ErrorNotice error={error} title="Couldn’t add them" />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name.trim() || !email.trim() || password.length < 12}>
            {busy ? 'Adding…' : 'Add staff'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function ResetPasswordDialog({ staff, onClose, onDone }: { staff: Staff | null; onClose: () => void; onDone: (s: Staff) => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [last, setLast] = useState(staff)
  if (staff && staff !== last) {
    setLast(staff)
    setPassword('')
    setError(undefined)
  }
  const s = staff ?? last

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!s) return
    setBusy(true)
    setError(undefined)
    try {
      await staffApi.resetPassword(s.id, password)
      onDone(s)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={staff !== null} onClose={busy ? () => {} : onClose} title={`New password for ${s?.name ?? ''}`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-ink-muted">They’re signed out everywhere and sign in again with this password.</p>
        <PasswordField label="New password" hint="At least 12 characters." autoComplete="new-password" value={password} onChange={setPassword} />
        {error !== undefined && <ErrorNotice error={error} title="Password not changed" />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || password.length < 12}>
            {busy ? 'Saving…' : 'Set password'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
