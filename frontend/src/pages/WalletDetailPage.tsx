import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { WalletForm } from '../components/WalletForm'
import { MoveMoneyDialog } from '../components/MoveMoneyDialog'
import { ActivityTable, type FilterOption } from '../components/ActivityTable'
import { LinkedRuleCard } from '../components/LinkedRuleCard'
import { SmallIcon } from '../components/DestinationIcons'
import { ICON } from '../lib/icons'
import { api, ApiError } from '../lib/api'
import { walletStyle } from '../lib/categories'
import { formatNaira } from '../lib/money'
import type { WalletSummary } from '../lib/types'

// Figma: All | Allocated | Moved on the wallet's own history.
const FILTERS: FilterOption[] = [
  { value: 'wallets', label: 'All' },
  { value: 'wallet', label: 'Allocated' },
  { value: 'withdrawal', label: 'Moved' },
]

function Stat({ title, children, note }: { title: string; children: ReactNode; note: string }) {
  return (
    <section className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <h2 className="text-sm font-medium text-slate-700">{title}</h2>
      <p className="mt-6 text-3xl font-semibold text-slate-900">{children}</p>
      <p className="mt-1 text-sm text-slate-500">{note}</p>
    </section>
  )
}

// Figma "Destinations / Dec Trip Fund": one wallet in detail.
export default function WalletDetailPage() {
  const { id = '' } = useParams()
  const summary = useQuery({ queryKey: ['wallet-summary', id], queryFn: () => api.get<WalletSummary>(`/wallets/${id}/summary`) })
  const [editing, setEditing] = useState(false)
  const [moving, setMoving] = useState(false)

  if (summary.isPending) {
    return (
      <p className="flex items-center gap-2 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  }
  if (summary.isError) {
    const notFound = summary.error instanceof ApiError && summary.error.status === 404
    return (
      <div className="space-y-4">
        <Link to="/app/wallets" className="text-brand-600 hover:underline">← Destinations</Link>
        <Alert>{notFound ? "We couldn't find that wallet." : summary.error.message}</Alert>
      </div>
    )
  }

  const { wallet: w, total_allocated_kobo, total_moved_out_kobo, rule } = summary.data
  const style = walletStyle(w)
  const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="sr-only">{w.name}</h1>
        <p className="text-2xl font-semibold text-slate-900" aria-hidden="true">Destinations</p>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> /{' '}
          <Link to="/app/wallets" className="text-brand-600 hover:underline">Destinations</Link> / {w.name}
        </nav>
      </div>

      <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/app/wallets" aria-label="Back to Destinations" className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100">
              <SmallIcon d={ICON.back} className="size-5" />
            </Link>
            <span className={`size-3 rounded-full ${style.bg}`} aria-hidden="true" />
            <p className="text-xl font-semibold text-slate-900">{w.name}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="h-10" onClick={() => setEditing(true)}>
              <SmallIcon d={ICON.edit} /> Edit Wallet
            </Button>
            <Button className="h-10" disabled={w.balance_kobo <= 0} onClick={() => setMoving(true)}>
              <SmallIcon d={ICON.moveOut} /> Move
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat title="Available Balance" note="Available in wallet">{formatNaira(w.balance_kobo)}</Stat>
          <Stat title="Total Allocated" note="Cumulative salary split">{formatNaira(total_allocated_kobo)}</Stat>
          <Stat title="Total Moved back" note="Transferred to main salary">{formatNaira(total_moved_out_kobo)}</Stat>
          <section className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
            <h2 className="text-sm font-medium text-slate-700">Goal Progress Target</h2>
            {pct !== null && w.target_kobo ? (
              <div className="mt-8">
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Target: {formatNaira(w.target_kobo)}</span>
                  <span className="font-medium">{pct}%</span>
                </div>
                <div className="mt-1.5 h-4 rounded-full bg-slate-100" role="progressbar" aria-label="Progress to target" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className={`h-4 rounded-full ${style.bg}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            ) : (
              <p className="mt-8 text-sm text-slate-500">
                No targeted amount.{' '}
                <button type="button" onClick={() => setEditing(true)} className="font-medium text-brand-600 hover:underline">Set one</button>
              </p>
            )}
          </section>
        </div>

        <div>
          <h2 className="mb-3 font-medium text-slate-900">Linked Rule</h2>
          <LinkedRuleCard rule={rule} destination={`wallet:${w.id}`} />
        </div>

        <ActivityTable
          title="Wallet Transaction History"
          filters={FILTERS}
          destinationId={w.id}
          emptyText="No money has moved into or out of this wallet yet."
        />
      </section>

      {editing && <WalletForm wallet={w} onClose={() => setEditing(false)} />}
      {moving && <MoveMoneyDialog wallet={w} onClose={() => setMoving(false)} />}
    </div>
  )
}
