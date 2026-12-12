import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { RuleForm } from '../components/RuleForm'
import { api } from '../lib/api'
import { formatBps, formatDateTime, formatNaira, koboToInput, parseNaira } from '../lib/money'
import { notApplicable, skipLabel } from '../lib/labels'
import { conditionLabel, modeLabel, planSplit } from '../lib/plan'
import type { Beneficiary, Insights, Rule, Settings, Wallet } from '../lib/types'

// One colour per rule in the allocation bar (cycled if there are more rules than colours).
const SEGMENT = ['bg-brand-500', 'bg-cyan-400', 'bg-ink-900', 'bg-sky-900', 'bg-blue-800', 'bg-blue-400', 'bg-violet-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500']

const STATUS_LOOK: Record<Rule['status'], string> = {
  active: 'bg-green-50 text-green-700',
  draft: 'bg-slate-100 text-slate-700',
  paused: 'bg-amber-50 text-amber-800',
}

const FILTERS = ['all', 'active', 'paused', 'draft'] as const
type Filter = (typeof FILTERS)[number]

function ruleValue(r: Rule) {
  return r.method === 'fixed' ? formatNaira(r.amount_kobo ?? 0) : formatBps(r.percentage_bps ?? 0)
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function RulesPage() {
  const queryClient = useQueryClient()
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/me/settings') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const insights = useQuery({ queryKey: ['insights'], queryFn: () => api.get<Insights>('/insights?months=9') })

  const [params, setParams] = useSearchParams()
  // "Create Rule" on a new wallet/beneficiary arrives as ?new=wallet:<id>: open the form for it straight away.
  const [form, setForm] = useState<{ rule?: Rule; initialDestination?: string } | null>(() =>
    params.get('new') ? { initialDestination: params.get('new') ?? undefined } : null,
  )
  const [deleting, setDeleting] = useState<Rule | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [baselineInput, setBaselineInput] = useState<string | null>(null)

  const changeStatus = useMutation({
    mutationFn: ({ rule, action }: { rule: Rule; action: 'activate' | 'pause' }) => api.post<Rule>(`/rules/${rule.id}/${action}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rules'] })
      queryClient.invalidateQueries({ queryKey: ['insights'] })
    },
  })

  const list = useMemo(() => rules.data ?? [], [rules.data])
  const active = list.filter((r) => r.status === 'active')
  const formReady = wallets.data && beneficiaries.data && rules.data

  // Baseline: the most recent month a salary arrived, else the monthly salary from Profile & Setting,
  // else ₦600,000. The user can type another.
  const lastSalary = [...(insights.data?.months ?? [])].reverse().find((m) => m.salary_in_kobo > 0)?.salary_in_kobo
  const defaultBaseline = lastSalary ?? settings.data?.expected_salary_kobo ?? 60000000
  const typed = baselineInput === null ? defaultBaseline : parseNaira(baselineInput)
  const baseline = typed && typed > 0 ? typed : 0
  const plan = baseline > 0 ? planSplit(active, baseline) : null
  const pct = plan && baseline ? Math.round((plan.allocatedKobo / baseline) * 100) : 0
  const colourOf = (id: string) => SEGMENT[Math.max(0, active.findIndex((r) => r.id === id)) % SEGMENT.length]

  const q = search.trim().toLowerCase()
  const shown = list.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      (!q || r.name.toLowerCase().includes(q) || r.destination_name.toLowerCase().includes(q)),
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Split Rules</h1>
          <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
            <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Split Rules
          </nav>
        </div>
        <Button onClick={() => setForm({})} disabled={!formReady}>+ Add New Rule</Button>
      </div>

      {changeStatus.isError && (
        <Alert>
          {changeStatus.variables?.rule.name}: {changeStatus.error.message}
        </Alert>
      )}

      {/* ---------- Baseline and allocation bar ---------- */}
      <section className="rounded-3xl bg-gradient-to-b from-brand-50 to-white p-6 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <label htmlFor="baseline" className="text-sm text-slate-600">Monthly Salary Baseline</label>
            <div className="mt-1 flex items-center gap-1 text-3xl font-semibold text-slate-900">
              <span aria-hidden="true">₦</span>
              <input
                id="baseline"
                inputMode="decimal"
                value={baselineInput ?? koboToInput(defaultBaseline)}
                onChange={(e) => setBaselineInput(e.target.value)}
                aria-describedby="baseline-hint"
                className="w-48 rounded-lg bg-transparent px-1 outline-none focus:bg-white focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <p id="baseline-hint" className="text-xs text-slate-500">
              {lastSalary ? 'Your latest salary. Type another amount to see how your active rules would share it.' : 'Type your monthly salary to preview your active rules.'}
            </p>
          </div>
          <dl className="flex gap-8 text-right">
            <div>
              <dt className="text-xs text-slate-500">Total Allocated</dt>
              <dd className="text-xl font-semibold text-slate-900">{formatNaira(plan?.allocatedKobo ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Spend Account Remainder</dt>
              <dd className="text-xl font-semibold text-green-600">{formatNaira(plan?.remainingKobo ?? baseline)}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-6">
          <div className="flex justify-between text-sm text-slate-600">
            <span>
              Allocation Progress: <strong className="text-slate-900">{pct}% of Salary</strong>
            </span>
            <span>{formatNaira(plan?.remainingKobo ?? baseline)} unallocated</span>
          </div>
          <div
            className="mt-2 flex h-6 overflow-hidden rounded-full bg-slate-200"
            role="img"
            aria-label={`Active rules take ${pct}% of a ${formatNaira(baseline)} salary`}
          >
            {plan?.lines
              .filter((l) => l.allocatedKobo > 0)
              .map((l) => (
                <div
                  key={l.rule.id}
                  className={`${colourOf(l.rule.id)} h-full border-r-2 border-white last:border-r-0`}
                  style={{ width: `${(l.allocatedKobo / baseline) * 100}%` }}
                  title={`${l.rule.name}: ${formatNaira(l.allocatedKobo)}`}
                />
              ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
            {plan?.lines.map((l) => (
              <li key={l.rule.id} className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${colourOf(l.rule.id)}`} aria-hidden="true" />
                {l.rule.name}
                {l.skip === 'condition_not_met' && l.rule.condition_type === 'sender' ? (
                  <span className="text-xs text-slate-500">(only for payments from {l.rule.condition_sender})</span>
                ) : l.skip && notApplicable(l.skip) ? (
                  <span className="text-xs text-slate-500">({skipLabel(l.skip)})</span>
                ) : l.skip ? (
                  <span className="text-xs text-amber-700">({skipLabel(l.skip)}, needs {formatNaira(l.requestedKobo)})</span>
                ) : (
                  <span className="text-xs text-slate-500">{formatNaira(l.allocatedKobo)}</span>
                )}
              </li>
            ))}
            <li className="flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-slate-200" aria-hidden="true" />
              Spend Balance
            </li>
          </ul>
          {active.length === 0 && <p className="mt-3 text-sm text-slate-500">No active rules yet, so nothing is allocated.</p>}
        </div>
      </section>

      {/* ---------- Rules table ---------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">All Salary Rules</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search rules</span>
              <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                placeholder="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 w-44 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
              />
            </label>
            <div role="group" aria-label="Filter rules" className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize ${
                    filter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4">
          {rules.isPending && (
            <p className="flex items-center gap-2 text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading…
            </p>
          )}
          {rules.isError && <Alert>{rules.error.message}</Alert>}
          {rules.data && list.length === 0 && (
            <p className="py-8 text-center text-slate-600">
              No rules yet. Create wallets or beneficiaries, then add a rule for each.
            </p>
          )}
          {list.length > 0 && shown.length === 0 && <p className="py-8 text-center text-slate-600">No rules match.</p>}
          {shown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Your split rules, in priority order</caption>
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className="py-2 pr-3 font-medium">#</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Rule Name</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Destination</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Method</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Condition</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Mode</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Date Created</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Allocated This Month</th>
                    <th scope="col" className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const busy = changeStatus.isPending && changeStatus.variables?.rule.id === r.id
                    const isActive = r.status === 'active'
                    return (
                      <tr key={r.id} className="border-b border-slate-50">
                        <td className="py-3 pr-3 text-slate-500">
                          <span className="sr-only">Priority </span>
                          {r.priority}
                        </td>
                        <td className="py-3 pr-4">
                          <span className="font-medium text-slate-900">{r.name}</span>{' '}
                          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_LOOK[r.status]}`}>{r.status}</span>
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {r.destination_name} <span className="text-slate-500">({r.destination_type === 'wallet' ? 'wallet' : 'bank transfer'})</span>
                        </td>
                        <td className="py-3 pr-4 font-medium">{ruleValue(r)}</td>
                        <td className="py-3 pr-4 text-slate-700">{conditionLabel(r, formatNaira)}</td>
                        <td className="py-3 pr-4 text-slate-700">
                          {modeLabel(r, formatNaira)}
                          {r.execution_mode === 'monthly_target' && r.monthly_target_kobo ? (
                            <span className="block text-xs text-slate-500">
                              {Math.min(100, Math.round(((r.allocated_this_month_kobo ?? 0) / r.monthly_target_kobo) * 100))}% reached
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-slate-600">{formatDateTime(r.created_at)}</td>
                        <td className="py-3 pr-4 text-right font-medium">{formatNaira(r.allocated_this_month_kobo ?? 0)}</td>
                        <td className="py-3">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => changeStatus.mutate({ rule: r, action: isActive ? 'pause' : 'activate' })}
                              aria-label={`${isActive ? 'Pause' : r.status === 'paused' ? 'Resume' : 'Activate'} ${r.name}`}
                              title={isActive ? 'Pause' : r.status === 'paused' ? 'Resume' : 'Activate'}
                              className={`rounded-lg p-2 hover:bg-slate-100 disabled:opacity-50 ${isActive ? 'text-amber-700' : 'text-green-700'}`}
                            >
                              {busy ? <Spinner /> : <Icon d={isActive ? 'M9 6v12M15 6v12' : 'M8 5v14l11-7z'} />}
                            </button>
                            <button
                              type="button"
                              disabled={!formReady}
                              onClick={() => setForm({ rule: r })}
                              aria-label={`Edit ${r.name}`}
                              title="Edit"
                              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                            >
                              <Icon d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(r)}
                              aria-label={`Delete ${r.name}`}
                              title="Delete"
                              className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                            >
                              <Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {list.length > 0 && (
            <p className="mt-4 text-sm text-slate-500">
              Showing {shown.length} of {list.length} rules · {active.length} active. Rules run from priority 1 down; a fixed
              amount that doesn't fit is skipped, never part-paid.
            </p>
          )}
        </div>
      </section>

      {form && formReady && (
        <RuleForm
          rule={form.rule}
          initialDestination={form.initialDestination}
          rules={list}
          wallets={wallets.data}
          beneficiaries={beneficiaries.data}
          onClose={() => {
            setForm(null)
            if (params.get('new')) setParams({}, { replace: true })
          }}
        />
      )}
      {deleting && <DeleteRule rule={deleting} onClose={() => setDeleting(null)} />}
    </div>
  )
}

function DeleteRule({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api.del(`/rules/${rule.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rules'] })
      queryClient.invalidateQueries({ queryKey: ['insights'] })
      onClose()
    },
  })
  return (
    <Modal title={`Delete "${rule.name}"?`} onClose={onClose} busy={remove.isPending}>
      <p className="text-slate-700">
        Future salaries won't be split to {rule.destination_name}. Past splits stay in your history. To stop it for a while
        instead, use <strong>Pause</strong>.
      </p>
      {remove.isError && <div className="mt-4"><Alert>{remove.error.message}</Alert></div>}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={onClose} disabled={remove.isPending}>Cancel</Button>
        <Button variant="danger" onClick={() => remove.mutate()} loading={remove.isPending}>Delete rule</Button>
      </div>
    </Modal>
  )
}
