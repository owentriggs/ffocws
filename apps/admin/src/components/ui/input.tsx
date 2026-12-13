import * as React from 'react'
import { cn } from '@/lib/utils'

/** Chalk-300 field on chalk layers, ink text; no border (layers, not lines). */
function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'h-10 w-full rounded-md bg-chalk-100 px-3 text-[14px] text-ink placeholder:text-ink-muted disabled:opacity-45',
        className,
      )}
      {...props}
    />
  )
}

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn('min-h-20 w-full rounded-md bg-chalk-100 px-3 py-2 text-[14px] text-ink placeholder:text-ink-muted', className)}
      {...props}
    />
  )
}

function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label className={cn('text-[13px] font-medium text-ink-muted', className)} {...props} />
}

export { Input, Textarea, Label }
