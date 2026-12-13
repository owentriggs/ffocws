import { StarIcon } from '@phosphor-icons/react'
import { Table, Td, Th, Tr } from '@/components/ui/table'
import { EmptyState, ErrorNotice, SkeletonRows } from '@/components/feedback'
import type { FirmwareRelease } from '@/lib/api'
import type { Load } from '@/lib/use-load'
import { formatDate } from '@/lib/format'

/** Firmware releases from `GET /admin/firmware`. With onSelect, rows become a radio list. */
export function FirmwareTable({
  load,
  selected,
  onSelect,
}: {
  load: Load<{ releases: FirmwareRelease[] }>
  selected?: string
  onSelect?: (r: FirmwareRelease) => void
}) {
  const { data, error, loading, reload } = load
  if (error) return <ErrorNotice error={error} title="Couldn’t load firmware releases" onRetry={reload} />
  if (!loading && (data?.releases.length ?? 0) === 0) {
    return <EmptyState title="No firmware releases yet" body="Releases show here once a build is uploaded to R2 and recorded." />
  }
  const cols = onSelect ? 6 : 5
  return (
    <Table aria-busy={loading}>
      <thead>
        <tr>
          {onSelect && (
            <Th>
              <span className="sr-only">Choose</span>
            </Th>
          )}
          <Th>Version</Th>
          <Th>Board</Th>
          <Th>Notes</Th>
          <Th>SHA-256</Th>
          <Th>Released</Th>
        </tr>
      </thead>
      <tbody>
        {loading ? (
          <SkeletonRows rows={3} cols={cols} />
        ) : (
          data!.releases.map((r) => (
            <Tr key={r.id}>
              {onSelect && (
                <Td>
                  <input
                    type="radio"
                    name="firmware"
                    className="size-4 accent-[var(--ff-ink)]"
                    aria-label={`${r.board} ${r.version}`}
                    checked={selected === r.id}
                    onChange={() => onSelect(r)}
                  />
                </Td>
              )}
              <Td className="font-semibold whitespace-nowrap tabular-nums">
                {r.version}
                {r.isCurrent && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-sm bg-chalk-100 px-1.5 py-0.5 text-[12px]">
                    <StarIcon size={12} weight="fill" aria-hidden /> Current
                  </span>
                )}
              </Td>
              <Td className="whitespace-nowrap">{r.board}</Td>
              <Td className="max-w-80 text-ink-muted">{r.notes || '—'}</Td>
              <Td className="font-mono text-[12px]" title={r.sha256}>
                {r.sha256.slice(0, 12)}…
              </Td>
              <Td className="whitespace-nowrap">{formatDate(r.createdAt)}</Td>
            </Tr>
          ))
        )}
      </tbody>
    </Table>
  )
}
