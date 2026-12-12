import { humanize } from '../lib/money'

export function KycBadge({ status }: { status: string }) {
  return status === 'approved' ? (
    <span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">Verified</span>
  ) : (
    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">{humanize(status)}</span>
  )
}
