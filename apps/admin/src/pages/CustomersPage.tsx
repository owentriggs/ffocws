import { useEffect, useState } from 'react'
import { CaretRightIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, Td, Th, Tr } from '@/components/ui/table'
import { EmptyState, ErrorNotice, SkeletonRows } from '@/components/feedback'
import { StatusBadge } from '@/components/status'
import { statusMeta } from '@/lib/status'
import { accountStatuses, api, type AccountStatus } from '@/lib/api'
import { formatDate, formatSeen, languageName } from '@/lib/format'
import { href } from '@/lib/route'
import { useLoad } from '@/lib/use-load'
import { cn } from '@/lib/utils'

const PAGE = 50
const MAX = 200 // the API's largest limit

export function CustomersPage() {
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // debounced
  const [status, setStatus] = useState<AccountStatus | undefined>()
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(query.trim())
      setLimit(PAGE)
    }, 250)
    return () => clearTimeout(t)
  }, [query])
  const filterStatus = (s: AccountStatus | undefined) => {
    setStatus(s)
    setLimit(PAGE)
  }

  const { data, error, loading, reload } = useLoad(() => api.listUsers({ q, status, limit }), [q, status, limit])
  const users = data?.users ?? []
  const filtered = Boolean(q || status)

  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-muted">Open a customer to pause, suspend, delete or help them sign in.</p>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Filter by status" className="inline-flex h-10 items-center rounded-md bg-chalk-200 p-1">
          {[undefined, ...accountStatuses].map((s) => (
            <button
              key={s ?? 'all'}
              aria-pressed={status === s}
              onClick={() => filterStatus(s)}
              className={cn(
                'inline-flex h-8 items-center rounded-[10px] px-3 font-medium text-ink-muted',
                status === s ? 'bg-ink text-chalk-100' : 'hover:text-ink',
              )}
            >
              {s ? statusMeta[s].label : 'All'}
            </button>
          ))}
        </div>
        <label className="relative min-w-64 flex-1 sm:max-w-sm">
          <span className="sr-only">Search customers by email</span>
          <MagnifyingGlassIcon size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by email"
            className="bg-chalk-200 pl-9"
          />
        </label>
      </div>

      {error ? (
        <ErrorNotice error={error} title="Couldn’t load customers" onRetry={reload} />
      ) : !loading && users.length === 0 ? (
        filtered ? (
          <EmptyState
            title={q ? `No customers match “${q}”` : `No ${statusMeta[status!].label.toLowerCase()} customers`}
            body="Check the spelling, or search by part of the email address."
            action={
              <Button
                variant="secondary"
                className="bg-chalk-100"
                onClick={() => {
                  setQuery('')
                  filterStatus(undefined)
                }}
              >
                Clear search
              </Button>
            }
          />
        ) : (
          <EmptyState title="No customers yet" body="Accounts show here once someone signs up in the app or on the website." />
        )
      ) : (
        <>
          <Table aria-busy={loading}>
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Status</Th>
                <Th>Language</Th>
                <Th>Last seen</Th>
                <Th>Joined</Th>
                <Th>
                  <span className="sr-only">Open</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 ? (
                <SkeletonRows cols={6} />
              ) : (
                users.map((u) => (
                  <Tr key={u.id}>
                    <Td>
                      <a href={href('customers', u.id)} className="font-semibold hover:underline">
                        {u.email}
                      </a>
                    </Td>
                    <Td>
                      <StatusBadge user={u} />
                    </Td>
                    <Td>{languageName(u.language)}</Td>
                    <Td className="whitespace-nowrap">{formatSeen(u.lastSeenAt)}</Td>
                    <Td className="whitespace-nowrap">{formatDate(u.createdAt)}</Td>
                    <Td className="text-right">
                      <Button asChild size="sm" variant="ghost">
                        <a href={href('customers', u.id)} aria-label={`Open ${u.email}`}>
                          Open <CaretRightIcon aria-hidden />
                        </a>
                      </Button>
                    </Td>
                  </Tr>
                ))
              )}
            </tbody>
          </Table>
          <div className="flex items-center justify-between gap-3 text-ink-muted">
            <span>
              {loading ? 'Loading…' : `Showing ${users.length} ${users.length === 1 ? 'customer' : 'customers'}, newest first`}
            </span>
            {users.length === limit && limit < MAX && (
              <Button variant="secondary" onClick={() => setLimit(Math.min(limit + PAGE, MAX))} disabled={loading}>
                Show more
              </Button>
            )}
            {users.length === MAX && <span>Showing the newest {MAX}. Search to narrow it down.</span>}
          </div>
        </>
      )}
    </div>
  )
}
