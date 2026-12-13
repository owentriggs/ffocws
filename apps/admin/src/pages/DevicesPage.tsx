import { useMemo, useState } from 'react'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, Td, Th, Tr } from '@/components/ui/table'
import { EmptyState, ErrorNotice, SkeletonRows } from '@/components/feedback'
import { api } from '@/lib/api'
import { formatDate, formatSeen } from '@/lib/format'
import { href } from '@/lib/route'
import { useLoad } from '@/lib/use-load'

const feedbackLabel = { buzzer: 'Buzzer', led: 'LED', both: 'Both', off: 'Off' } as const

/** Boards registered after flashing (`GET /admin/devices`, newest 100). */
export function DevicesPage() {
  const { data, error, loading, reload } = useLoad(() => api.listDevices(), [])
  const [query, setQuery] = useState('')
  const devices = useMemo(() => {
    const all = data?.devices ?? []
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((d) =>
      [d.mac, d.board, d.firmwareVersion, d.flashedBy].some((v) => v.toLowerCase().includes(q)),
    )
  }, [data, query])

  if (error) return <ErrorNotice error={error} title="Couldn’t load boards" onRetry={reload} />
  if (!loading && (data?.devices.length ?? 0) === 0) {
    return (
      <EmptyState
        title="No boards yet"
        body="Boards show here after you flash them."
        action={
          <Button asChild>
            <a href={href('flash')}>Flash a board</a>
          </Button>
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-muted">Every board flashed here, newest first.</p>
        <Button asChild>
          <a href={href('flash')}>Flash a board</a>
        </Button>
      </div>
      <label className="relative max-w-sm">
        <span className="sr-only">Search boards</span>
        <MagnifyingGlassIcon size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by MAC, board, firmware or who flashed it"
          className="bg-chalk-200 pl-9"
        />
      </label>
      <Table aria-busy={loading}>
        <thead>
          <tr>
            <Th>Board</Th>
            <Th>MAC</Th>
            <Th>Feedback</Th>
            <Th>Firmware</Th>
            <Th>Flashed by</Th>
            <Th>Flashed</Th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <SkeletonRows cols={6} />
          ) : devices.length === 0 ? (
            <tr>
              <Td colSpan={6} className="py-8 text-center text-ink-muted">
                No boards match “{query.trim()}”.
              </Td>
            </tr>
          ) : (
            devices.map((d) => (
              <Tr key={d.mac}>
                <Td className="font-semibold">{d.board}</Td>
                <Td className="font-mono text-[13px] whitespace-nowrap">{d.mac}</Td>
                <Td>{feedbackLabel[d.feedback] ?? d.feedback}</Td>
                <Td className="tabular-nums">{d.firmwareVersion}</Td>
                <Td>{d.flashedBy}</Td>
                <Td className="whitespace-nowrap" title={formatDate(d.flashedAt)}>
                  {formatSeen(d.flashedAt)}
                </Td>
              </Tr>
            ))
          )}
        </tbody>
      </Table>
      <p className="text-[13px] text-ink-muted">
        Pairing, setup codes and last-seen times will show here once the API records them.
      </p>
    </div>
  )
}
