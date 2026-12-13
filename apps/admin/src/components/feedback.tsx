import * as React from 'react'
import { WarningCircleIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { errorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Inline failure that says what to do (design: "Save failed"). */
export function ErrorNotice({ error, title, onRetry }: { error: unknown; title: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md bg-chalk-300 p-4">
      <WarningCircleIcon size={20} weight="fill" aria-hidden className="mt-0.5 shrink-0" />
      <div className="flex flex-1 flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <p className="text-ink-muted">{errorMessage(error)}</p>
      </div>
      {onRetry && (
        <Button size="sm" variant="secondary" className="bg-chalk-100" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-2 py-12 text-center">
      <p className="text-[17px] font-semibold">{title}</p>
      <p className="max-w-md text-ink-muted">{body}</p>
      {action && <div className="mt-2">{action}</div>}
    </Card>
  )
}

/** Table skeleton with the same layout as the loaded table. */
export function SkeletonRows({ rows = 6, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className="px-4 py-3">
              <span className={cn('block h-4 animate-pulse rounded-sm bg-chalk-300', c === 0 ? 'w-48' : 'w-20')} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

/** Confirmation toast after an action, announced to screen readers. */
export function Toast({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  React.useEffect(() => {
    if (!message) return
    const t = setTimeout(onDismiss, 6000)
    return () => clearTimeout(t)
  }, [message, onDismiss])
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center">
      {message && (
        <div className="pointer-events-auto flex items-center gap-4 rounded-md bg-ink px-4 py-3 text-chalk-100">
          <span className="font-medium">{message}</span>
          <button className="font-semibold underline underline-offset-2" onClick={onDismiss}>
            OK
          </button>
        </div>
      )}
    </div>
  )
}
