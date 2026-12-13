import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { WalletForm } from '../components/WalletForm'
import { BeneficiaryForm } from '../components/BeneficiaryForm'
import { MoveMoneyDialog } from '../components/MoveMoneyDialog'
import { ActivityTable, type FilterOption } from '../components/ActivityTable'
import { CategoryIcon } from '../components/CategoryIcon'
import { TargetBar } from '../components/TargetBar'
import { TickBox } from '../components/TickBox'
import { useTicks } from '../lib/ticks'
import { SmallIcon } from '../components/DestinationIcons'
import { ICON } from '../lib/icons'
import { api, ApiError } from '../lib/api'
import { walletStyle } from '../lib/categories'
import { formatNaira, humanize, ordinal } from '../lib/money'
import type { Beneficiary, Rule, SalaryAccountInfo, Wallet } from '../lib/types'

type Removal = { kind: 'wallet' | 'beneficiary'; id: string; name: string }
type Tab = 'wallets' | 'beneficiaries'

// Figma: All | Money in | Money out above the wallet activity.
const WALLET_FILTERS: FilterOption[] = [
  { value: 'wallets', label: 'All' },
  { value: 'wallet', label: 'Money in' },
  { value: 'withdrawal', label: 'Money out' },
]

const BENEFICIARY_FILTERS = ['all', 'active', 'paused'] as const

// Figma dates on this page: "Dec 23 2026" (created) and "Nov 25th" (next split).
function createdDay(iso: string) {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-US', { month: 'short' })} ${d.getDate()} ${d.getFullYear()}`
}
function splitDay(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return `${new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short' })} ${ordinal(d)}`
}

function Loading() {
  return (
    <p className="flex items-center gap-2 text-slate-500" role="status">
      <Spinner className="text-brand-500" /> Loading…
    </p>
  )
}

export default function WalletsPage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'beneficiaries' ? 'beneficiaries' : 'wallets'
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const [walletForm, setWalletForm] = useState<{ wallet?: Wallet } | null>(
    tab === 'wallets' && params.get('create') === '1' ? {} : null,
  )
  // ?tab=beneficiaries&create=1 (from the rule form's "Add a beneficiary" link) opens the add form at once.
  const [beneficiaryForm, setBeneficiaryForm] = useState<{ id?: string } | null>(
    tab === 'beneficiaries' && params.get('create') === '1' ? {} : null,
  )
  const [removing, setRemoving] = useState<Removal | null>(null)
  const [moving, setMoving] = useState<Wallet | null>(null)

  function chooseTab(t: Tab) {
    setParams(t === 'beneficiaries' ? { tab: t } : {}, { replace: true })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Destinations</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Destinations
        </nav>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Destination type" className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            {(
              [
                ['wallets', 'Wallets'],
                ['beneficiaries', 'Beneficiary'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => chooseTab(key)}
                className={`rounded-lg px-4 py-1.5 text-sm font-medium ${
                  tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'wallets' ? (
            <Button className="h-10" onClick={() => setWalletForm({})}>+ Create Wallet</Button>
          ) : (
            <Button className="h-10" onClick={() => setBeneficiaryForm({})}>+ Add beneficiary</Button>
          )}
        </div>

        <div role="tabpanel" className="mt-5">
          {tab === 'wallets' ? (
            <>
              {wallets.isPending && <Loading />}
              {wallets.isError && <Alert>{wallets.error.message}</Alert>}
              {wallets.data?.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center">
                  <p className="font-semibold text-slate-900">No wallet yet</p>
                  <p className="text-sm text-slate-500">Create one for savings, rent or emergencies.</p>
                </div>
              )}
              {wallets.data && wallets.data.length > 0 && (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {wallets.data.map((w) => (
                    <WalletCard
                      key={w.id}
                      wallet={w}
                      onMove={() => setMoving(w)}
                      onEdit={() => setWalletForm({ wallet: w })}
                      onRemove={() => setRemoving({ kind: 'wallet', id: w.id, name: w.name })}
                    />
                  ))}
                </ul>
              )}
              <div className="mt-5">
                <ActivityTable
                  title="All Wallet Activity"
                  filters={WALLET_FILTERS}
                  emptyText="Money your split rules move into wallets, and money you move out, will show here."
                />
              </div>
            </>
          ) : (
            <BeneficiaryTable
              onEdit={(id) => setBeneficiaryForm({ id })}
              onRemove={(b) => setRemoving({ kind: 'beneficiary', id: b.id, name: b.name })}
              query={beneficiaries}
            />
          )}
        </div>
      </section>

      {tab === 'beneficiaries' && (
        <ActivityTable title="All Beneficiary Transfers" fixedType="transfer" emptyText="Bank transfers to your beneficiaries will show here." />
      )}

      {walletForm && (
        <WalletForm
          wallet={walletForm.wallet}
          onClose={() => {
            setWalletForm(null)
            if (params.get('create')) setParams({}, { replace: true }) // so a refresh doesn't reopen it
          }}
        />
      )}
      {beneficiaryForm && <BeneficiaryForm beneficiaryId={beneficiaryForm.id} onClose={() => setBeneficiaryForm(null)} />}
      {removing && <RemoveDialog item={removing} onClose={() => setRemoving(null)} />}
      {moving && <MoveMoneyDialog wallet={moving} onClose={() => setMoving(null)} />}
    </div>
  )
}

function WalletCard({ wallet: w, onMove, onEdit, onRemove }: { wallet: Wallet; onMove: () => void; onEdit: () => void; onRemove: () => void }) {
  const style = walletStyle(w)
  const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : null
  return (
    <li className={`flex flex-col rounded-2xl p-5 ${style.soft}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <CategoryIcon category={w.category} bg={style.bg} />
          <div>
            <h2 className="font-semibold text-slate-900">{w.name}</h2>
            <p className="text-xs text-slate-500">{humanize(w.category)}</p>
          </div>
        </div>
        <p className="text-xl font-semibold text-slate-900">{formatNaira(w.balance_kobo)}</p>
      </div>

      {pct !== null && w.target_kobo ? (
        <div className="mt-5 mb-5">
          <div className="flex justify-between text-xs text-slate-600">
            <span>Target: {formatNaira(w.target_kobo)}</span>
            <span className="font-medium">{pct}%</span>
          </div>
          <TargetBar pct={pct} label={`${w.name}: progress to target`} />
        </div>
      ) : (
        <p className="mt-5 text-xs text-slate-500">No targeted amount.</p>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-4 text-xs">
        <span className="text-slate-500">Created: {createdDay(w.created_at)}</span>
        <span className="flex items-center gap-1">
          <button type="button" onClick={onMove} disabled={w.balance_kobo <= 0} aria-label={`Move money out of ${w.name}`} title="Move money out" className="rounded-lg p-2 text-slate-600 hover:bg-white disabled:opacity-40">
            <SmallIcon d={ICON.moveOut} />
          </button>
          <button type="button" onClick={onEdit} aria-label={`Edit ${w.name}`} title="Edit" className="rounded-lg p-2 text-slate-600 hover:bg-white">
            <SmallIcon d={ICON.edit} />
          </button>
          <button type="button" onClick={onRemove} aria-label={`Remove ${w.name}`} title="Remove" className="rounded-lg p-2 text-red-600 hover:bg-white">
            <SmallIcon d={ICON.trash} />
          </button>
          <Link to={`/app/wallets/${w.id}`} className="ml-1 whitespace-nowrap font-medium text-slate-900 hover:underline">
            View wallet →
          </Link>
        </span>
      </div>
    </li>
  )
}

// Figma "All Beneficiary" table: recipient, bank, account, category, next split, actions.
function BeneficiaryTable({
  query,
  onEdit,
  onRemove,
}: {
  query: { data?: Beneficiary[]; isPending: boolean; isError: boolean; error: Error | null }
  onEdit: (id: string) => void
  onRemove: (b: Beneficiary) => void
}) {
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const [filter, setFilter] = useState<(typeof BENEFICIARY_FILTERS)[number]>('all')
  const [search, setSearch] = useState('')

  const ruleFor = new Map((rules.data ?? []).filter((r) => r.destination_type === 'beneficiary').map((r) => [r.destination_id, r]))
  const q = search.trim().toLowerCase()
  const list = (query.data ?? []).filter((b) => {
    const st = ruleFor.get(b.id)?.status
    return (
      (filter === 'all' || st === filter) &&
      (!q || b.name.toLowerCase().includes(q) || b.bank_name.toLowerCase().includes(q) || (b.account_name ?? '').toLowerCase().includes(q))
    )
  })
  const nextDate = salary.data?.next_expected_salary_date
  const ticks = useTicks(list.map((b) => b.id))

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">All Beneficiary</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search beneficiaries</span>
            <SmallIcon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-44 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
            />
          </label>
          <div role="group" aria-label="Filter by rule status" className="flex rounded-xl border border-slate-200 bg-white p-1">
            {BENEFICIARY_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize ${filter === f ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl bg-white">
        {query.isPending && <div className="p-4"><Loading /></div>}
        {query.isError && <div className="p-4"><Alert>{query.error?.message}</Alert></div>}
        {query.data && query.data.length === 0 && (
          <p className="p-8 text-center text-slate-600">No beneficiary yet. Add a bank account your split rules can send money to.</p>
        )}
        {query.data && query.data.length > 0 && list.length === 0 && <p className="p-8 text-center text-slate-600">Nothing matches.</p>}
        {list.length > 0 && (
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Your beneficiaries</caption>
            <thead className="text-slate-500">
              <tr className="border-b border-slate-100">
                <th scope="col" className="w-8 py-3 pl-4">
                  <TickBox checked={ticks.all} indeterminate={ticks.some} onChange={ticks.toggleAll} label="Tick every beneficiary" />
                </th>
                <th scope="col" className="px-4 py-2 font-medium">Recipient / Entity</th>
                <th scope="col" className="py-2 pr-4 font-medium">Bank Name</th>
                <th scope="col" className="py-2 pr-4 font-medium">Account Number</th>
                <th scope="col" className="py-2 pr-4 font-medium">Category</th>
                <th scope="col" className="py-2 pr-4 font-medium">Next split</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => {
                const rule = ruleFor.get(b.id)
                return (
                  <tr key={b.id} className="border-b border-slate-50">
                    <td className="py-3 pl-4">
                      <TickBox checked={ticks.has(b.id)} onChange={() => ticks.toggle(b.id)} label={`Tick ${b.name}`} />
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/app/wallets/beneficiaries/${b.id}`} className="text-slate-900 hover:underline">{b.name}</Link>
                    </td>
                    <td className="py-3 pr-4">{b.bank_name}</td>
                    <td className="py-3 pr-4">{b.account_number}</td>
                    <td className="py-3 pr-4">
                      <span className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1">{humanize(b.category)}</span>
                    </td>
                    <td className="py-3 pr-4 font-medium">
                      {/* Figma shows the date of the next split; with no active rule there is none. */}
                      {rule?.status === 'active' && nextDate ? splitDay(nextDate) : '—'}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex justify-end gap-1">
                        <Link to={`/app/wallets/beneficiaries/${b.id}`} aria-label={`View ${b.name}`} title="View" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">
                          <SmallIcon d={ICON.eye} />
                        </Link>
                        <button type="button" onClick={() => onEdit(b.id)} aria-label={`Edit ${b.name}`} title="Edit" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">
                          <SmallIcon d={ICON.edit} />
                        </button>
                        <button type="button" onClick={() => onRemove(b)} aria-label={`Remove ${b.name}`} title="Remove" className="rounded-lg p-2 text-red-600 hover:bg-red-50">
                          <SmallIcon d={ICON.trash} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {query.data && query.data.length > 0 && (
        <p className="mt-3 text-sm text-slate-500">
          Showing {list.length} of {query.data.length} activity entries
        </p>
      )}
    </div>
  )
}

function RemoveDialog({ item, onClose }: { item: Removal; onClose: () => void }) {
  const queryClient = useQueryClient()
  const path = item.kind === 'wallet' ? 'wallets' : 'beneficiaries'
  const remove = useMutation({
    mutationFn: () => api.del(`/${path}/${item.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [path] })
      onClose()
    },
  })
  const code = remove.error instanceof ApiError ? remove.error.code : ''

  return (
    <Modal title={`Remove ${item.name}?`} onClose={onClose} busy={remove.isPending}>
      <p className="text-slate-700">
        {item.kind === 'wallet'
          ? 'The wallet disappears from your list. Its past movements stay in your records.'
          : "You won't be able to send money to this account until you add it again. Past transfers stay in your history."}
      </p>
      {remove.isError && (
        <div className="mt-4">
          <Alert>
            {remove.error.message}{' '}
            {code === 'has_split_rule' && <Link to="/app/rules" className="font-medium underline">Go to Split Rules</Link>}
          </Alert>
        </div>
      )}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={onClose} disabled={remove.isPending}>Cancel</Button>
        <Button variant="danger" onClick={() => remove.mutate()} loading={remove.isPending}>Remove</Button>
      </div>
    </Modal>
  )
}
