import { useQuery } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Spinner } from './ui'
import { api } from '../lib/api'
import { formatNaira } from '../lib/money'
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
      {detail.data && <Receipt data={detail.data} />}
    </Modal>
  )
}

function Receipt({ data }: { data: ActivityDetail }) {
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

  // Figma "Transaction Details": exactly these four rows. A failed transfer also says why it failed,
  // because the user needs that to fix the recipient's details.
  const when = new Date(it.occurred_at)
  const rows: [string, string | null | undefined][] = [
    ['Recipient / Destination', it.kind === 'transfer' ? it.title.replace(/^Transfer to /, '') : it.destination],
    ['Destination Type', type],
    [
      'Timestamp',
      `${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at ${when.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`,
    ],
    ['Settlement Reference', `Ref: ${it.reference}`],
    ['Failure reason', it.status === 'failed' ? d.failure_reason : null],
  ]

  return (
    <div>
      <div className="print-area -mx-6 bg-slate-50 px-6 py-6 sm:-mx-8 sm:px-8">
        <div className="bg-white">
          <div className="border-b border-slate-100 p-6 text-center">
            <p className="text-sm text-slate-700">{heading}</p>
            <p className="mt-1 text-4xl font-semibold text-slate-900">{formatNaira(it.amount_kobo)}</p>
            <span className={`mt-3 inline-block rounded-full px-3 py-1 text-xs font-medium ${st.cls}`}>{st.label}</span>
          </div>
          <dl className="space-y-4 p-6 text-sm">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-6">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="break-all text-right font-medium text-slate-900">{v}</dd>
                </div>
              ))}
          </dl>
        </div>
      </div>
      <div className="no-print -mx-6 flex justify-end border-t border-slate-100 px-6 pt-5 sm:-mx-8 sm:px-8">
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 font-medium text-slate-900 hover:text-slate-700">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v5h14v-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Export
        </button>
      </div>
    </div>
  )
}
