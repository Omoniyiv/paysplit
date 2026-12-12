


import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, Spinner } from './ui'
import { api, ApiError } from '../lib/api'
import { formatNaira, humanize } from '../lib/money'
import type { AllocationView, ExecutionDetail, SplitPreview } from '../lib/types'

const SKIP: Record<string, string> = {
  insufficient_funds: 'Not enough left',
  amount_too_small: 'Amount too small',
}

export function allocationLabel(a: AllocationView) {
  if (a.status === 'skipped') return SKIP[a.skip_reason ?? ''] ?? 'Skipped'
  if (a.destination_type === 'wallet') return a.status === 'successful' ? 'Moved to wallet' : humanize(a.status)
  switch (a.transfer_status) {
    case 'success':
    case 'successful': return 'Sent'
    case 'awaiting_authorization': return 'Awaiting approval'
    case 'failed':
    case 'reversed': return 'Failed, refunded to salary'
    default: return 'Sending to bank'
  }
}

export function RunSplitDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const preview = useQuery({
    queryKey: ['split-preview'],
    queryFn: () => api.get<SplitPreview>('/splits/preview'),
    staleTime: 0,
    gcTime: 0, // never reuse an old plan
  })
  // The "tally stick": the same key for every retry of THIS plan.
  const [key, setKey] = useState(() => crypto.randomUUID())

  const run = useMutation({
    mutationFn: (expected: number) =>
      api.post<ExecutionDetail>('/splits/run', { idempotency_key: key, expected_available_kobo: expected }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['salary-account'] })
      queryClient.invalidateQueries({ queryKey: ['wallets'] })
      queryClient.invalidateQueries({ queryKey: ['splits'] })
      queryClient.invalidateQueries({ queryKey: ['activity'] })
      queryClient.invalidateQueries({ queryKey: ['insights'] })
    },
  })
  const outdated = run.error instanceof ApiError && run.error.code === 'preview_outdated'

  function reviewAgain() {
    run.reset()
    setKey(crypto.randomUUID()) // a new plan gets a new tally stick
    preview.refetch()
  }

  // ----- After the split -----
  if (run.data) {
    const { execution, allocations } = run.data
    return (
      <Modal title="Split complete" onClose={onClose}>
        <Alert tone="success">
          {formatNaira(execution.allocated_kobo)} was split. {formatNaira(execution.remaining_kobo)} stays on your salary account.
        </Alert>
        <ol className="mt-4 divide-y divide-slate-100">
          {allocations.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="font-medium text-slate-900">{a.rule_name}</p>
                <p className="text-sm text-slate-500">{a.destination_name}</p>
              </div>
              <div className="text-right">
                <p className="font-medium">{formatNaira(a.allocated_kobo)}</p>
                <p className="text-xs text-slate-500">{allocationLabel(a)}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-slate-500">
          Bank transfers finish in the background. You'll get an email receipt for each one.
        </p>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  // ----- Before the split: the preview -----
  return (
    <Modal title="Review your split" onClose={onClose} busy={run.isPending}>
      {preview.isPending && (
        <p className="flex items-center gap-2 text-slate-600" role="status">
          <Spinner className="text-brand-500" /> Working out your split…
        </p>
      )}
      {preview.isError && <Alert>{preview.error.message}</Alert>}

      {preview.data && (
        <div className="space-y-5">
          <dl className="grid grid-cols-3 gap-3 rounded-2xl bg-slate-50 p-4 text-center">
            <div>
              <dt className="text-xs text-slate-500">Available</dt>
              <dd className="font-semibold">{formatNaira(preview.data.available_kobo)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Will be split</dt>
              <dd className="font-semibold text-brand-600">{formatNaira(preview.data.allocated_kobo)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Stays on salary</dt>
              <dd className="font-semibold">{formatNaira(preview.data.remaining_kobo)}</dd>
            </div>
          </dl>

          {preview.data.lines.length > 0 && (
            <ol className="divide-y divide-slate-100" aria-label="Split plan, in priority order">
              {preview.data.lines.map((l) => (
                <li key={`${l.priority}-${l.rule_name}`} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{l.priority}. {l.rule_name}</p>
                    <p className="text-sm text-slate-500">
                      {l.destination_type === 'wallet' ? 'Wallet' : 'Bank transfer'} · {l.destination_name}
                    </p>
                  </div>
                  <div className="text-right">
                    {l.skip_reason ? (
                      <>
                        <p className="text-sm font-medium text-amber-700">Skipped</p>
                        <p className="text-xs text-slate-500">
                          {SKIP[l.skip_reason] ?? 'Skipped'} (needs {formatNaira(l.requested_kobo)})
                        </p>
                      </>
                    ) : (
                      <p className="font-medium">{formatNaira(l.allocated_kobo)}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {!preview.data.can_run && <Alert tone="info">{preview.data.reason}</Alert>}

          {outdated ? (
            <div className="space-y-3">
              <Alert>{run.error?.message}</Alert>
              <Button className="w-full" onClick={reviewAgain} loading={preview.isFetching}>Review again</Button>
            </div>
          ) : (
            <>
              {run.isError && <Alert>{run.error.message}</Alert>}
              <p className="text-xs text-slate-500">
                Rules run from priority 1 down. A fixed amount that doesn't fit is skipped, never part-paid. PaySplit
                covers the bank transfer fee.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" onClick={onClose} disabled={run.isPending}>Cancel</Button>
                <Button
                  onClick={() => run.mutate(preview.data.available_kobo)}
                  loading={run.isPending}
                  disabled={!preview.data.can_run}
                >
                  Confirm split
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}