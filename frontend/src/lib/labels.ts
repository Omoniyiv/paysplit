import { humanize } from './money'
import type { AllocationView } from './types'

const SKIP: Record<string, string> = {
  insufficient_funds: 'Not enough left',
  amount_too_small: 'Amount too small',
  condition_not_met: 'Condition not met',
  monthly_target_reached: 'Monthly target reached',
}

// Reasons that mean "this rule didn't apply", not "something went wrong".
export function notApplicable(reason: string | null | undefined) {
  return reason === 'condition_not_met' || reason === 'monthly_target_reached'
}

export function skipLabel(reason: string | null | undefined) {
  return SKIP[reason ?? ''] ?? 'Skipped'
}

// The same words everywhere a split line is shown: Run Now result, split detail page.
export function allocationLabel(a: AllocationView) {
  if (a.status === 'skipped') return skipLabel(a.skip_reason)
  if (a.destination_type === 'wallet') return a.status === 'successful' ? 'Moved to wallet' : humanize(a.status)
  switch (a.transfer_status) {
    case 'success':
    case 'successful':
      return 'Sent'
    case 'awaiting_authorization':
      return 'Awaiting approval'
    case 'failed':
    case 'reversed':
      return 'Failed, refunded to salary'
    default:
      return 'Sending to bank'
  }
}

// Status words and colours for the activity list and receipts.
export const ACTIVITY_STATUS: Record<string, { label: string; cls: string }> = {
  success: { label: 'Success', cls: 'bg-green-50 text-green-700' },
  pending: { label: 'Pending', cls: 'bg-brand-50 text-brand-700' },
  processing: { label: 'Processing', cls: 'bg-brand-50 text-brand-700' },
  awaiting_authorization: { label: 'Awaiting approval', cls: 'bg-amber-50 text-amber-800' },
  failed: { label: 'Failed', cls: 'bg-red-50 text-red-700' },
  reversed: { label: 'Refunded', cls: 'bg-red-50 text-red-700' },
}

export function activityStatus(status: string) {
  return ACTIVITY_STATUS[status] ?? { label: humanize(status), cls: 'bg-slate-100 text-slate-700' }
}

// The overall result of a split run (admin Pay salary result and Salary Payments page).
const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  successful: { label: 'Completed', cls: 'bg-green-50 text-green-700' },
  partially_completed: { label: 'Partly completed', cls: 'bg-amber-50 text-amber-800' },
  pending: { label: 'In progress', cls: 'bg-brand-50 text-brand-700' },
  failed: { label: 'Failed', cls: 'bg-red-50 text-red-700' },
  skipped: { label: 'Nothing split', cls: 'bg-slate-100 text-slate-700' },
}

export function runStatus(status: string | null) {
  if (status === null) return { label: 'Not run yet', cls: 'bg-slate-100 text-slate-600' }
  return RUN_STATUS[status] ?? { label: humanize(status), cls: 'bg-slate-100 text-slate-700' }
}
