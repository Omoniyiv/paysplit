import { useEffect, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from './ui'
import { Pagination } from './Pagination'
import { TickBox } from './TickBox'
import { useTicks } from '../lib/ticks'
import { ReceiptDialog } from './ReceiptDialog'
import { api } from '../lib/api'
import { categoryStyle } from '../lib/categories'
import { activityStatus } from '../lib/labels'
import { formatDateTime, formatNaira, humanize } from '../lib/money'
import type { ActivityItem, ActivityList } from '../lib/types'

// What the backend's ?type= understands:
//   all | salary | wallets (in and out) | wallet (money in) | withdrawal (money out) | transfer
export type ActivityFilter = 'all' | 'salary' | 'wallets' | 'wallet' | 'withdrawal' | 'transfer'
export type FilterOption = { value: ActivityFilter; label: string }

const DEFAULT_FILTERS: FilterOption[] = [
  { value: 'all', label: 'All' },
  { value: 'salary', label: 'Salary' },
  { value: 'wallets', label: 'Wallet' },
  { value: 'transfer', label: 'Beneficiary' },
]

function Amount({ item }: { item: ActivityItem }) {
  if (item.direction === 'in') return <span className="font-medium text-green-600">+{formatNaira(item.amount_kobo)}</span>
  if (item.direction === 'out') return <span className="font-medium text-red-600">-{formatNaira(item.amount_kobo)}</span>
  if (item.direction === 'return') return <span className="font-medium text-slate-700">↩ {formatNaira(item.amount_kobo)}</span>
  return <span className="font-medium text-brand-600">{formatNaira(item.amount_kobo)}</span>
}

function KindIcon({ kind }: { kind: ActivityItem['kind'] }) {
  const look = {
    salary: { cls: 'bg-green-50 text-green-600', label: 'Money in', d: 'M12 19V5M5 12l7-7 7 7' },
    wallet: { cls: 'bg-brand-50 text-brand-600', label: 'Moved to wallet', d: 'M4 7h16v12H4zM16 13h2' },
    withdrawal: { cls: 'bg-slate-100 text-slate-600', label: 'Moved out of wallet', d: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-2' },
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

// The activity list: salary in, money moved to wallets, transfers out. Click a row for its receipt.
// "compact" (dashboard) hides the Reference column and the page numbers.
export function ActivityTable({
  title,
  pageSize = 10,
  compact = false,
  footer,
  onFiltersChange,
  fixedType,
  filters = DEFAULT_FILTERS,
  destinationId,
  emptyText = 'Salary and splits will be displayed here.',
  apiBase = '',
  initialSearch = '',
  hideSearch = false,
  rowIcon = 'chevron',
}: {
  title: string
  pageSize?: number
  compact?: boolean
  footer?: ReactNode
  onFiltersChange?: (f: { type: ActivityFilter; search: string }) => void
  fixedType?: ActivityFilter // show only one kind and hide the filter buttons
  filters?: FilterOption[] // the filter buttons to show (first one is the default)
  destinationId?: string // show only one wallet's or beneficiary's activity
  emptyText?: string
  apiBase?: string // '' = the signed-in user; '/admin/users/<id>/view' = an admin looking at that user
  initialSearch?: string // from the top bar's search button
  hideSearch?: boolean // Figma's Transfer History on a beneficiary has no search box
  rowIcon?: 'chevron' | 'download' // last column: › or ⬇ (both open the receipt, whose Export saves it)
}) {
  const [chosen, setFilter] = useState<ActivityFilter>(filters[0].value)
  const filter = fixedType ?? chosen
  const [search, setSearch] = useState(initialSearch)
  const [debounced, setDebounced] = useState(initialSearch)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<ActivityItem | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    onFiltersChange?.({ type: filter, search: debounced })
  }, [filter, debounced, onFiltersChange])

  const list = useQuery({
    queryKey: ['activity', apiBase, filter, debounced, page, pageSize, destinationId ?? ''],
    queryFn: () =>
      api.get<ActivityList>(
        `${apiBase}/activity?type=${filter}&search=${encodeURIComponent(debounced)}&page=${page}&limit=${pageSize}` +
          (destinationId ? `&destination_id=${destinationId}` : ''),
      ),
    placeholderData: keepPreviousData,
  })
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.page_size)) : 1
  const ticks = useTicks(list.data?.items.map((it) => `${it.kind}-${it.id}`) ?? [])

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {!hideSearch && (
          <label className="relative">
            <span className="sr-only">Search transactions</span>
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
          )}
          {!fixedType && (
          <div role="group" aria-label="Filter transactions" className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {filters.map((f) => (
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
          )}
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
              {debounced || (!fixedType && filter !== filters[0].value) ? 'Nothing matches this filter.' : emptyText}
            </p>
          </div>
        )}
        {list.data && list.data.items.length > 0 && (
          <div className={`overflow-x-auto ${list.isFetching ? 'opacity-60' : ''}`}>
            {/* Figma's full tables use small, one-line rows; the dashboard's short list keeps the larger text. */}
            <table className={`w-full text-left ${compact ? 'text-sm' : 'text-xs'}`}>
              <caption className="sr-only">{title}. Select a row's name to see its details.</caption>
              <thead className="text-slate-500">
                <tr className="border-b border-slate-100">
                  {!compact && (
                    <th scope="col" className="w-8 py-2 pr-3">
                      <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every row on this page" />
                    </th>
                  )}
                  {!compact && <th scope="col" className="py-2 pr-4 font-medium">Reference</th>}
                  <th scope="col" className="py-2 pr-4 font-medium">{compact ? 'Destination / Rule' : 'Destination'}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Category</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Date</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 text-right font-medium">Amount</th>
                  {!compact && <th scope="col" className="w-8 py-2"><span className="sr-only">Details</span></th>}
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((it) => {
                  const st = activityStatus(it.status)
                  const cat = categoryStyle(it.category)
                  return (
                    <tr key={`${it.kind}-${it.id}`} onClick={() => setOpen(it)} className="cursor-pointer border-b border-slate-50 hover:bg-slate-50">
                      {!compact && (
                        <td className="py-3 pr-3">
                          <TickBox
                            checked={ticks.has(`${it.kind}-${it.id}`)}
                            onChange={() => ticks.toggle(`${it.kind}-${it.id}`)}
                            label={`Tick ${it.title}`}
                          />
                        </td>
                      )}
                      {!compact && (
                        <td className="max-w-40 truncate whitespace-nowrap py-3 pr-4 text-slate-700" title={it.reference}>
                          {it.reference}
                        </td>
                      )}
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-3">
                          <KindIcon kind={it.kind} />
                          <div className={compact ? '' : 'flex min-w-0 max-w-32 items-center'}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setOpen(it)
                              }}
                              title={it.title}
                              className={`text-left text-slate-900 hover:underline ${compact ? 'font-medium' : 'truncate whitespace-nowrap'}`}
                            >
                              {it.title}
                            </button>
                            {it.simulated && (
                              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Sandbox</span>
                            )}
                            {compact && <span className="block text-xs text-slate-500">{it.destination}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`rounded-lg px-2 py-1 text-xs font-medium ${cat.soft} ${cat.fg}`}>{humanize(it.category)}</span>
                      </td>
                      <td
                        className={`whitespace-nowrap py-3 pr-4 text-slate-600 ${compact ? '' : 'max-w-24 truncate'}`}
                        title={formatDateTime(it.occurred_at)}
                      >
                        {formatDateTime(it.occurred_at)}
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <Amount item={it} />
                      </td>
                      {!compact && (
                        <td className="py-3 pl-2 text-slate-500" aria-hidden="true">
                          {rowIcon === 'download' ? (
                            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M12 4v11m0 0-4-4m4 4 4-4M5 15v4h14v-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            '›'
                          )}
                        </td>
                      )}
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
            Showing {list.data.items.length} of {list.data.total} activity entries
          </span>
          {compact ? footer : <Pagination page={page} pages={pages} onChange={setPage} />}
        </div>
      )}

      {open && <ReceiptDialog item={open} apiBase={apiBase} onClose={() => setOpen(null)} />}
    </section>
  )
}
