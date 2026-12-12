import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Button, Spinner } from './ui'
import { api } from '../lib/api'
import { categoryStyle } from '../lib/categories'
import { formatDateTime, formatNaira, humanize } from '../lib/money'
import type { ActivityItem, ActivityList } from '../lib/types'

const FILTERS = [
  { value: 'all', label: 'All Transactions' },
  { value: 'salary', label: 'Salary' },
  { value: 'wallet', label: 'Wallets' },
  { value: 'transfer', label: 'Beneficiaries' },
] as const
type Filter = (typeof FILTERS)[number]['value']

const STATUS: Record<string, { label: string; cls: string }> = {
  success: { label: 'Success', cls: 'bg-green-50 text-green-700' },
  pending: { label: 'Pending', cls: 'bg-brand-50 text-brand-700' },
  processing: { label: 'Processing', cls: 'bg-brand-50 text-brand-700' },
  awaiting_authorization: { label: 'Awaiting approval', cls: 'bg-amber-50 text-amber-800' },
  failed: { label: 'Failed', cls: 'bg-red-50 text-red-700' },
  reversed: { label: 'Refunded', cls: 'bg-red-50 text-red-700' },
}

function Amount({ item }: { item: ActivityItem }) {
  if (item.direction === 'in') return <span className="font-medium text-green-600">+{formatNaira(item.amount_kobo)}</span>
  if (item.direction === 'out') return <span className="font-medium text-red-600">-{formatNaira(item.amount_kobo)}</span>
  return <span className="font-medium text-brand-600">{formatNaira(item.amount_kobo)}</span>
}

function KindIcon({ kind }: { kind: ActivityItem['kind'] }) {
  const look = {
    salary: { cls: 'bg-green-50 text-green-600', label: 'Money in', d: 'M12 19V5M5 12l7-7 7 7' },
    wallet: { cls: 'bg-brand-50 text-brand-600', label: 'Moved to wallet', d: 'M4 7h16v12H4zM16 13h2' },
    transfer: { cls: 'bg-red-50 text-red-600', label: 'Money out', d: 'M12 5v14M5 12l7 7 7-7' },
  }[kind]
  return (
    <span className={`grid size-8 shrink-0 place-items-center rounded-full ${look.cls}`}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={look.d} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">{look.label}</span>
    </span>
  )
}

export function ActivityTable({
  title,
  pageSize = 10,
  paged = true,
  footer,
}: {
  title: string
  pageSize?: number
  paged?: boolean
  footer?: ReactNode
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const list = useQuery({
    queryKey: ['activity', filter, debounced, page, pageSize],
    queryFn: () =>
      api.get<ActivityList>(
        `/activity?type=${filter}&search=${encodeURIComponent(debounced)}&page=${page}&limit=${pageSize}`,
      ),
    placeholderData: keepPreviousData,
  })
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.page_size)) : 1

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search activity</span>
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              placeholder="Search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="h-10 w-44 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
            />
          </label>
          <div role="group" aria-label="Filter activity" className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => {
                  setFilter(f.value)
                  setPage(1)
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium sm:text-sm ${
                  filter === f.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4">
        {list.isPending && (
          <p className="flex items-center gap-2 py-6 text-slate-500" role="status">
            <Spinner className="text-brand-500" /> Loading…
          </p>
        )}
        {list.isError && <Alert>{list.error.message}</Alert>}
        {list.data && list.data.items.length === 0 && (
          <div className="py-10 text-center">
            <p className="font-semibold text-slate-900">No activity yet</p>
            <p className="text-sm text-slate-500">
              {debounced || filter !== 'all' ? 'Nothing matches this filter.' : 'Salary and splits will be displayed here.'}
            </p>
          </div>
        )}
        {list.data && list.data.items.length > 0 && (
          <div className={`overflow-x-auto ${list.isFetching ? 'opacity-60' : ''}`}>
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{title}</caption>
              <thead className="text-slate-500">
                <tr className="border-b border-slate-100">
                  <th scope="col" className="py-2 pr-4 font-medium">Destination / Rule</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Category</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Date</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((it) => {
                  const st = STATUS[it.status] ?? { label: humanize(it.status), cls: 'bg-slate-100 text-slate-700' }
                  const cat = categoryStyle(it.category)
                  return (
                    <tr key={`${it.kind}-${it.id}`} className="border-b border-slate-50 hover:bg-slate-50">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-3">
                          <KindIcon kind={it.kind} />
                          <div>
                            {it.execution_id ? (
                              <Link to={`/app/transactions/${it.execution_id}`} className="font-medium text-slate-900 hover:underline">
                                {it.title}
                              </Link>
                            ) : (
                              <span className="font-medium text-slate-900">{it.title}</span>
                            )}
                            {it.simulated && (
                              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Sandbox</span>
                            )}
                            <span className="block text-xs text-slate-500">{it.destination}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`rounded-lg px-2 py-1 text-xs font-medium ${cat.soft} ${cat.fg}`}>{humanize(it.category)}</span>
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 text-slate-600">{formatDateTime(it.occurred_at)}</td>
                      <td className="py-3 pr-4">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <Amount item={it} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {list.data && list.data.total > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>
            Showing {list.data.items.length} of {list.data.total} entries
          </span>
          {paged ? (
            <div className="flex items-center gap-2">
              <Button variant="secondary" className="h-9 px-3" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span aria-live="polite">Page {page} of {pages}</span>
              <Button variant="secondary" className="h-9 px-3" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          ) : (
            footer
          )}
        </div>
      )}
    </section>
  )
}
