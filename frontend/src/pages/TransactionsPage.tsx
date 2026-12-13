import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ActivityTable, type ActivityFilter } from '../components/ActivityTable'

export default function TransactionsPage() {
  const [params] = useSearchParams()
  const [filters, setFilters] = useState<{ type: ActivityFilter; search: string }>({ type: 'all', search: '' })
  const onFiltersChange = useCallback((f: { type: ActivityFilter; search: string }) => setFilters(f), [])
  const exportHref = `/api/activity/export?type=${filters.type}&search=${encodeURIComponent(filters.search)}`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Transactions</h1>
          <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
            <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Transactions
          </nav>
        </div>
        <a
          href={exportHref}
          download
          className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v5h14v-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Export Statement CSV
        </a>
      </div>

      <ActivityTable
        key={params.get('search') ?? ''}
        title="Transaction & Splits History"
        onFiltersChange={onFiltersChange}
        initialSearch={params.get('search') ?? ''}
      />
    </div>
  )
}
