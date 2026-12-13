import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { SearchBox } from '../components/SearchBox'
import { Pagination } from '../components/Pagination'
import { SplitRunResult } from '../components/SplitRunResult'
import { api } from '../lib/api'
import { runStatus } from '../lib/labels'
import { formatDateTime, formatNaira } from '../lib/money'
import type { AdminSalaryPayment, AdminSalaryPaymentList, ExecutionDetail } from '../lib/types'

const SPLIT_FILTERS = [
  { value: '', label: 'All results' },
  { value: 'successful', label: 'Completed' },
  { value: 'partially_completed', label: 'Partly completed' },
  { value: 'pending', label: 'In progress' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Nothing split' },
  { value: 'none', label: 'Not run yet' },
]

// PRD FR-31: every salary payment on the platform, searchable by employee, filterable by date and split result,
// and each one openable to see its provider reference and the split it started.
// Not in Figma: added for the PRD. Reached from the Overview ("View Full Ledger" and the Total Salary Paid card).
export default function AdminSalaryPaymentsPage() {
  const [params] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const [debounced, setDebounced] = useState(search.trim())
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<AdminSalaryPayment | null>(null)

  // Wait until typing pauses for 300ms before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const qs = new URLSearchParams({ search: debounced, split_status: status, from, to, page: String(page) })
  const list = useQuery({
    queryKey: ['admin-salary-payments', debounced, status, from, to, page],
    queryFn: () => api.get<AdminSalaryPaymentList>(`/admin/salary-payments?${qs}`),
    placeholderData: keepPreviousData,
  })
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.page_size)) : 1
  const th = 'px-3 py-3 font-medium'
  const field =
    'h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl text-slate-900">Salary Payments</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/admin" className="text-brand-600 hover:underline">Dashboard</Link> / Salary Payments
        </nav>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-2">
        <div className="flex flex-wrap items-end justify-between gap-3 px-3 py-2">
          <h2 className="text-lg text-slate-900">All salary payments</h2>
          <div className="flex flex-wrap items-end gap-2">
            <SearchBox
              value={search}
              onChange={(v) => {
                setSearch(v)
                setPage(1)
              }}
              label="Search by employee, email, Pay ID or reference"
            />
            <label className="text-xs text-slate-500">
              Split result
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value)
                  setPage(1)
                }}
                className={`mt-1 block ${field}`}
              >
                {SPLIT_FILTERS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500">
              From
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => {
                  setFrom(e.target.value)
                  setPage(1)
                }}
                className={`mt-1 block ${field}`}
              />
            </label>
            <label className="text-xs text-slate-500">
              To
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => {
                  setTo(e.target.value)
                  setPage(1)
                }}
                className={`mt-1 block ${field}`}
              />
            </label>
          </div>
        </div>

        <div className="mt-1 rounded-xl border border-slate-200 bg-white">
          {list.isPending && (
            <p className="flex items-center gap-2 p-4 text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading…
            </p>
          )}
          {list.isError && <div className="p-4"><Alert>{list.error.message}</Alert></div>}
          {list.data && list.data.items.length === 0 && (
            <p className="p-6 text-slate-600">
              {debounced || status || from || to ? 'No salary payments match these filters.' : 'No salary payments yet.'}
            </p>
          )}
          {list.data && list.data.items.length > 0 && (
            <div className={`overflow-x-auto ${list.isFetching ? 'opacity-60' : ''}`}>
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Salary payments, page {page} of {pages}</caption>
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className={th}>Employee</th>
                    <th scope="col" className={th}>Pay ID</th>
                    <th scope="col" className={th}>Provider reference</th>
                    <th scope="col" className={th}>Received</th>
                    <th scope="col" className={`${th} text-right`}>Amount</th>
                    <th scope="col" className={th}>Split result</th>
                    <th scope="col" className={`${th} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((p) => {
                    const st = runStatus(p.split_status)
                    return (
                      <tr key={p.id} className="border-b border-slate-50 last:border-0">
                        <td className="px-3 py-3">
                          <span className="text-sm text-slate-900">{p.first_name} {p.last_name}</span>
                          <span className="block max-w-40 truncate text-[11px] text-slate-500" title={p.email}>{p.email}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">{p.pay_id}</td>
                        <td className="px-3 py-3">
                          <span className="block max-w-44 truncate" title={p.reference}>{p.reference}</span>
                          {p.simulated && (
                            <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 text-[10px] text-slate-600">Sandbox</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">{formatDateTime(p.received_at)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-slate-900">
                          {formatNaira(p.amount_kobo)}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`whitespace-nowrap rounded-md px-2 py-0.5 ${st.cls}`}>{st.label}</span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setOpen(p)}
                            aria-label={`Open ${p.pay_id} for ${p.first_name} ${p.last_name}`}
                            className="inline-grid size-8 place-items-center rounded-lg text-slate-700 hover:bg-slate-100"
                          >
                            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>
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
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-1 pt-3 text-sm text-slate-500">
            <span>Showing {list.data.items.length} of {list.data.total} salary payments</span>
            <Pagination page={page} pages={pages} onChange={setPage} />
          </div>
        )}
      </section>

      {open && <PaymentDetail payment={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

// One salary payment: its details and provider reference, then the split it started.
function PaymentDetail({ payment: p, onClose }: { payment: AdminSalaryPayment; onClose: () => void }) {
  const run = useQuery({
    queryKey: ['admin-run', p.user_id, p.split_execution_id],
    queryFn: () => api.get<ExecutionDetail>(`/admin/users/${p.user_id}/view/splits/${p.split_execution_id}`),
    enabled: Boolean(p.split_execution_id),
  })
  const rows: [string, React.ReactNode][] = [
    ['Employee', `${p.first_name} ${p.last_name} (${p.email})`],
    ['Pay ID', p.pay_id],
    ['Provider reference', <span className="break-all">{p.reference}{p.simulated ? ' (sandbox)' : ''}</span>],
    ['Provider', p.provider],
    ['Into account', p.account_number ? `••••${p.account_number.slice(-4)}` : '—'],
    ['Amount', formatNaira(p.amount_kobo)],
    ['Received', formatDateTime(p.received_at)],
  ]
  return (
    <Modal title={`Salary payment ${p.pay_id}`} onClose={onClose}>
      <div className="space-y-5">
        <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-right text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>

        <h3 className="font-medium text-slate-900">Split result</h3>
        {!p.split_execution_id && <p className="text-sm text-slate-600">The split for this salary hasn't run yet.</p>}
        {run.isPending && p.split_execution_id && (
          <p className="flex items-center gap-2 text-sm text-slate-500" role="status">
            <Spinner className="text-brand-500" /> Loading…
          </p>
        )}
        {run.isError && <Alert>{run.error.message}</Alert>}
        {run.data && <SplitRunResult detail={run.data} />}

        <div className="flex justify-end gap-3">
          <Link
            to={`/admin/users/${p.user_id}`}
            onClick={onClose}
            className="inline-flex h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Open employee
          </Link>
        </div>
      </div>
    </Modal>
  )
}
