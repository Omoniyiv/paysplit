import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { PaySalaryDialog } from '../components/PaySalaryDialog'
import { StatCard } from '../components/StatCard'
import { SearchBox } from '../components/SearchBox'
import { Pagination } from '../components/Pagination'
import { api } from '../lib/api'
import { formatDateTime, formatNaira, humanize, ordinal } from '../lib/money'
import type { AdminOverview, AdminUser, AdminUserList } from '../lib/types'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'verified', label: 'Verified' },
  { value: 'unverified', label: 'Unverified' },
] as const
type Filter = (typeof FILTERS)[number]['value']

function toFilter(v: string | null): Filter {
  return v === 'verified' || v === 'unverified' ? v : 'all'
}

// Figma "Manage Users". A new search from the top bar, or a card's › on the Overview
// (?filter=verified), starts the list afresh.
export default function AdminUsersPage() {
  const [params] = useSearchParams()
  return <UsersList key={`${params.get('search') ?? ''}|${params.get('filter') ?? ''}`} />
}

// Why an employee can't receive an admin pay-in (PRD FR-30), or null when they can.
// Only verified users with an open salary account are eligible.
function payBlock(u: AdminUser, simulation: boolean): string | null {
  if (u.kyc_status !== 'approved') return 'Not verified'
  if (!u.has_salary_account) return 'No salary account'
  if (!simulation) return 'Sandbox pay-ins off'
  return null
}

const eyeIcon = (
  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

function UsersList() {
  const [params] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const [debounced, setDebounced] = useState(search.trim())
  const [filter, setFilter] = useState<Filter>(toFilter(params.get('filter')))
  const [page, setPage] = useState(1)
  const [paying, setPaying] = useState<AdminUser | null>(null)

  // Wait until typing pauses for 300ms before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.get<AdminOverview>('/admin/overview') })
  const users = useQuery({
    queryKey: ['admin-users', debounced, filter, page],
    queryFn: () =>
      api.get<AdminUserList>(`/admin/users?search=${encodeURIComponent(debounced)}&filter=${filter}&page=${page}`),
    placeholderData: keepPreviousData,
  })
  const pages = users.data ? Math.max(1, Math.ceil(users.data.total / users.data.page_size)) : 1
  const simulation = overview.data?.simulation_enabled ?? false
  const o = overview.data
  const th = 'px-3 py-3 font-medium'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl text-slate-900">Users</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/admin" className="text-brand-600 hover:underline">Dashboard</Link> / Manage Users
        </nav>
      </div>

      {o && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard title="Total Users" to="/admin/users" value={String(o.total_users)} note="Enrolled Employees" />
          <StatCard
            title="Verified Users"
            to="/admin/users?filter=verified"
            value={String(o.verified_users)}
            note={`${o.total_users ? Math.round((o.verified_users / o.total_users) * 100) : 0}% verification rate`}
          />
          <StatCard
            title="Pending Verification"
            to="/admin/users?filter=unverified"
            value={String(o.unverified_users)}
            note="Pending compliance ID review"
          />
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-2">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
          <h2 className="text-lg text-slate-900">All Employee</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox
              value={search}
              onChange={(v) => {
                setSearch(v)
                setPage(1)
              }}
              label="Search employees by name or email"
            />
            <div role="group" aria-label="Filter by verification" className="flex rounded-xl border border-slate-200 bg-white p-1">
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
                    filter === f.value ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-1 rounded-xl border border-slate-200 bg-white">
          {users.isPending && (
            <p className="flex items-center gap-2 p-4 text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading…
            </p>
          )}
          {users.isError && <div className="p-4"><Alert>{users.error.message}</Alert></div>}
          {users.data && users.data.items.length === 0 && <p className="p-6 text-slate-600">No employees match.</p>}
          {users.data && users.data.items.length > 0 && (
            <div className={`overflow-x-auto ${users.isFetching ? 'opacity-60' : ''}`}>
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Employees, page {page} of {pages}</caption>
                <thead className="text-xs text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className={th}>Employee</th>
                    <th scope="col" className={th}>Country</th>
                    <th scope="col" className={th}>Date Joined</th>
                    <th scope="col" className={th}>KYC Verification</th>
                    <th scope="col" className={th}>Salary Account</th>
                    <th scope="col" className={`${th} whitespace-nowrap`}>Total Amount paid</th>
                    <th scope="col" className={`${th} whitespace-nowrap`}>Pay date</th>
                    <th scope="col" className={th}>Salary Amount</th>
                    <th scope="col" className={th}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((u) => (
                    <tr key={u.id} className="border-b border-slate-50 last:border-0">
                      <td className="px-3 py-3">
                        <span className="text-slate-900">{u.first_name} {u.last_name}</span>
                        <span className="block max-w-36 truncate text-[11px] text-slate-500" title={u.email}>{u.email}</span>
                      </td>
                      <td className="px-3 py-3">{u.country === 'NG' ? 'Nigeria' : u.country ?? '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3">{formatDateTime(u.created_at)}</td>
                      <td className="px-3 py-3">
                        {u.kyc_status === 'approved' ? (
                          <span className="text-green-600">Verified</span>
                        ) : (
                          <span className="text-amber-700">{humanize(u.kyc_status)}</span>
                        )}
                        {u.kyc_id_type && (
                          <span className="block whitespace-nowrap text-[11px] text-slate-500">{u.kyc_id_type.toUpperCase()} + Biometrics ID</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {u.has_salary_account ? (
                          <>
                            <span className="whitespace-nowrap">{u.salary_bank_name} / PaySplit</span>
                            <span className="block text-[11px] text-slate-500">{u.salary_account_masked} NGN</span>
                          </>
                        ) : (
                          <span className="text-slate-400">Not opened</span>
                        )}
                      </td>
                      <td className="px-3 py-3">{formatNaira(u.total_paid_kobo)}</td>
                      <td className="px-3 py-3">{u.expected_salary_day ? ordinal(u.expected_salary_day) : '—'}</td>
                      <td className="px-3 py-3">{u.expected_salary_kobo ? formatNaira(u.expected_salary_kobo) : '—'}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {u.paid_this_month ? (
                            // Looks like Figma's green "Paid". Clicking it still lets an admin record another
                            // sandbox salary (useful for testing); the window says they were already paid.
                            u.has_salary_account && simulation ? (
                              <button
                                type="button"
                                onClick={() => setPaying(u)}
                                title="Already paid this month. Click to record another sandbox salary."
                                className="text-green-600 hover:underline"
                              >
                                Paid
                              </button>
                            ) : (
                              <span className="text-green-600">Paid</span>
                            )
                          ) : payBlock(u, simulation) ? (
                            // PRD FR-30: a user who can't be paid isn't selectable, and the reason is shown.
                            <span className="whitespace-nowrap text-[11px] text-slate-500" title="This employee can't receive a salary pay-in yet">
                              {payBlock(u, simulation)}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPaying(u)}
                              className="whitespace-nowrap rounded-md bg-brand-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-600"
                            >
                              Pay salary
                            </button>
                          )}
                          <Link
                            to={`/admin/users/${u.id}`}
                            aria-label={`View ${u.first_name} ${u.last_name}`}
                            className="grid size-8 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {eyeIcon}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {users.data && users.data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-1 pt-3 text-sm text-slate-500">
            <span>
              Showing {users.data.items.length} of {users.data.total} activity entries
            </span>
            <Pagination page={page} pages={pages} onChange={setPage} />
          </div>
        )}
      </section>

      {paying && <PaySalaryDialog user={paying} onClose={() => setPaying(null)} />}
    </div>
  )
}
