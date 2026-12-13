import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { StatCard } from '../components/StatCard'
import { SearchBox } from '../components/SearchBox'
import { TickBox } from '../components/TickBox'
import { ReceiptDialog } from '../components/ReceiptDialog'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'
import { useTicks } from '../lib/ticks'
import { formatDate, formatNaira, humanize, ordinal } from '../lib/money'
import type { AdminOverview, AdminRecentPayments, AdminRecentUsers } from '../lib/types'

// Figma "Admin Dashboard → Overview": four cards, then "Recent Users" and "Recent Salary payment".
export default function AdminOverviewPage() {
  const me = useMe()
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.get<AdminOverview>('/admin/overview') })

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening'
  const o = overview.data
  const rate = o && o.total_users ? Math.round((o.verified_users / o.total_users) * 100) : 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-medium text-slate-900">{greeting}, {me.data?.first_name}!</h1>
        <p className="mt-1 text-sm text-slate-600">
          <strong className="font-semibold text-slate-900">{now.toLocaleDateString('en-US', { weekday: 'long' })}</strong>
          , {now.toLocaleDateString('en-US', { month: 'long' })} {ordinal(now.getDate())}, {now.getFullYear()}
        </p>
      </div>

      {overview.isPending && (
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      )}
      {overview.isError && <Alert>{overview.error.message}</Alert>}

      {o && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Total Users"
            to="/admin/users"
            value={String(o.total_users)}
            note={
              <span className="flex items-center justify-between gap-2">
                <span>Enrolled Employees</span>
                <Link to="/admin/users" className="text-brand-600 underline">Browse/view all</Link>
              </span>
            }
          />
          <StatCard title="Verified Users" to="/admin/users?filter=verified" value={String(o.verified_users)} note={`${rate}% verification rate`} />
          <StatCard
            title="Pending Verification"
            to="/admin/users?filter=unverified"
            value={String(o.unverified_users)}
            note="Pending compliance ID review"
          />
          <StatCard
            title="Total Salary Paid"
            to="/admin/users"
            value={formatNaira(o.total_salary_kobo)}
            note={`disbursed to ${o.paid_users} employee${o.paid_users === 1 ? '' : 's'}`}
          />
        </div>
      )}

      <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-2 lg:grid-cols-2">
        <RecentUsers />
        <RecentPayments />
      </div>
    </div>
  )
}

// Wait until typing pauses for 300ms before asking the server.
function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value.trim())
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), 300)
    return () => clearTimeout(t)
  }, [value])
  return debounced
}

// The grey box with a title, a search box, a table and a footer line, as in Figma.
function Box({
  title,
  search,
  onSearch,
  footer,
  children,
}: {
  title: string
  search: string
  onSearch: (v: string) => void
  footer: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col rounded-2xl bg-slate-50 p-2">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
        <h2 className="text-lg text-slate-900">{title}</h2>
        <SearchBox value={search} onChange={onSearch} label={`Search ${title}`} className="w-36" />
      </div>
      <div className="mt-1 flex-1 overflow-x-auto rounded-xl border border-slate-200 bg-white">{children}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1 pt-3 text-sm text-slate-500">{footer}</div>
    </section>
  )
}

function Loading({ q }: { q: { isPending: boolean; isError: boolean; error: Error | null } }) {
  if (q.isPending)
    return (
      <p className="flex items-center gap-2 p-4 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  if (q.isError) return <div className="p-4"><Alert>{q.error?.message}</Alert></div>
  return null
}

function MoreLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline">
      {children}
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  )
}

const eyeIcon = (
  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

function RecentUsers() {
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search)
  const list = useQuery({
    queryKey: ['admin-recent-users', debounced],
    queryFn: () => api.get<AdminRecentUsers>(`/admin/recent-users?search=${encodeURIComponent(debounced)}`),
    placeholderData: keepPreviousData,
  })
  const items = list.data?.items ?? []
  const ticks = useTicks(items.map((u) => u.id))

  return (
    <Box
      title="Recent Users"
      search={search}
      onSearch={setSearch}
      footer={
        <>
          <span>Showing {items.length} of {list.data?.total ?? 0} activity entries</span>
          <MoreLink to="/admin/users">View Full List</MoreLink>
        </>
      }
    >
      <Loading q={list} />
      {list.data && (
        <table className="w-full text-left text-xs">
          <caption className="sr-only">Newest employees</caption>
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-slate-100">
              <th scope="col" className="w-8 py-3 pl-4">
                <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every user" />
              </th>
              <th scope="col" className="px-3 py-3 font-medium">Employee</th>
              <th scope="col" className="px-3 py-3 font-medium">Joined</th>
              <th scope="col" className="px-3 py-3 font-medium">Verification</th>
              <th scope="col" className="px-3 py-3 font-medium">Status</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">{debounced ? 'No users match.' : 'No employees yet.'}</td></tr>
            )}
            {items.map((u) => (
              <tr key={u.id} className="border-b border-slate-50 last:border-0">
                <td className="py-3 pl-4">
                  <TickBox checked={ticks.has(u.id)} onChange={() => ticks.toggle(u.id)} label={`Tick ${u.first_name} ${u.last_name}`} />
                </td>
                <td className="px-3 py-3">
                  <span className="text-sm text-slate-900">{u.first_name} {u.last_name}</span>
                  <span className="block text-xs text-slate-500">{u.email}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-3">{formatDate(u.created_at)}</td>
                <td className="px-3 py-3">{u.kyc_status === 'approved' ? 'Verified' : humanize(u.kyc_status)}</td>
                <td className="px-3 py-3">
                  {/* PaySplit has no way to suspend an account, so every employee is Active. */}
                  <span className="rounded-md bg-green-50 px-2 py-0.5 text-xs text-green-700">Active</span>
                </td>
                <td className="px-3 py-3 text-right">
                  <Link
                    to={`/admin/users/${u.id}`}
                    aria-label={`View ${u.first_name} ${u.last_name}`}
                    className="inline-grid size-8 place-items-center rounded-lg text-slate-700 hover:bg-slate-100"
                  >
                    {eyeIcon}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Box>
  )
}

function RecentPayments() {
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search)
  const [receipt, setReceipt] = useState<{ userId: string; id: string } | null>(null)
  const list = useQuery({
    queryKey: ['admin-recent-payments', debounced],
    queryFn: () => api.get<AdminRecentPayments>(`/admin/recent-payments?search=${encodeURIComponent(debounced)}`),
    placeholderData: keepPreviousData,
  })
  const items = list.data?.items ?? []
  const ticks = useTicks(items.map((p) => p.id))

  return (
    <Box
      title="Recent Salary payment"
      search={search}
      onSearch={setSearch}
      footer={
        <>
          <span>Showing {items.length} of {list.data?.total ?? 0} activity entries</span>
          {/* There is no separate ledger screen in Figma; Manage Users shows each employee's total paid. */}
          <MoreLink to="/admin/users">View Full Ledger</MoreLink>
        </>
      }
    >
      <Loading q={list} />
      {list.data && (
        <table className="w-full text-left text-xs">
          <caption className="sr-only">Newest salary payments</caption>
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-slate-100">
              <th scope="col" className="w-8 py-3 pl-4">
                <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every payment" />
              </th>
              <th scope="col" className="px-2 py-3 font-medium">Employee</th>
              <th scope="col" className="px-2 py-3 font-medium">Pay ID</th>
              <th scope="col" className="px-2 py-3 font-medium">Status</th>
              <th scope="col" className="px-2 py-3 font-medium">Amount</th>
              <th scope="col" className="px-2 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">{debounced ? 'No payments match.' : 'No salary payments yet.'}</td></tr>
            )}
            {items.map((p) => (
              <tr key={p.id} className="border-b border-slate-50 last:border-0">
                <td className="py-3 pl-4">
                  <TickBox checked={ticks.has(p.id)} onChange={() => ticks.toggle(p.id)} label={`Tick payment ${p.pay_id}`} />
                </td>
                <td className="px-2 py-3">
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
                      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M12 19V5m0 0-5 5m5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <div>
                      <span className="text-sm text-slate-900">{p.first_name} {p.last_name}</span>
                      <span className="block text-xs text-slate-500">{p.email}</span>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-3">{p.pay_id}</td>
                <td className="px-2 py-3">
                  <span className="rounded-md bg-green-50 px-2 py-0.5 text-xs text-green-700">Completed</span>
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-brand-600">-{formatNaira(p.amount_kobo)}</td>
                <td className="px-2 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => setReceipt({ userId: p.user_id, id: p.id })}
                    aria-label={`Download receipt for ${p.first_name} ${p.last_name}'s salary`}
                    title="Download receipt"
                    className="inline-grid size-8 place-items-center rounded-lg text-slate-700 hover:bg-slate-100"
                  >
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12 4v11m0 0-4-4m4 4 4-4M5 15v4h14v-4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {receipt && (
        <ReceiptDialog
          item={{ kind: 'salary', id: receipt.id }}
          apiBase={`/admin/users/${receipt.userId}/view`}
          onClose={() => setReceipt(null)}
        />
      )}
    </Box>
  )
}
