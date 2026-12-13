import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner, TextField } from '../components/ui'
import { Modal } from '../components/Modal'
import { StatCard } from '../components/StatCard'
import { KycBadge } from '../components/KycBadge'
import { api, ApiError } from '../lib/api'
import { formatDateTime, formatNaira, koboToInput, parseNaira } from '../lib/money'
import type { AdminOverview, AdminUser, AdminUserList } from '../lib/types'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'verified', label: 'Verified' },
  { value: 'unverified', label: 'Unverified' },
] as const
type Filter = (typeof FILTERS)[number]['value']

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

// A new search from the top bar's search button starts the list afresh.
export default function AdminUsersPage() {
  const [params] = useSearchParams()
  return <UsersList key={params.get('search') ?? ''} />
}

function UsersList() {
  const [params] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') ?? '')
  const [debounced, setDebounced] = useState(search.trim())
  const [filter, setFilter] = useState<Filter>('all')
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Users</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/admin" className="text-brand-600 hover:underline">Dashboard</Link> / Manage Users
        </nav>
      </div>

      {o && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard title="Total Users" value={String(o.total_users)} note="Registered" />
          <StatCard
            title="Verified Users"
            value={String(o.verified_users)}
            note={`${o.total_users ? Math.round((o.verified_users / o.total_users) * 100) : 0}% verification rate`}
          />
          <StatCard title="Pending Verification" value={String(o.unverified_users)} note="Not yet identity-verified" />
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">All Users</h2>
          <div className="flex flex-wrap items-end gap-3">
            <TextField
              label="Search by name or email"
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="w-64"
            />
            <div role="group" aria-label="Filter by verification" className="flex rounded-xl border border-slate-300 p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => {
                    setFilter(f.value)
                    setPage(1)
                  }}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    filter === f.value ? 'bg-ink-900 text-white' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!simulation && o && (
          <p className="mt-4 text-sm text-slate-500">Sandbox salary payments are turned off on this server.</p>
        )}

        <div className="mt-4">
          {users.isPending && (
            <p className="flex items-center gap-2 text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading…
            </p>
          )}
          {users.isError && <Alert>{users.error.message}</Alert>}
          {users.data && users.data.items.length === 0 && <p className="py-6 text-slate-600">No users match.</p>}
          {users.data && users.data.items.length > 0 && (
            <div className={`overflow-x-auto ${users.isFetching ? 'opacity-60' : ''}`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Users, page {page} of {pages}</caption>
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className="py-2 pr-4 font-medium">User</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Country</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Joined</th>
                    <th scope="col" className="py-2 pr-4 font-medium">KYC</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Salary account</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Total paid</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Pay day</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Last salary</th>
                    <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((u) => (
                    <tr key={u.id} className="border-b border-slate-50 align-top">
                      <td className="py-3 pr-4">
                        <span className="font-medium text-slate-900">{u.first_name} {u.last_name}</span>
                        {u.role === 'admin' && (
                          <span className="ml-2 rounded bg-ink-900 px-1.5 py-0.5 text-xs text-white">Admin</span>
                        )}
                        <span className="block text-xs text-slate-500">{u.email}</span>
                      </td>
                      <td className="py-3 pr-4">{u.country === 'NG' ? 'Nigeria' : u.country ?? '—'}</td>
                      <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(u.created_at)}</td>
                      <td className="py-3 pr-4">
                        <KycBadge status={u.kyc_status} />
                        {u.kyc_id_type && (
                          <span className="mt-1 block text-xs text-slate-500">{u.kyc_id_type.toUpperCase()} + selfie</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {u.has_salary_account ? (
                          <>
                            {u.salary_bank_name}
                            <span className="block font-mono text-xs text-slate-500">{u.salary_account_masked}</span>
                          </>
                        ) : (
                          <span className="text-slate-400">Not opened</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-medium">{formatNaira(u.total_paid_kobo)}</td>
                      <td className="py-3 pr-4">{u.expected_salary_day ? ordinal(u.expected_salary_day) : '—'}</td>
                      <td className="py-3 pr-4 text-right">{u.last_salary_kobo ? formatNaira(u.last_salary_kobo) : '—'}</td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {u.has_salary_account && simulation && (
                            <Button className="h-9 whitespace-nowrap px-3 text-sm" onClick={() => setPaying(u)}>
                              Pay salary
                            </Button>
                          )}
                          {u.role === 'user' && (
                            <Link
                              to={`/admin/users/${u.id}`}
                              aria-label={`View ${u.first_name} ${u.last_name}`}
                              className="grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                                <circle cx="12" cy="12" r="3" />
                              </svg>
                            </Link>
                          )}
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
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
            <span>
              Showing {users.data.items.length} of {users.data.total} users
            </span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" className="h-9 px-3" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span aria-live="polite">Page {page} of {pages}</span>
              <Button variant="secondary" className="h-9 px-3" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </section>

      {paying && <PaySalaryDialog user={paying} onClose={() => setPaying(null)} />}
    </div>
  )
}

function PaySalaryDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState(koboToInput(user.last_salary_kobo ?? 60000000))
  const [payer, setPayer] = useState('')
  const [localError, setLocalError] = useState('')
  const [key] = useState(() => crypto.randomUUID()) // the tally stick for this window

  const pay = useMutation({
    mutationFn: (kobo: number) =>
      api.post<{ payment_id: string; duplicate: boolean; amount_kobo: number }>(`/admin/users/${user.id}/pay-salary`, {
        amount_kobo: kobo,
        idempotency_key: key,
        payer_name: payer.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    },
  })
  const error = pay.error instanceof ApiError ? pay.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const kobo = parseNaira(amount)
    if (kobo === null || kobo <= 0) {
      setLocalError('Enter an amount like 600,000.')
      return
    }
    setLocalError('')
    pay.mutate(kobo)
  }

  if (pay.data) {
    return (
      <Modal title="Salary recorded" onClose={onClose}>
        <Alert tone="success">
          {formatNaira(pay.data.amount_kobo)} was paid into {user.first_name}'s salary account (sandbox).{' '}
          {pay.data.duplicate
            ? 'This was already recorded, so nothing was added twice.'
            : 'Their active split rules will run within a minute.'}
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  return (
    <Modal title={`Pay salary to ${user.first_name} ${user.last_name}`} onClose={onClose} busy={pay.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        <Alert tone="info">
          Sandbox only: no real money moves. This records a salary exactly as a real bank payment would, so the user's
          split rules run on it.
        </Alert>
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <TextField
          label="Salary amount"
          inputMode="decimal"
          leading="₦"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={localError || error?.fields.amount_kobo}
        />
        <TextField
          label="Sender name (optional)"
          placeholder="e.g Talent Nation Ltd"
          maxLength={100}
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
          error={error?.fields.payer_name}
          hint="Who the payment appears to come from. Use it to test rules that only apply to a specific sender."
        />
        <p className="text-sm text-slate-500">
          Into {user.salary_bank_name} {user.salary_account_masked}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pay.isPending}>Cancel</Button>
          <Button type="submit" loading={pay.isPending}>Pay salary</Button>
        </div>
      </form>
    </Modal>
  )
}
