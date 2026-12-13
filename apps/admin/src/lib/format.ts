const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const shortFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** "3 Nov 2026", or the fallback for null. */
export function formatDate(iso: string | null, fallback = '—'): string {
  return iso ? dateFmt.format(new Date(iso)) : fallback
}

/** "Today 14:20", "Yesterday 21:40", "2 Dec", or "14 Jul 2025" for another year. */
export function formatSeen(iso: string | null, fallback = 'Never'): string {
  if (!iso) return fallback
  const d = new Date(iso)
  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(d, now)) return `Today ${timeFmt.format(d)}`
  if (sameDay(d, yesterday)) return `Yesterday ${timeFmt.format(d)}`
  return d.getFullYear() === now.getFullYear() ? shortFmt.format(d) : dateFmt.format(d)
}

export const languageName = (code: string) => (code === 'cy' ? 'Cymraeg' : code === 'en' ? 'English' : code)
