import * as React from 'react'
import { cn } from '@/lib/utils'

/** Flat chalk-200 card, no border or shadow (layers, not lines). */
function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('rounded-lg bg-card p-5 text-card-foreground', className)} {...props} />
}

function CardTitle({ className, ...props }: React.ComponentProps<'h3'>) {
  return <h3 className={cn('text-[15px] font-medium text-muted-foreground', className)} {...props} />
}

export { Card, CardTitle }
