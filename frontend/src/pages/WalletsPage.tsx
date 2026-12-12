

import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { WalletForm } from '../components/WalletForm'
import { BeneficiaryForm } from '../components/BeneficiaryForm'
import { api, ApiError } from '../lib/api'
import { formatNaira, humanize } from '../lib/money'
import type { Beneficiary, Wallet } from '../lib/types'

type Removal = { kind: 'wallet' | 'beneficiary'; id: string; name: string }

function Loading() {
  return (
    <p className="flex items-center gap-2 text-slate-500" role="status">
      <Spinner className="text-brand-500" /> Loading…
    </p>
  )
}

export default function WalletsPage() {
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const [walletForm, setWalletForm] = useState<{ wallet?: Wallet } | null>(null)
  const [beneficiaryForm, setBeneficiaryForm] = useState<{ id?: string } | null>(null)
  const [removing, setRemoving] = useState<Removal | null>(null)

  return (
    <div className="space-y-10">
      <section aria-labelledby="wallets-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 id="wallets-heading" className="text-2xl font-semibold text-slate-900">My Wallets</h1>
            <p className="text-slate-600">Pockets inside PaySplit where your split rules keep money for you.</p>
          </div>
          <Button onClick={() => setWalletForm({})}>Create wallet</Button>
        </div>

        <div className="mt-6">
          {wallets.isPending && <Loading />}
          {wallets.isError && <Alert>{wallets.error.message}</Alert>}
          {wallets.data?.length === 0 && (
            <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">
              No wallets yet. Create one for savings, rent or emergencies.
            </p>
          )}
          {wallets.data && wallets.data.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {wallets.data.map((w) => {
                const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : 0
                return (
                  <li key={w.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6">
                    <h2 className="font-semibold text-slate-900">{w.name}</h2>
                    <span className="mt-1 w-fit rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700">
                      {humanize(w.category)}
                    </span>
                    <p className="mt-4 text-2xl font-semibold text-slate-900">{formatNaira(w.balance_kobo)}</p>
                    {w.target_kobo && (
                      <div className="mt-3">
                        <div className="flex justify-between text-xs text-slate-500">
                          <span>{pct}% of target</span>
                          <span>{formatNaira(w.target_kobo)}</span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`${w.name}: progress to target`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={pct}
                          className="mt-1 h-2 rounded-full bg-slate-100"
                        >
                          <div className="h-2 rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )}
                    {w.description && <p className="mt-3 text-sm text-slate-500">{w.description}</p>}
                    <div className="mt-auto flex gap-4 pt-5 text-sm font-medium">
                      <button type="button" onClick={() => setWalletForm({ wallet: w })} aria-label={`Edit ${w.name}`} className="text-brand-600 hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving({ kind: 'wallet', id: w.id, name: w.name })}
                        aria-label={`Remove ${w.name}`}
                        className="text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="beneficiaries-heading" className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="beneficiaries-heading" className="text-xl font-semibold text-slate-900">Beneficiaries</h2>
            <p className="text-slate-600">Bank accounts your split rules can send money to.</p>
          </div>
          <Button variant="secondary" onClick={() => setBeneficiaryForm({})}>Add beneficiary</Button>
        </div>

        <div className="mt-4">
          {beneficiaries.isPending && <Loading />}
          {beneficiaries.isError && <Alert>{beneficiaries.error.message}</Alert>}
          {beneficiaries.data?.length === 0 && <p className="py-6 text-slate-600">No beneficiaries yet.</p>}
          {beneficiaries.data && beneficiaries.data.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {beneficiaries.data.map((b) => (
                <li key={b.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">
                      {b.name.charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <p className="font-medium text-slate-900">
                        {b.name} <span className="ml-1 text-xs font-normal text-slate-500">{humanize(b.category)}</span>
                      </p>
                      <p className="text-sm text-slate-500">
                        {b.account_name ?? 'Name not verified'} · {b.bank_name} · {b.account_number}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-4 text-sm font-medium">
                    <button type="button" onClick={() => setBeneficiaryForm({ id: b.id })} aria-label={`Edit ${b.name}`} className="text-brand-600 hover:underline">
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving({ kind: 'beneficiary', id: b.id, name: b.name })}
                      aria-label={`Remove ${b.name}`}
                      className="text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {walletForm && <WalletForm wallet={walletForm.wallet} onClose={() => setWalletForm(null)} />}
      {beneficiaryForm && <BeneficiaryForm beneficiaryId={beneficiaryForm.id} onClose={() => setBeneficiaryForm(null)} />}
      {removing && <RemoveDialog item={removing} onClose={() => setRemoving(null)} />}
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