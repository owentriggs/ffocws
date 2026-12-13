import type { AdminUser } from '@/lib/api'
import { statusLabel, statusMeta } from '@/lib/status'
import { cn } from '@/lib/utils'

export function StatusBadge({
  user,
  className,
}: {
  user: Pick<AdminUser, 'status' | 'deletionScheduledAt'>
  className?: string
}) {
  const { icon: StatusIcon } = statusMeta[user.status]
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-sm bg-chalk-300 px-2 text-[13px] font-semibold whitespace-nowrap text-ink',
        user.status === 'active' && 'bg-chalk-100',
        className,
      )}
    >
      <StatusIcon size={16} weight={user.status === 'active' ? 'regular' : 'fill'} aria-hidden />
      {statusLabel(user)}
    </span>
  )
}
