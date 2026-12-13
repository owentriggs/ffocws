import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { EyeIcon, EyeSlashIcon, InfoIcon, LockKeyIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage, staffApi } from '@/lib/api'
import { useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

type Mode = { kind: 'loading' } | { kind: 'signIn' } | { kind: 'setup'; enabled: boolean }

/**
 * The admin's own sign-in screen (no Cloudflare Access page). While no staff account exists yet it
 * becomes "Set up the first owner", which needs the STAFF_SETUP_TOKEN secret set on the API.
 */
export function SignInPage({ expired }: { expired?: boolean }) {
  const [mode, setMode] = useState<Mode>({ kind: 'loading' })

  useEffect(() => {
    let current = true
    staffApi.setupStatus().then(
      (s) => current && setMode(s.needed ? { kind: 'setup', enabled: s.enabled } : { kind: 'signIn' }),
      // If the check fails, show sign-in: the form reports any real problem when it's used.
      () => current && setMode({ kind: 'signIn' }),
    )
    return () => {
      current = false
    }
  }, [])

  return (
    <div className="flex min-h-screen items-stretch justify-center bg-chalk-100 p-4 sm:p-6">
      <div className="grid w-full max-w-[1040px] gap-4 lg:grid-cols-[1fr_1.05fr]">
        <BrandPanel />
        <main className="flex items-center justify-center rounded-[32px] bg-chalk-200 px-5 py-10 sm:px-10">
          <div className="w-full max-w-[400px]">
            {mode.kind === 'loading' ? (
              <div aria-busy className="flex flex-col gap-4">
                <span className="sr-only">Loading</span>
                <span className="h-9 w-48 animate-pulse rounded-md bg-chalk-300" />
                <span className="h-12 animate-pulse rounded-md bg-chalk-300" />
                <span className="h-12 animate-pulse rounded-md bg-chalk-300" />
              </div>
            ) : mode.kind === 'setup' ? (
              <SetupForm enabled={mode.enabled} />
            ) : (
              <SignInForm expired={expired} />
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

function BrandPanel() {
  return (
    <aside className="relative flex min-h-[220px] flex-col justify-between overflow-hidden rounded-[32px] bg-ink p-8 text-chalk-100 sm:p-10 lg:min-h-0">
      <div className="flex items-center gap-2">
        <span className="text-[26px] font-[560] tracking-tight">ffocws</span>
        <span className="rounded-sm bg-chalk-100 px-2 py-0.5 text-[12px] font-semibold text-ink">admin</span>
      </div>

      {/* The dock's light, as on the product: the one spot of orange. */}
      <div aria-hidden className="pointer-events-none absolute -right-10 top-1/2 hidden -translate-y-1/2 lg:block">
        <div className="size-[260px] rounded-full border-[18px] border-[#2b2b2b] bg-[#252525] p-[70px]">
          <div className="size-full rounded-full bg-brand shadow-[0_0_60px_18px_var(--ff-orange-glow)]" />
        </div>
      </div>

      <div className="relative mt-10 max-w-[22rem]">
        <h1 className="text-[34px] leading-[1.08] font-[720] tracking-[-0.03em] sm:text-[40px]">Staff sign-in</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-chalk-300">
          Customers, boards and firmware for the ffocws team. Customers sign in on the website, not here.
        </p>
      </div>
    </aside>
  )
}

function SignInForm({ expired }: { expired?: boolean }) {
  const { signedIn } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      signedIn(await staffApi.signIn(email.trim(), password))
    } catch (err) {
      setError(err)
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <h2 className="text-[28px] font-[720] tracking-[-0.03em]">Sign in</h2>
        <p className="mt-1 text-ink-muted">Use your ffocws staff email and password.</p>
      </div>

      {expired && !error && (
        <Notice icon={<InfoIcon size={20} weight="fill" aria-hidden />}>You were signed out. Sign in again to carry on.</Notice>
      )}
      {error !== undefined && <Notice alert>{errorMessage(error)}</Notice>}

      <Field label="Email">
        {(id) => (
          <Input
            id={id}
            type="email"
            autoComplete="username"
            inputMode="email"
            spellCheck={false}
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 text-[15px]"
          />
        )}
      </Field>
      <PasswordField label="Password" autoComplete="current-password" value={password} onChange={setPassword} />

      <Button type="submit" size="lg" className="h-12 w-full text-[15px]" disabled={busy || !email.trim() || !password}>
        <LockKeyIcon aria-hidden /> {busy ? 'Signing in…' : 'Sign in'}
      </Button>

      <p className="text-[13px] text-ink-muted">Forgotten your password? Ask an owner to reset it from Settings.</p>
    </form>
  )
}

function SetupForm({ enabled }: { enabled: boolean }) {
  const { signedIn } = useSession()
  const [setupToken, setSetupToken] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      signedIn(await staffApi.setup({ setupToken: setupToken.trim(), name: name.trim(), email: email.trim(), password }))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const ready = setupToken.trim() && name.trim() && email.trim() && password.length >= 12

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <h2 className="text-[28px] font-[720] tracking-[-0.03em]">Set up the first owner</h2>
        <p className="mt-1 text-ink-muted">
          There are no staff accounts yet. This makes yours, as Owner. It only works once.
        </p>
      </div>

      {!enabled && (
        <Notice icon={<InfoIcon size={20} weight="fill" aria-hidden />}>
          First set a setup code on the API: in <code className="font-mono text-[13px]">services/api</code> run{' '}
          <code className="font-mono text-[13px]">wrangler secret put STAFF_SETUP_TOKEN</code>, then reload this page.
        </Notice>
      )}
      {error !== undefined && <Notice alert>{errorMessage(error)}</Notice>}

      <Field label="Setup code" hint="The STAFF_SETUP_TOKEN secret you set on the API.">
        {(id, hintId) => (
          <Input
            id={id}
            aria-describedby={hintId}
            autoComplete="off"
            spellCheck={false}
            disabled={!enabled}
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
            className="h-12 font-mono text-[14px]"
          />
        )}
      </Field>
      <Field label="Your name">
        {(id) => (
          <Input id={id} autoComplete="name" disabled={!enabled} value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-[15px]" />
        )}
      </Field>
      <Field label="Email">
        {(id) => (
          <Input
            id={id}
            type="email"
            autoComplete="username"
            spellCheck={false}
            disabled={!enabled}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 text-[15px]"
          />
        )}
      </Field>
      <PasswordField
        label="Password"
        hint="At least 12 characters. A few unrelated words works well."
        autoComplete="new-password"
        disabled={!enabled}
        value={password}
        onChange={setPassword}
      />

      <Button type="submit" size="lg" className="h-12 w-full text-[15px]" disabled={busy || !enabled || !ready}>
        {busy ? 'Setting up…' : 'Create owner and sign in'}
      </Button>
    </form>
  )
}

// ---------------------------------------------------------------- pieces

function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string, hintId?: string) => ReactNode }) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-ink">
        {label}
      </label>
      {children(id, hintId)}
      {hint && (
        <p id={hintId} className="text-[13px] text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

export function PasswordField({
  label,
  hint,
  autoComplete,
  value,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  autoComplete: 'current-password' | 'new-password'
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <Field label={label} hint={hint}>
      {(id, hintId) => (
        <div className="relative">
          <Input
            id={id}
            aria-describedby={hintId}
            type={shown ? 'text' : 'password'}
            autoComplete={autoComplete}
            spellCheck={false}
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-12 pr-12 text-[15px]"
          />
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            disabled={disabled}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-md text-ink-muted hover:text-ink disabled:opacity-45"
          >
            {shown ? <EyeSlashIcon size={20} aria-hidden /> : <EyeIcon size={20} aria-hidden />}
          </button>
        </div>
      )}
    </Field>
  )
}

function Notice({ children, alert, icon }: { children: ReactNode; alert?: boolean; icon?: ReactNode }) {
  return (
    <div
      role={alert ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-md p-3.5', alert ? 'bg-ink text-chalk-100' : 'bg-chalk-300 text-ink')}
    >
      <span className="mt-0.5 shrink-0">{icon ?? <WarningCircleIcon size={20} weight="fill" aria-hidden />}</span>
      <p className="font-medium">{children}</p>
    </div>
  )
}
