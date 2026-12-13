import { CheckCircleIcon, ClockCountdownIcon, PauseCircleIcon, ProhibitIcon, type Icon } from '@phosphor-icons/react'
import type { AccountStatus, AdminUser } from '@/lib/api'
import { formatDate } from '@/lib/format'

/** Per the design: a word and an icon, no colour coding. */
export const statusMeta: Record<AccountStatus, { label: string; icon: Icon; summary: string }> = {
  active: { label: 'Active', icon: CheckCircleIcon, summary: 'Signs in, syncs, dock on' },
  paused: { label: 'Paused', icon: PauseCircleIcon, summary: 'Signs in; sync and dock off; data kept' },
  suspended: { label: 'Suspended', icon: ProhibitIcon, summary: 'Sign-in blocked; data kept' },
  pending_deletion: { label: 'Deleting', icon: ClockCountdownIcon, summary: 'Removed after 30 days' },
}

export function statusLabel(user: Pick<AdminUser, 'status' | 'deletionScheduledAt'>) {
  if (user.status === 'pending_deletion' && user.deletionScheduledAt) {
    return `Deleting ${formatDate(user.deletionScheduledAt)}`
  }
  return statusMeta[user.status].label
}

