

import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { StatusBadge } from '../components/StatusBadge'
import { allocationLabel } from '../components/RunSplitDialog'
import { api, ApiError } from '../lib/api'
import { formatBps, formatDateTime, formatNaira } from '../lib/money'
import type { ExecutionDetail } from '../lib/types'

// Transfers in these states are finished (or waiting on a person), so there's no point re-checking.
const SETTLED = ['success', 'successful', 'failed', 'reversed', 'awaiting_authorization']

export default function SplitDetailPage() {
  const { id = '' } = useParams()
  const detail = useQuery({
    queryKey: ['splits', 'detail', id],
    queryFn: () => api.get<ExecutionDetail>(`/splits/${id}`),
    refetchInterval: (q) =>
      q.state.data?.allocations.some((a) => a.transfer_status && !SETTLED.includes(a.transfer_status)) ? 10_000 : false,
  })

  const back = (
    <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
      <Link to="/app/transactions" className="text-brand-600 hover:underline">Transactions</Link> / Split details
    </nav>
  )

  if (detail.isPending) {
    return (
      <div className="space-y-4">
        {back}
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      </div>
    )
  }
  if (detail.isError) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404
    return (
      <div className="space-y-4">
        {back}
        <Alert>{notFound ? "We couldn't find that split." : detail.error.message}</Alert>
      </div>
    )
  }

  const { execution: e, allocations } = detail.data
  const live = allocations.some((a) => a.transfer_status && !SETTLED.includes(a.transfer_status))
  const figures = [
    { label: 'Available', value: e.available_kobo },
    { label: 'Split', value: e.allocated_kobo },
    { label: 'Stays on salary', value: e.remaining_kobo },
    { label: 'To wallets', value: e.to_wallets_kobo },
    { label: 'To beneficiaries', value: e.to_beneficiaries_kobo },
  ]

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Split on {formatDateTime(e.created_at)}</h1>
          <p className="text-slate-600">
            {e.trigger === 'manual' ? 'Started by you with Run now.' : 'Started automatically when your salary arrived.'}
          </p>
        </div>
        <StatusBadge status={e.status} />
      </div>

      {e.note && <Alert tone="info">{e.note}</Alert>}
      {live && (
        <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
          <Spinner className="text-brand-500" /> A bank transfer is on its way. This page updates by itself.
        </p>
      )}

      <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {figures.map((f) => (
          <div key={f.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <dt className="text-xs text-slate-500">{f.label}</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{formatNaira(f.value)}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">What each rule received</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Allocations for this split, in priority order</caption>
            <thead className="text-slate-500">
              <tr className="border-b border-slate-100">
                <th scope="col" className="py-2 pr-4 font-medium">#</th>
                <th scope="col" className="py-2 pr-4 font-medium">Rule</th>
                <th scope="col" className="py-2 pr-4 font-medium">Destination</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Rule value</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Left before</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">Received</th>
                <th scope="col" className="py-2 pr-4 font-medium">Result</th>
                <th scope="col" className="py-2 font-medium">Reference</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map((a) => (
                <tr key={a.id} className="border-b border-slate-50 align-top">
                  <td className="py-3 pr-4 text-slate-500">{a.priority}</td>
                  <td className="py-3 pr-4 font-medium text-slate-900">{a.rule_name}</td>
                  <td className="py-3 pr-4">
                    {a.destination_name}
                    <span className="block text-xs text-slate-500">{a.destination_type === 'wallet' ? 'Wallet' : 'Bank transfer'}</span>
                  </td>
                  <td className="py-3 pr-4 text-right">{a.method === 'fixed' ? formatNaira(a.rule_value) : formatBps(a.rule_value)}</td>
                  <td className="py-3 pr-4 text-right text-slate-500">{formatNaira(a.available_before_kobo)}</td>
                  <td className="py-3 pr-4 text-right font-medium">
                    {a.status === 'skipped' ? '—' : formatNaira(a.allocated_kobo)}
                    {a.status === 'skipped' && (
                      <span className="block text-xs font-normal text-slate-500">needed {formatNaira(a.requested_kobo)}</span>
                    )}
                  </td>
                  <td className="py-3 pr-4">{allocationLabel(a)}</td>
                  <td className="py-3 font-mono text-xs text-slate-500">{a.transfer_reference ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}