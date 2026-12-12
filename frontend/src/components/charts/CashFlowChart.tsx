import { formatMonth, formatNaira, formatNairaCompact } from '../../lib/money'
import type { MonthTotals } from '../../lib/types'

// A "diverging" bar chart: money kept in wallets grows UP from the zero line,
// money sent to beneficiaries grows DOWN. One pair of bars per month.
const W = 720
const H = 300
const PAD = { top: 16, right: 12, bottom: 32, left: 56 }

function niceMax(v: number) {
  if (v <= 0) return 100_00 // ₦100 so an empty chart still has a scale
  const exp = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / exp
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return step * exp
}

export function CashFlowChart({ months }: { months: MonthTotals[] }) {
  const max = niceMax(Math.max(0, ...months.flatMap((m) => [m.to_wallets_kobo, m.to_beneficiaries_kobo])))
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const zeroY = PAD.top + plotH / 2
  const y = (v: number) => zeroY - (v / max) * (plotH / 2)
  const slot = plotW / Math.max(months.length, 1)
  const barW = Math.min(18, slot / 3)
  const ticks = [max, max * (2 / 3), max / 3, 0, -max / 3, -max * (2 / 3), -max]

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby="cashflow-title cashflow-desc">
        <title id="cashflow-title">Salary allocation and split cash flow by month</title>
        <desc id="cashflow-desc">
          Bars above the line show money split into wallets; bars below show money sent to beneficiaries.
        </desc>

        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(t)}
              y2={y(t)}
              className={t === 0 ? 'stroke-slate-400' : 'stroke-slate-100'}
              strokeDasharray={t === 0 ? '6 4' : undefined}
            />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-400 text-[11px]">
              {formatNairaCompact(t)}
            </text>
          </g>
        ))}

        {months.map((m, i) => {
          const cx = PAD.left + slot * i + slot / 2
          const up = (m.to_wallets_kobo / max) * (plotH / 2)
          const down = (m.to_beneficiaries_kobo / max) * (plotH / 2)
          return (
            <g key={m.month}>
              <title>
                {`${formatMonth(m.month)}: ${formatNaira(m.to_wallets_kobo)} to wallets, ${formatNaira(m.to_beneficiaries_kobo)} to beneficiaries`}
              </title>
              <line x1={cx} x2={cx} y1={PAD.top} y2={H - PAD.bottom} className="stroke-slate-100" strokeDasharray="4 4" />
              {up > 0 && <rect x={cx - barW / 2} y={zeroY - up} width={barW} height={up} rx={3} className="fill-brand-500" />}
              {down > 0 && <rect x={cx - barW / 2} y={zeroY} width={barW} height={down} rx={3} className="fill-ink-900" />}
              <text x={cx} y={H - 10} textAnchor="middle" className="fill-slate-500 text-[11px]">
                {formatMonth(m.month)}
              </text>
            </g>
          )
        })}
      </svg>

      {/* The same numbers as a table, for screen readers. */}
      <table className="sr-only">
        <caption>Monthly split totals</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">To wallets</th>
            <th scope="col">To beneficiaries</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row">{formatMonth(m.month)}</th>
              <td>{formatNaira(m.to_wallets_kobo)}</td>
              <td>{formatNaira(m.to_beneficiaries_kobo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
