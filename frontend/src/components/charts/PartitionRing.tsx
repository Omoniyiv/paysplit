import { formatNaira } from '../../lib/money'

// A ring cut into three arcs: wallets, beneficiaries and what is still on the salary account.
const R = 70
const C = 2 * Math.PI * R

export function PartitionRing({
  walletsKobo,
  beneficiariesKobo,
  remainingKobo,
}: {
  walletsKobo: number
  beneficiariesKobo: number
  remainingKobo: number
}) {
  const total = walletsKobo + beneficiariesKobo + remainingKobo
  const parts = [
    { key: 'wallets', value: walletsKobo, cls: 'stroke-brand-500' },
    { key: 'beneficiaries', value: beneficiariesKobo, cls: 'stroke-ink-900' },
    { key: 'remaining', value: remainingKobo, cls: 'stroke-slate-200' },
  ]
  const gap = total > 0 ? 6 : 0
  let offset = 0
  const pctLeft = total > 0 ? Math.round((remainingKobo / total) * 100) : null

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[220px]">
      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="90" cy="90" r={R} fill="none" strokeWidth="14" className="stroke-slate-100" />
        {total > 0 &&
          parts.map((p) => {
            const len = Math.max(0, (p.value / total) * C - gap)
            const el =
              len > 0 ? (
                <circle
                  key={p.key}
                  cx="90"
                  cy="90"
                  r={R}
                  fill="none"
                  strokeWidth="14"
                  strokeLinecap="round"
                  className={p.cls}
                  strokeDasharray={`${len} ${C - len}`}
                  strokeDashoffset={-offset}
                />
              ) : null
            offset += (p.value / total) * C
            return el
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xs text-slate-500">Salary remaining</span>
        <span className="text-xl font-semibold text-slate-900">{formatNaira(remainingKobo)}</span>
        <span className="text-xs font-medium text-green-600">{pctLeft === null ? '—' : `${pctLeft}% left`}</span>
      </div>
    </div>
  )
}
