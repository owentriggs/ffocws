import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Confirm sheet on the native <dialog> element: showModal() gives focus trapping, Escape to
 * close and an inert page behind it without another dependency.
 */
function Dialog({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  className?: string
}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const titleId = React.useId()

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className={cn(
        'm-auto w-[min(520px,calc(100vw-32px))] rounded-lg bg-chalk-100 p-6 text-ink backdrop:bg-[var(--ff-scrim)]',
        className,
      )}
    >
      {open && (
        <div className="flex flex-col gap-4">
          <h2 id={titleId} className="text-[20px] font-[680] tracking-[-0.02em]">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  )
}

export { Dialog }
