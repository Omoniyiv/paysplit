import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { CashFlowChart } from '../components/charts/CashFlowChart'
import { PartitionRing } from '../components/charts/PartitionRing'
import { api } from '../lib/api'
import { formatNaira } from '../lib/money'
import type { Analytics, AnalyticsPeriod, Insights, SalaryAccountInfo } from '../lib/types'

// Figma "Analytics": four headline cards for a chosen period, the cash-flow chart and the partition ring.

const PERIODS: { value: AnalyticsPeriod; label: string }[] = [
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_3_months', label: 'Last 3 months' },
  { value: 'this_year', label: 'This year' },
]
const CHART_MONTHS = [6, 9, 12]

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null)

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function KpiCard({
  title,
  to,
  value,
  note,
  badge,
  badgeTone = 'good',
}: {
  title: string
  to: string
  value: string
  note: ReactNode
  badge?: string
  badgeTone?: 'good' | 'warn' | 'muted'
}) {
  const tone = { good: 'text-green-600', warn: 'text-amber-700', muted: 'text-slate-500' }[badgeTone]
  return (
    <section className="flex min-h-40 flex-col rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base text-slate-800">{title}</h2>
        <Link to={to} aria-label={`${title}: details`} className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900">
          <Chevron />
        </Link>
      </div>
      <p className="mt-auto pt-6 text-4xl font-semibold text-slate-900">{value}</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span className="text-slate-500">{note}</span>
        {badge && <span className={`font-medium ${tone}`}>{badge}</span>}
      </div>
    </section>
  )
}

export default function AnalyticsPage() {
  const [period, setPeriod] = useState<AnalyticsPeriod>('this_month')
  const [months, setMonths] = useState(9)

  const analytics = useQuery({
    queryKey: ['analytics', period],
    queryFn: () => api.get<Analytics>(`/analytics?period=${period}`),
    placeholderData: keepPreviousData,
  })
  const insights = useQuery({
    queryKey: ['insights', months],
    queryFn: () => api.get<Insights>(`/insights?months=${months}`),
    placeholderData: keepPreviousData,
  })
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })

  const a = analytics.data
  const series = insights.data?.months ?? []
  const thisMonth = series[series.length - 1]
  const lastMonth = series[series.length - 2]
  const splitThis = thisMonth ? thisMonth.to_wallets_kobo + thisMonth.to_beneficiaries_kobo : 0
  const splitLast = lastMonth ? lastMonth.to_wallets_kobo + lastMonth.to_beneficiaries_kobo : 0
  const change = splitLast > 0 ? Math.round(((splitThis - splitLast) / splitLast) * 100) : null
  const balance = salary.data?.account?.balance_kobo ?? 0

  const distributed = a ? a.to_wallets_kobo + a.to_beneficiaries_kobo : 0
  const finished = a ? a.settled + a.failed : 0 // only rule turns with a final result count
  const successRate = a ? pct(a.settled, finished) : null
  const attainment = a ? pct(a.monthly_rules_met, a.monthly_rules) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Analytics</h1>
          <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
            <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Analytics
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-slate-600">
            <span className="sr-only">Period for the four cards</span>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as AnalyticsPeriod)}
              className="h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              {PERIODS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </label>
          <a
            href="/api/activity/export"
            download
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Export
          </a>
        </div>
      </div>

      {analytics.isError && <Alert>{analytics.error.message}</Alert>}
      {analytics.isPending ? (
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      ) : (
        a && (
          <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-4 ${analytics.isFetching ? 'opacity-60' : ''}`}>
            <KpiCard
              title="Total Confirmed Inflow"
              to="/app/transactions"
              value={formatNaira(a.inflow_kobo)}
              note={`From ${a.inflow_payments} incoming payment${a.inflow_payments === 1 ? '' : 's'}`}
              badge={a.inflow_payments > 0 ? `${pct(a.inflow_payments_split, a.inflow_payments)}% Split` : undefined}
              badgeTone={a.inflow_payments_split === a.inflow_payments ? 'good' : 'warn'}
            />
            <KpiCard
              title="Total Funds Distributed"
              to="/app/transactions"
              value={formatNaira(distributed)}
              note={a.held_kobo > 0 ? `${formatNaira(a.held_kobo)} still on the way` : 'Automated across all rules'}
              badge={a.inflow_kobo > 0 ? `${pct(distributed, a.inflow_kobo)}% ratio` : undefined}
            />
            <KpiCard
              title="Rule Execution Success"
              to="/app/transactions?tab=splits"
              value={successRate === null ? '—' : `${successRate}%`}
              note={`${a.held} held · ${a.condition_skips} condition skip${a.condition_skips === 1 ? '' : 's'}`}
              badge={`${a.settled} Settled`}
              badgeTone={a.failed > 0 ? 'warn' : 'good'}
            />
            <KpiCard
              title="Monthly Target Attainment"
              to="/app/rules"
              value={attainment === null ? '—' : `${attainment}%`}
              note={
                a.monthly_rules === 0
                  ? 'No monthly-target rules yet'
                  : `${a.monthly_rules} monthly rule${a.monthly_rules === 1 ? '' : 's'} configured`
              }
              badge={a.monthly_rules > 0 ? `${a.monthly_rules_met} of ${a.monthly_rules} Met` : undefined}
              badgeTone={a.monthly_rules_met === a.monthly_rules ? 'good' : 'muted'}
            />
          </div>
        )
      )}
      {a && a.failed > 0 && (
        <p className="text-sm text-amber-800">
          {a.failed} rule turn{a.failed === 1 ? '' : 's'} failed or didn't have enough money in this period.{' '}
          <Link to="/app/transactions?tab=splits" className="font-medium underline">See split runs</Link>
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base text-slate-800">Salary Allocation &amp; Split Cash Flow</h2>
              <p className="mt-1 text-4xl font-semibold text-slate-900">
                {formatNaira(splitThis)}
                {change !== null && (
                  <span className={`ml-2 align-middle text-xs font-medium ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {change >= 0 ? '+' : ''}
                    {change}% <span className="text-slate-500">from last month</span>
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand-500" aria-hidden="true" /> Savings Vaults</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink-900" aria-hidden="true" /> Transfers &amp; Bills</span>
              <label>
                <span className="sr-only">Months shown in the chart</span>
                <select
                  value={months}
                  onChange={(e) => setMonths(Number(e.target.value))}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs"
                >
                  {CHART_MONTHS.map((m) => (
                    <option key={m} value={m}>Last {m} months</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="mt-4">
            {insights.isPending && <p className="py-16 text-center text-slate-500">Loading chart…</p>}
            {insights.isError && <Alert>{insights.error.message}</Alert>}
            {insights.data && <CashFlowChart months={series} />}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base text-slate-800">Salary Partition</h2>
            <Link to="/app/rules" className="text-sm font-medium text-brand-600 hover:underline">Edit rule ›</Link>
          </div>
          <p className="mt-1 text-xs text-slate-500">This month, plus what's still on your salary account.</p>
          <div className="mt-4">
            <PartitionRing
              walletsKobo={thisMonth?.to_wallets_kobo ?? 0}
              beneficiariesKobo={thisMonth?.to_beneficiaries_kobo ?? 0}
              remainingKobo={balance}
            />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <Link to="/app/wallets" className="border-l-4 border-brand-500 pl-3 hover:bg-slate-50">
              <p className="font-semibold text-slate-900">{formatNaira(thisMonth?.to_wallets_kobo ?? 0)}</p>
              <p className="text-xs text-slate-500">Savings Vaults</p>
            </Link>
            <Link to="/app/transactions" className="border-l-4 border-ink-900 pl-3 hover:bg-slate-50">
              <p className="font-semibold text-slate-900">{formatNaira(thisMonth?.to_beneficiaries_kobo ?? 0)}</p>
              <p className="text-xs text-slate-500">Transfers &amp; Bills</p>
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
