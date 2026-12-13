import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { Avatar } from '../components/Avatar'
import { CopyButton } from '../components/CopyButton'
import { CategoryIcon } from '../components/CategoryIcon'
import { KycBadge } from '../components/KycBadge'
import { ActivityTable, type FilterOption } from '../components/ActivityTable'
import { TickBox } from '../components/TickBox'
import { useTicks } from '../lib/ticks'
import { api, ApiError } from '../lib/api'
import { categoryStyle, walletStyle } from '../lib/categories'
import { formatDateTime, formatDay, formatNaira, formatBps, humanize, ordinal } from '../lib/money'
import type { AdminUserDetail, Beneficiary, Rule, SalaryAccountInfo, Wallet } from '../lib/types'

// Figma "Manage Users → one user": header, four cards and five read-only tabs.
// Every list is fetched through /api/admin/users/<id>/view/..., the admin's read-only window
// onto the user's own pages (see backend admin/view.go). Nothing here can change the user's data.

type Tab = 'transactions' | 'split' | 'wallets' | 'beneficiary' | 'profile'
const TABS: { id: Tab; label: string }[] = [
  { id: 'transactions', label: 'Transactions' },
  { id: 'split', label: 'Split' },
  { id: 'wallets', label: 'Wallets' },
  { id: 'beneficiary', label: 'Beneficiary' },
  { id: 'profile', label: 'Profile & Verification' },
]

const TRANSACTION_FILTERS: FilterOption[] = [
  { value: 'all', label: 'All' },
  { value: 'wallets', label: 'Wallet' },
  { value: 'transfer', label: 'Beneficiary' },
]
const WALLET_FILTERS: FilterOption[] = [
  { value: 'wallets', label: 'All' },
  { value: 'wallet', label: 'Money in' },
  { value: 'withdrawal', label: 'Money out' },
]

const fmtDate = (iso: string) => new Date(iso).toISOString().slice(0, 10) // 2026-02-14, as in Figma

export default function AdminUserPage() {
  const { id = '' } = useParams()
  const [tab, setTab] = useState<Tab>('transactions')
  const base = `/admin/users/${id}/view`
  const user = useQuery({ queryKey: ['admin-user', id], queryFn: () => api.get<AdminUserDetail>(`/admin/users/${id}`) })

  if (user.isPending) {
    return (
      <p className="flex items-center gap-2 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  }
  if (user.isError) return <Alert>{user.error.message}</Alert>
  const u = user.data
  const name = `${u.first_name} ${u.last_name}`

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Users</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/admin" className="text-brand-600 hover:underline">Dashboard</Link> /{' '}
          <Link to="/admin/users" className="text-brand-600 hover:underline">Manage Users</Link> / {name}
        </nav>
      </div>

      <section className="flex flex-wrap items-center gap-5 rounded-3xl bg-slate-100/70 p-6">
        <span className="rounded-full border-4 border-white shadow-sm">
          <Avatar firstName={u.first_name} photoVersion={u.photo_version} src={`/api${base}/photo`} size="size-20" text="text-2xl" />
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-3 text-3xl font-medium text-slate-900">
            {name} <KycBadge status={u.kyc_status} />
          </p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-slate-600">
            <span className="text-lg text-slate-800">{u.email}</span>
            <span>Country: {u.country === 'NG' ? 'Nigeria' : (u.country ?? '—')}</span>
            <span>Joined: {fmtDate(u.joined_at)}</span>
          </p>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card title="Active Wallet" onOpen={() => setTab('wallets')} value={String(u.wallets)}
          note={`Cumulative balance: NGN ${(u.wallet_balance_kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`} />
        <Card title="Saved Beneficiaries" onOpen={() => setTab('beneficiary')} value={String(u.beneficiaries)}
          note={`Across ${u.beneficiary_categories} categor${u.beneficiary_categories === 1 ? 'y' : 'ies'}`} />
        <Card title="Active Split Rule" onOpen={() => setTab('split')} value={String(u.active_rules)} />
        <Card title="Expected Salary Date" onOpen={() => setTab('profile')}
          value={u.expected_salary_day ? `${ordinal(u.expected_salary_day)} of month` : 'Not set'} />
      </div>

      <div role="tablist" aria-label="User details" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="user-tabpanel"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.id ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="user-tabpanel" aria-labelledby={`tab-${tab}`} className="rounded-3xl border border-slate-200 bg-white p-4">
        {tab === 'transactions' && (
          <ActivityTable title="Financial Activity" apiBase={base} filters={TRANSACTION_FILTERS} emptyText="No activity yet." />
        )}
        {tab === 'split' && <RulesTab base={base} />}
        {tab === 'wallets' && <WalletsTab base={base} />}
        {tab === 'beneficiary' && <BeneficiaryTab base={base} />}
        {tab === 'profile' && <ProfileTab user={u} />}
      </div>
    </div>
  )
}

function Card({ title, value, note, onOpen }: { title: string; value: string; note?: string; onOpen: () => void }) {
  return (
    <section className="flex min-h-40 flex-col rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <h2 className="text-base text-slate-800">{title}</h2>
        <button type="button" onClick={onOpen} aria-label={`${title}: open tab`} className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <p className="mt-auto pt-6 text-3xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-sm text-slate-500">{note}</p>}
    </section>
  )
}

// A table section with a title, a search box and filter buttons (used by the Split and Beneficiary tabs).
function TableBox({
  title,
  search,
  onSearch,
  filter,
  onFilter,
  children,
  footer,
}: {
  title: string
  search: string
  onSearch: (v: string) => void
  filter: string
  onFilter: (v: 'all' | 'active' | 'paused') => void
  children: ReactNode
  footer: string
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg text-slate-900">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label>
            <span className="sr-only">Search {title}</span>
            <input
              type="search"
              placeholder="Search"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              className="h-10 w-44 rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
            />
          </label>
          <div role="group" aria-label="Filter" className="flex rounded-xl border border-slate-200 bg-white p-1">
            {(['all', 'active', 'paused'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => onFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-sm ${filter === f ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-600'}`}
              >
                {humanize(f)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">{children}</div>
      <p className="mt-3 text-sm text-slate-500">{footer}</p>
    </section>
  )
}

function Loading({ q }: { q: { isPending: boolean; isError: boolean; error: Error | null } }) {
  if (q.isPending) {
    return (
      <p className="flex items-center gap-2 p-4 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  }
  if (q.isError) return <Alert>{q.error?.message}</Alert>
  return null
}

function RulesTab({ base }: { base: string }) {
  const rules = useQuery({ queryKey: ['admin-view', base, 'rules'], queryFn: () => api.get<Rule[]>(`${base}/rules`) })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all')
  const q = search.trim().toLowerCase()
  const shown = (rules.data ?? []).filter(
    (r) => (filter === 'all' || r.status === filter) && (!q || `${r.name} ${r.destination_name}`.toLowerCase().includes(q)),
  )
  const ticks = useTicks(shown.map((r) => r.id))
  if (!rules.data) return <Loading q={rules} />

  return (
    <TableBox title="All Split Rules" search={search} onSearch={setSearch} filter={filter} onFilter={setFilter}
      footer={`Showing ${shown.length} of ${rules.data.length} rules`}>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-500">
          <tr className="border-b border-slate-100">
            <th scope="col" className="w-8 py-3 pl-4">
              <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every rule" />
            </th>
            <th scope="col" className="px-4 py-3 font-medium">Rule Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Destination</th>
            <th scope="col" className="px-4 py-3 font-medium">Method</th>
            <th scope="col" className="px-4 py-3 font-medium">Date Created</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Allocated This Month</th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No rules match.</td></tr>
          )}
          {shown.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 last:border-0">
              <td className="py-3 pl-4">
                <TickBox checked={ticks.has(r.id)} onChange={() => ticks.toggle(r.id)} label={`Tick ${r.name}`} />
              </td>
              <td className="px-4 py-3 text-slate-900">{r.name}</td>
              <td className="px-4 py-3 text-slate-700">
                {r.destination_name} ({r.destination_type === 'wallet' ? 'wallet' : 'bank transfer'})
              </td>
              <td className="px-4 py-3">{r.method === 'fixed' ? formatNaira(r.amount_kobo ?? 0) : formatBps(r.percentage_bps ?? 0)}</td>
              <td className="whitespace-nowrap px-4 py-3">{formatDateTime(r.created_at)}</td>
              <td className="px-4 py-3 text-right font-medium">{formatNaira(r.allocated_this_month_kobo ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  )
}

function WalletsTab({ base }: { base: string }) {
  const wallets = useQuery({ queryKey: ['admin-view', base, 'wallets'], queryFn: () => api.get<Wallet[]>(`${base}/wallets`) })
  return (
    <div className="space-y-4">
      {!wallets.data ? (
        <Loading q={wallets} />
      ) : wallets.data.length === 0 ? (
        <p className="p-4 text-slate-500">This user has no wallets yet.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {wallets.data.map((w) => {
            const style = walletStyle(w)
            const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : null
            return (
              <li key={w.id} className={`rounded-2xl p-5 ${style.soft}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <CategoryIcon category={w.category} bg={style.bg} size="size-12" />
                    <div>
                      <p className="font-medium text-slate-900">{w.name}</p>
                      <p className="text-xs text-slate-600">{humanize(w.category)}</p>
                    </div>
                  </div>
                  <p className="text-2xl text-slate-900">{formatNaira(w.balance_kobo)}</p>
                </div>
                {pct !== null ? (
                  <div className="mt-6">
                    <div className="flex justify-between text-xs text-slate-700">
                      <span>Target: {formatNaira(w.target_kobo!)}</span>
                      <span className="font-medium">{pct}%</span>
                    </div>
                    {/* Figma: a dark striped bar with a round knob where the progress ends. */}
                    <div className="relative mt-2 h-4 rounded-full bg-white/70" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${w.name} target progress`}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundImage: 'repeating-linear-gradient(135deg, #1e293b 0 4px, #475569 4px 7px)',
                        }}
                      />
                      <span
                        className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-300 bg-gradient-to-b from-white to-slate-300 shadow"
                        style={{ left: `${pct}%` }}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="mt-6 text-xs text-slate-600">No target amount</p>
                )}
                <p className="mt-5 border-t border-dashed border-slate-300 pt-4 text-center text-sm text-slate-600">
                  Created: {new Date(w.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </li>
            )
          })}
        </ul>
      )}
      <ActivityTable title="All Wallet Activity" apiBase={base} filters={WALLET_FILTERS} emptyText="No wallet activity yet." />
    </div>
  )
}

function BeneficiaryTab({ base }: { base: string }) {
  const queryClient = useQueryClient()
  const [viewing, setViewing] = useState<Beneficiary | null>(null)
  const [removing, setRemoving] = useState<Beneficiary | null>(null)
  // base is /admin/users/<id>/view; the delete route is /admin/users/<id>/beneficiaries/<b>
  const userBase = base.replace(/\/view$/, '')
  const remove = useMutation({
    mutationFn: (b: Beneficiary) => api.del(`${userBase}/beneficiaries/${b.id}`),
    onSuccess: () => {
      setRemoving(null)
      queryClient.invalidateQueries({ queryKey: ['admin-view', base] })
      queryClient.invalidateQueries({ queryKey: ['admin-user'] })
    },
  })
  const removeError = remove.error instanceof ApiError ? remove.error : null
  const list = useQuery({ queryKey: ['admin-view', base, 'beneficiaries'], queryFn: () => api.get<Beneficiary[]>(`${base}/beneficiaries`) })
  const rules = useQuery({ queryKey: ['admin-view', base, 'rules'], queryFn: () => api.get<Rule[]>(`${base}/rules`) })
  const salary = useQuery({ queryKey: ['admin-view', base, 'salary'], queryFn: () => api.get<SalaryAccountInfo>(`${base}/salary-account`) })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all')

  // "Active" = this recipient has an active rule, so money goes to them on the next salary.
  const ruleFor = new Map((rules.data ?? []).filter((r) => r.destination_type === 'beneficiary').map((r) => [r.destination_id, r]))
  const next = salary.data?.next_expected_salary_date
  const q = search.trim().toLowerCase()
  const shown = (list.data ?? []).filter((b) => {
    const active = ruleFor.get(b.id)?.status === 'active'
    return (filter === 'all' || (filter === 'active') === active) && (!q || `${b.name} ${b.bank_name}`.toLowerCase().includes(q))
  })
  const ticks = useTicks(shown.map((b) => b.id))
  if (!list.data || !rules.data) return <Loading q={!list.data ? list : rules} />

  return (
    <TableBox title="All Beneficiary" search={search} onSearch={setSearch} filter={filter} onFilter={setFilter}
      footer={`Showing ${shown.length} of ${list.data.length} beneficiaries`}>
      <table className="w-full text-left text-sm">
        <thead className="text-slate-500">
          <tr className="border-b border-slate-100">
            <th scope="col" className="w-8 py-3 pl-4">
              <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every beneficiary" />
            </th>
            <th scope="col" className="px-4 py-3 font-medium">Recipient / Entity</th>
            <th scope="col" className="px-4 py-3 font-medium">Bank Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Account Number</th>
            <th scope="col" className="px-4 py-3 font-medium">Category</th>
            <th scope="col" className="px-4 py-3 font-medium">Next split</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Action</th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No beneficiaries match.</td></tr>
          )}
          {shown.map((b) => {
            const active = ruleFor.get(b.id)?.status === 'active'
            return (
              <tr key={b.id} className="border-b border-slate-50 last:border-0">
                <td className="py-3 pl-4">
                  <TickBox checked={ticks.has(b.id)} onChange={() => ticks.toggle(b.id)} label={`Tick ${b.name}`} />
                </td>
                <td className="px-4 py-3 text-slate-900">{b.name}</td>
                <td className="px-4 py-3">{b.bank_name}</td>
                <td className="px-4 py-3 font-mono">{b.account_number}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-lg border border-slate-200 px-2.5 py-1 ${categoryStyle(b.category).fg}`}>{humanize(b.category)}</span>
                </td>
                <td className="px-4 py-3 font-medium">{active && next ? formatDay(next) : '—'}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" onClick={() => setViewing(b)} aria-label={`View ${b.name}`} title="View"
                      className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100">
                      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
                      </svg>
                    </button>
                    <button type="button" onClick={() => { remove.reset(); setRemoving(b) }} aria-label={`Delete ${b.name}`} title="Delete"
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50">
                      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewing(null)}>
          <dl className="space-y-3 text-sm">
            <Row label="Bank Name" value={viewing.bank_name} />
            <Row label="Account Number" value={viewing.account_number} />
            <Row label="Account Name" value={viewing.account_name ?? '—'} />
            <Row label="Category" value={humanize(viewing.category)} />
            <Row label="Narration" value={viewing.narration ?? '—'} />
          </dl>
        </Modal>
      )}
      {removing && (
        <Modal title={`Delete ${removing.name}?`} onClose={() => setRemoving(null)} busy={remove.isPending}>
          <p className="-mt-4 text-slate-600">
            This removes the beneficiary from this user's account. Past transfers stay in their history.
          </p>
          {removeError && <div className="mt-4"><Alert>{removeError.message}</Alert></div>}
          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setRemoving(null)} disabled={remove.isPending}>Cancel</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(removing)}>Delete</Button>
          </div>
        </Modal>
      )}
    </TableBox>
  )
}

function ProfileTab({ user }: { user: AdminUserDetail }) {
  const latest = user.kyc[0]
  const approvedID = user.kyc.find((k) => k.status === 'approved')
  const selfieOK = latest ? latest.liveness_passed === true && latest.selfie_matched === true : false
  const first = user.bank_accounts[0]

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <div className="space-y-1 rounded-2xl bg-slate-50 p-2">
        <h2 className="px-3 pb-3 pt-3 text-lg text-slate-900">Account Details</h2>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          {first ? (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-slate-500">Account Number:</p>
                  <p className="text-4xl font-medium tracking-wide text-slate-900">{first.account_number}</p>
                </div>
                <CopyButton text={first.account_number} label="account number" />
              </div>
              <p className="mt-3 text-sm text-slate-500">Account Name:</p>
              <p className="font-medium text-slate-900">{user.account_name}</p>
              <p className="mt-3 text-sm text-slate-500">Bank Name:</p>
              <p className="font-medium text-slate-900">{user.bank_accounts.map((b) => b.bank_name).join(' / ')}</p>
            </>
          ) : (
            <p className="text-sm text-slate-600">No salary account opened yet.</p>
          )}
        </div>
        <h2 className="px-3 pb-3 pt-5 text-lg text-slate-900">Other Details</h2>
        <dl className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <Row label="Salary Amount" value={user.expected_salary_kobo ? formatNaira(user.expected_salary_kobo) : '—'} />
          <Row label="Phone Number" value={user.phone_masked ?? '—'} />
          <Row
            label="Government ID / BVN / NIN"
            value={approvedID ? `${approvedID.id_type.toUpperCase()} ${approvedID.id_number_masked}` : '—'}
          />
        </dl>
      </div>

      <div className="rounded-2xl bg-slate-50 p-2">
        <h2 className="px-3 pb-3 pt-3 text-lg text-slate-900">KYC Verification Checklist:</h2>
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          {!latest ? (
            <p className="text-sm text-slate-600">This user hasn't submitted identity verification yet.</p>
          ) : (
            <>
              <CheckRow
                title="Biometric Selfie"
                date={latest.created_at}
                ok={selfieOK}
                by="by: Automated Liveness AI"
              />
              <CheckRow
                title={latest.id_type.toUpperCase()}
                date={latest.created_at}
                ok={latest.status === 'approved'}
                failed={latest.status === 'provider_error' ? 'Provider error' : undefined}
              />
              {user.kyc.length > 1 && (
                <p className="text-xs text-slate-500">
                  {user.kyc.length} attempts in total; the most recent is shown.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}:</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  )
}

function CheckRow({ title, date, ok, by, failed }: { title: string; date: string; ok: boolean; by?: string; failed?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-base text-slate-900">{title}</p>
        <p className="text-sm text-slate-500">Submitted: {fmtDate(date)}</p>
      </div>
      <div className="text-right">
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
          {ok ? 'Approved' : (failed ?? 'Not approved')}
        </span>
        {by && <p className="mt-2 text-sm text-slate-500">{by}</p>}
      </div>
    </div>
  )
}
