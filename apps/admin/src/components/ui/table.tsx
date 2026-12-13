import * as React from 'react'
import { cn } from '@/lib/utils'

/** Body rows (use <Tr>) are separated by chalk layers, not lines. Wide tables scroll inside their card. */
function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto rounded-lg bg-card">
      <table className={cn('w-full border-collapse text-left', className)} {...props} />
    </div>
  )
}

function Th({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn('px-4 pt-4 pb-2 text-[13px] font-medium whitespace-nowrap text-ink-muted', className)}
      {...props}
    />
  )
}

function Td({ className, ...props }: React.ComponentProps<'td'>) {
  return <td className={cn('px-4 py-3 align-middle', className)} {...props} />
}

function Tr({ className, ...props }: React.ComponentProps<'tr'>) {
  return <tr className={cn('even:bg-chalk-100/50 hover:bg-chalk-300/60', className)} {...props} />
}

export { Table, Th, Td, Tr }
