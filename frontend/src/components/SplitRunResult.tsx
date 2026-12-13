import { formatBps, formatNaira } from '../lib/money'
import { allocationLabel, runStatus } from '../lib/labels'
import type { ExecutionDetail } from '../lib/types'

// One split run, as PRD FR-32 asks the admin to see it: the salary, each rule's requested and allocated amount,
// its destination and status (with the reason when skipped), what's left on the salary account, and the overall status.
export function SplitRunResult({ detail }: { detail: ExecutionDetail }) {
  const e = detail.execution
  const status = runStatus(e.status)
  return (
    <section aria-label="Split result" className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Salary split</dt>
          <dd className="mt-1 font-semibold text-slate-900">{formatNaira(e.available_kobo)}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Allocated</dt>
          <dd className="mt-1 font-semibold text-slate-900">{formatNaira(e.allocated_kobo)}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Left on salary account</dt>
          <dd className="mt-1 font-semibold text-green-700">{formatNaira(e.remaining_kobo)}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Overall status</dt>
          <dd className="mt-1">
            <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${status.cls}`}>{status.label}</span>
          </dd>
        </div>
      </dl>
      {e.note && <p className="text-sm text-slate-600">{e.note}</p>}

      {detail.allocations.length === 0 ? (
        <p className="text-sm text-slate-600">No active rules ran, so the whole salary stays on the salary account.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Each rule in this split run</caption>
            <thead className="text-slate-500">
              <tr className="border-b border-slate-100">
                <th scope="col" className="px-3 py-2 font-medium">#</th>
                <th scope="col" className="px-3 py-2 font-medium">Rule → destination</th>
                <th scope="col" className="px-3 py-2 font-medium">Method</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Requested</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Allocated</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {detail.allocations.map((a) => (
                <tr key={a.id} className="border-b border-slate-50 last:border-0">
                  <td className="px-3 py-2 text-slate-500">{a.priority}</td>
                  <td className="px-3 py-2">
                    <span className="text-slate-900">{a.rule_name}</span>
                    <span className="block text-[11px] text-slate-500">
                      {a.destination_name} ({a.destination_type === 'wallet' ? 'wallet' : 'bank transfer'})
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {a.method === 'percentage' ? formatBps(a.rule_value) : formatNaira(a.rule_value)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">{formatNaira(a.requested_kobo)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-900">
                    {formatNaira(a.allocated_kobo)}
                  </td>
                  <td className={`px-3 py-2 ${a.status === 'skipped' ? 'text-amber-800' : 'text-slate-700'}`}>
                    {allocationLabel(a)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
