

import { humanize } from '../lib/money'

const LOOK: Record<string, string> = {
  successful: 'bg-green-50 text-green-700',
  partially_completed: 'bg-amber-50 text-amber-800',
  pending: 'bg-brand-50 text-brand-700',
  failed: 'bg-red-50 text-red-700',
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${LOOK[status] ?? 'bg-slate-100 text-slate-700'}`}>
      {humanize(status)}
    </span>
  )
}