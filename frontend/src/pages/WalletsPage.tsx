import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner, TextField } from '../components/ui'
import { Modal } from '../components/Modal'
import { WalletForm } from '../components/WalletForm'
import { BeneficiaryForm } from '../components/BeneficiaryForm'
import { ActivityTable, type FilterOption } from '../components/ActivityTable'
import { CategoryIcon } from '../components/CategoryIcon'
import { api, ApiError } from '../lib/api'
import { categoryStyle } from '../lib/categories'
import { formatDay, formatNaira, humanize, koboToInput, parseNaira } from '../lib/money'
import type { Beneficiary, Wallet } from '../lib/types'

type Removal = { kind: 'wallet' | 'beneficiary'; id: string; name: string }
type Tab = 'wallets' | 'beneficiaries'

function Loading() {
  return (
    <p className="flex items-center gap-2 text-slate-500" role="status">
      <Spinner className="text-brand-500" /> Loading…
    </p>
  )
}

function SmallIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const EDIT = 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4'
const MOVE_OUT = 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-2'

// Figma: All | Money in | Money out above the wallet activity.
const WALLET_FILTERS: FilterOption[] = [
  { value: 'wallets', label: 'All' },
  { value: 'wallet', label: 'Money in' },
  { value: 'withdrawal', label: 'Money out' },
]
const TRASH = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'

export default function WalletsPage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'beneficiaries' ? 'beneficiaries' : 'wallets'
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const [walletForm, setWalletForm] = useState<{ wallet?: Wallet } | null>(params.get('create') === '1' ? {} : null)
  const [beneficiaryForm, setBeneficiaryForm] = useState<{ id?: string } | null>(null)
  const [removing, setRemoving] = useState<Removal | null>(null)
  const [viewing, setViewing] = useState<Wallet | null>(null)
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
            <Button className="h-10" onClick={() => setBeneficiaryForm({})}>+ Add Beneficiary</Button>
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
                      onView={() => setViewing(w)}
                      onMove={() => setMoving(w)}
                      onEdit={() => setWalletForm({ wallet: w })}
                      onRemove={() => setRemoving({ kind: 'wallet', id: w.id, name: w.name })}
                    />
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              {beneficiaries.isPending && <Loading />}
              {beneficiaries.isError && <Alert>{beneficiaries.error.message}</Alert>}
              {beneficiaries.data?.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center">
                  <p className="font-semibold text-slate-900">No beneficiary yet</p>
                  <p className="text-sm text-slate-500">Add a bank account your split rules can send money to.</p>
                </div>
              )}
              {beneficiaries.data && beneficiaries.data.length > 0 && (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {beneficiaries.data.map((b) => (
                    <li key={b.id} className={`flex flex-col rounded-2xl p-5 ${categoryStyle(b.category).soft}`}>
                      <div className="flex items-center gap-3">
                        <CategoryIcon category={b.category} />
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate font-semibold text-slate-900">{b.name}</h2>
                          <p className="text-xs text-slate-500">{humanize(b.category)}</p>
                        </div>
                      </div>
                      <dl className="mt-4 space-y-1 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-slate-500">Bank</dt>
                          <dd className="text-right font-medium text-slate-900">{b.bank_name}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-slate-500">Account</dt>
                          <dd className="font-mono text-slate-900">{b.account_number}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-slate-500">Account name</dt>
                          <dd className="text-right font-medium text-slate-900">{b.account_name ?? 'Not verified'}</dd>
                        </div>
                      </dl>
                      <div className="mt-auto flex items-center justify-between pt-4 text-sm">
                        <span className="text-slate-500">Added {formatDay(b.created_at.slice(0, 10))}</span>
                        <span className="flex gap-1">
                          <button type="button" onClick={() => setBeneficiaryForm({ id: b.id })} aria-label={`Edit ${b.name}`} title="Edit" className="rounded-lg p-2 text-slate-600 hover:bg-white">
                            <SmallIcon d={EDIT} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemoving({ kind: 'beneficiary', id: b.id, name: b.name })}
                            aria-label={`Remove ${b.name}`}
                            title="Remove"
                            className="rounded-lg p-2 text-red-600 hover:bg-white"
                          >
                            <SmallIcon d={TRASH} />
                          </button>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </section>

      {tab === 'wallets' ? (
        <ActivityTable
          title="All Wallet Activity"
          filters={WALLET_FILTERS}
          emptyText="Money your split rules move into wallets, and money you move out, will show here."
        />
      ) : (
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
      {viewing && (
        <WalletDialog
          wallet={viewing}
          onClose={() => setViewing(null)}
          onMove={() => {
            setMoving(viewing)
            setViewing(null)
          }}
        />
      )}
      {moving && <MoveMoneyDialog wallet={moving} onClose={() => setMoving(null)} />}
    </div>
  )
}

function WalletCard({
  wallet: w,
  onView,
  onMove,
  onEdit,
  onRemove,
}: {
  wallet: Wallet
  onView: () => void
  onMove: () => void
  onEdit: () => void
  onRemove: () => void
}) {
  const style = categoryStyle(w.category)
  const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : null
  return (
    <li className={`flex flex-col rounded-2xl p-5 ${style.soft}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <CategoryIcon category={w.category} />
          <div>
            <h2 className="font-semibold text-slate-900">{w.name}</h2>
            <p className="text-xs text-slate-500">{humanize(w.category)}</p>
          </div>
        </div>
        <p className="text-xl font-semibold text-slate-900">{formatNaira(w.balance_kobo)}</p>
      </div>

      {pct !== null && w.target_kobo ? (
        <div className="mt-5">
          <div className="flex justify-between text-xs text-slate-600">
            <span>Target: {formatNaira(w.target_kobo)}</span>
            <span className="font-medium">{pct}%</span>
          </div>
          <div
            className="mt-1.5 h-3 rounded-full bg-white"
            role="progressbar"
            aria-label={`${w.name}: progress to target`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div className={`h-3 rounded-full ${style.bg}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : (
        <p className="mt-5 text-xs text-slate-500">No target set.</p>
      )}
      {w.description && <p className="mt-3 text-sm text-slate-600">{w.description}</p>}

      <div className="mt-auto flex items-center justify-between pt-5 text-sm">
        <span className="text-slate-500">Created: {formatDay(w.created_at.slice(0, 10))}</span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={onMove}
            disabled={w.balance_kobo <= 0}
            aria-label={`Move money out of ${w.name}`}
            title="Move money out"
            className="rounded-lg p-2 text-slate-600 hover:bg-white disabled:opacity-40"
          >
            <SmallIcon d={MOVE_OUT} />
          </button>
          <button type="button" onClick={onEdit} aria-label={`Edit ${w.name}`} title="Edit" className="rounded-lg p-2 text-slate-600 hover:bg-white">
            <SmallIcon d={EDIT} />
          </button>
          <button type="button" onClick={onRemove} aria-label={`Remove ${w.name}`} title="Remove" className="rounded-lg p-2 text-red-600 hover:bg-white">
            <SmallIcon d={TRASH} />
          </button>
          <button type="button" onClick={onView} className="ml-1 font-medium text-slate-900 hover:underline">
            View wallet →
          </button>
        </span>
      </div>
    </li>
  )
}

function WalletDialog({ wallet: w, onClose, onMove }: { wallet: Wallet; onClose: () => void; onMove: () => void }) {
  return (
    <Modal title={w.name} onClose={onClose}>
      <div className="-mt-3 mb-4 flex flex-wrap items-center gap-3">
        <CategoryIcon category={w.category} size="size-9" />
        <div className="flex-1">
          <p className="text-2xl font-semibold text-slate-900">{formatNaira(w.balance_kobo)}</p>
          <p className="text-xs text-slate-500">
            {humanize(w.category)}
            {w.target_kobo ? ` · target ${formatNaira(w.target_kobo)}` : ''}
          </p>
        </div>
        <Button variant="secondary" className="h-10" disabled={w.balance_kobo <= 0} onClick={onMove}>
          Move money out
        </Button>
      </div>
      <ActivityTable
        title="Wallet activity"
        filters={WALLET_FILTERS}
        destinationId={w.id}
        pageSize={5}
        emptyText="No money has moved into this wallet yet."
      />
    </Modal>
  )
}

function MoveMoneyDialog({ wallet: w, onClose }: { wallet: Wallet; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [localError, setLocalError] = useState('')
  const [key] = useState(() => crypto.randomUUID()) // the tally stick for this window

  const move = useMutation({
    mutationFn: (kobo: number) =>
      api.post<{ id: string; amount_kobo: number; duplicate: boolean; wallet_balance_kobo: number }>(
        `/wallets/${w.id}/withdraw`,
        { amount_kobo: kobo, idempotency_key: key },
      ),
    onSuccess: () => {
      for (const k of ['wallets', 'salary-account', 'activity', 'insights']) queryClient.invalidateQueries({ queryKey: [k] })
    },
  })
  const error = move.error instanceof ApiError ? move.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const kobo = parseNaira(amount)
    if (kobo === null || kobo <= 0) {
      setLocalError('Enter an amount like 10,000.')
      return
    }
    if (kobo > w.balance_kobo) {
      setLocalError(`This wallet holds ${formatNaira(w.balance_kobo)}.`)
      return
    }
    setLocalError('')
    move.mutate(kobo)
  }

  if (move.data) {
    return (
      <Modal title="Money moved" onClose={onClose}>
        <Alert tone="success">
          {formatNaira(move.data.amount_kobo)} moved from {w.name} to your salary account. {w.name} now holds{' '}
          {formatNaira(move.data.wallet_balance_kobo)}.
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  return (
    <Modal title={`Move money out of ${w.name}`} onClose={onClose} busy={move.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        <p className="text-slate-600">
          The money goes back to your <strong>salary account</strong>, where you can spend it. {w.name} holds{' '}
          <strong>{formatNaira(w.balance_kobo)}</strong>.
        </p>
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <TextField
          label="Amount"
          inputMode="decimal"
          leading="₦"
          placeholder="10,000"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            setLocalError('')
          }}
          error={localError || error?.fields.amount_kobo}
          trailing={
            <button type="button" onClick={() => setAmount(koboToInput(w.balance_kobo))} className="text-sm font-medium text-brand-600 hover:underline">
              All
            </button>
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={move.isPending}>Cancel</Button>
          <Button type="submit" loading={move.isPending}>Move money</Button>
        </div>
      </form>
    </Modal>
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
