import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Spinner } from './ui'
import { api } from '../lib/api'
import { formatDateTime, formatNaira, humanize } from '../lib/money'
import { activityStatus } from '../lib/labels'
import type { ActivityDetail, ActivityItem } from '../lib/types'

// "Transaction Details" from Figma: one line of the activity list, explained in full.
// apiBase: '' for the signed-in user; '/admin/users/<id>/view' when an admin is looking (read-only).
export function ReceiptDialog({
  item,
  onClose,
  apiBase = '',
}: {
  item: Pick<ActivityItem, 'kind' | 'id'>
  onClose: () => void
  apiBase?: string
}) {
  const detail = useQuery({
    queryKey: ['activity-detail', apiBase, item.kind, item.id],
    queryFn: () => api.get<ActivityDetail>(`${apiBase}/activity/${item.kind}/${item.id}`),
  })

  return (
    <Modal title="Transaction Details" onClose={onClose}>
      {detail.isPending && (
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      )}
      {detail.isError && <Alert>{detail.error.message}</Alert>}
      {detail.data && <Receipt data={detail.data} showSplitLink={apiBase === ''} />}
    </Modal>
  )
}

function Receipt({ data, showSplitLink }: { data: ActivityDetail; showSplitLink: boolean }) {
  const { item: it, details: d } = data
  const st = activityStatus(it.status)
  const heading = {
    in: 'Total Received Amount',
    out: 'Total Disbursed Amount',
    return: 'Total Moved Out',
    internal: 'Total Allocated Amount',
  }[it.direction]
  const type = {
    salary: 'Salary account (money in)',
    wallet: 'Wallet',
    withdrawal: 'Wallet → salary account (money out)',
    transfer: 'Bank transfer',
  }[it.kind]

  const rows: [string, string | null | undefined][] = [
    [
      it.kind === 'salary' ? 'Received into' : it.kind === 'withdrawal' ? 'From wallet' : 'Recipient / Destination',
      it.kind === 'transfer' ? it.title.replace(/^Transfer to /, '') : it.destination,
    ],
    ['To', it.kind === 'withdrawal' ? 'Salary account' : null],
    ['Destination Type', type],
    ['Category', humanize(it.category)],
    ['Bank', d.bank_name],
    ['Account', d.account_number_masked],
    ['Account name', d.account_name],
    ['Narration', d.narration],
    ['Split rule', d.rule_name],
    ['Timestamp', formatDateTime(it.occurred_at)],
    ['Completed', d.completed_at ? formatDateTime(d.completed_at) : null],
    ['Settlement Reference', it.reference],
    ['Provider reference', d.provider_reference],
    ['Transfer fee (paid by PaySplit)', d.fee_kobo ? formatNaira(d.fee_kobo) : null],
    ['Failure reason', d.failure_reason],
  ]

  return (
    <div>
      <div className="print-area space-y-4">
        <div className="rounded-2xl bg-slate-50 p-6 text-center">
          <p className="text-sm text-slate-600">{heading}</p>
          <p className="mt-1 text-4xl font-semibold text-slate-900">{formatNaira(it.amount_kobo)}</p>
          <span className={`mt-3 inline-block rounded-full px-3 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
          {it.simulated && <p className="mt-2 text-xs text-slate-500">Sandbox payment: no real money moved.</p>}
        </div>
        <dl className="divide-y divide-slate-100 text-sm">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex justify-between gap-6 py-2.5">
                <dt className="text-slate-500">{k}</dt>
                <dd className="break-all text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
        </dl>
      </div>
      <div className="no-print mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
        {it.execution_id && showSplitLink ? (
          <Link to={`/app/transactions/${it.execution_id}`} className="font-medium text-brand-600 hover:underline">
            View the whole split →
          </Link>
        ) : (
          <span />
        )}
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 font-medium text-slate-700 hover:text-slate-900">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v5h14v-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Export (print or save as PDF)
        </button>
      </div>
    </div>
  )
}
