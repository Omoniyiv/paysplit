


import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner, TextField } from '../components/ui'
import { Modal } from '../components/Modal'
import { RuleForm } from '../components/RuleForm'
import { api } from '../lib/api'
import { formatBps, formatNaira, parseNaira } from '../lib/money'
import { planSplit } from '../lib/plan'
import type { Beneficiary, Rule, Wallet } from '../lib/types'

const STATUS_LOOK: Record<Rule['status'], string> = {
  active: 'bg-green-50 text-green-700',
  draft: 'bg-slate-100 text-slate-700',
  paused: 'bg-amber-50 text-amber-800',
}

function ruleValue(r: Rule) {
  return r.method === 'fixed' ? formatNaira(r.amount_kobo ?? 0) : formatBps(r.percentage_bps ?? 0)
}

export default function RulesPage() {
  const queryClient = useQueryClient()
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const [form, setForm] = useState<{ rule?: Rule } | null>(null)
  const [deleting, setDeleting] = useState<Rule | null>(null)

  const changeStatus = useMutation({
    mutationFn: ({ rule, action }: { rule: Rule; action: 'activate' | 'pause' }) =>
      api.post<Rule>(`/rules/${rule.id}/${action}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['rules'] }),
  })

  const list = rules.data ?? []
  const active = list.filter((r) => r.status === 'active')
  const activeBps = active.filter((r) => r.method === 'percentage').reduce((s, r) => s + (r.percentage_bps ?? 0), 0)
  const activeFixed = active.filter((r) => r.method === 'fixed').reduce((s, r) => s + (r.amount_kobo ?? 0), 0)
  const formReady = wallets.data && beneficiaries.data && rules.data

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Split Rules</h1>
          <p className="text-slate-600">Tell PaySplit how to share each salary. Priority 1 is served first.</p>
        </div>
        <Button onClick={() => setForm({})} disabled={!formReady}>New rule</Button>
      </div>

      {changeStatus.isError && (
        <Alert>
          {changeStatus.variables?.rule.name}: {changeStatus.error.message}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-label="Your rules">
          {rules.isPending && (
            <p className="flex items-center gap-2 text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading…
            </p>
          )}
          {rules.isError && <Alert>{rules.error.message}</Alert>}
          {rules.data?.length === 0 && (
            <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">
              No rules yet. Create wallets or beneficiaries, then add a rule for each.
            </p>
          )}
          <ol className="space-y-3">
            {list.map((r) => {
              const busy = changeStatus.isPending && changeStatus.variables?.rule.id === r.id
              return (
                <li key={r.id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-100 font-semibold text-slate-700">
                    <span className="sr-only">Priority </span>{r.priority}
                  </span>
                  <div className="flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      {r.name}
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_LOOK[r.status]}`}>{r.status}</span>
                    </p>
                    <p className="text-sm text-slate-500">
                      <span className="font-medium text-slate-700">{ruleValue(r)}</span> →{' '}
                      {r.destination_type === 'wallet' ? 'Wallet' : 'Bank transfer'} · {r.destination_name}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm font-medium">
                    {r.status === 'active' ? (
                      <button type="button" disabled={busy} onClick={() => changeStatus.mutate({ rule: r, action: 'pause' })} className="text-amber-700 hover:underline disabled:opacity-50">
                        {busy ? 'Pausing…' : 'Pause'}
                      </button>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => changeStatus.mutate({ rule: r, action: 'activate' })} className="text-green-700 hover:underline disabled:opacity-50">
                        {busy ? 'Activating…' : r.status === 'paused' ? 'Resume' : 'Activate'}
                      </button>
                    )}
                    <button type="button" onClick={() => setForm({ rule: r })} disabled={!formReady} aria-label={`Edit ${r.name}`} className="text-brand-600 hover:underline">
                      Edit
                    </button>
                    <button type="button" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`} className="text-red-600 hover:underline">
                      Delete
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        </section>

        <aside className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">Active rules</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Percentages</dt>
                  <dd className="font-medium">{formatBps(activeBps)} of 100%</dd>
                </div>
                <div
                  role="progressbar"
                  aria-label="Share of salary taken by active percentage rules"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(activeBps / 100)}
                  className="mt-1 h-2 rounded-full bg-slate-100"
                >
                  <div className="h-2 rounded-full bg-brand-500" style={{ width: `${Math.min(100, activeBps / 100)}%` }} />
                </div>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Fixed amounts</dt>
                <dd className="font-medium">{formatNaira(activeFixed)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Rules running</dt>
                <dd className="font-medium">{active.length} of {list.length}</dd>
              </div>
            </dl>
          </section>

          <TrySalary rules={active} />
        </aside>
      </div>

      {form && formReady && (
        <RuleForm
          rule={form.rule}
          rules={list}
          wallets={wallets.data}
          beneficiaries={beneficiaries.data}
          onClose={() => setForm(null)}
        />
      )}
      {deleting && <DeleteRule rule={deleting} onClose={() => setDeleting(null)} />}
    </div>
  )
}

function TrySalary({ rules }: { rules: Rule[] }) {
  const [salary, setSalary] = useState('600,000')
  const kobo = parseNaira(salary)
  const result = kobo !== null && kobo > 0 ? planSplit(rules, kobo) : null

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="font-semibold text-slate-900">Try a salary</h2>
      <p className="mt-1 text-sm text-slate-600">See how your active rules would share it. Nothing moves.</p>
      <TextField
        className="mt-4"
        label="Salary amount"
        inputMode="decimal"
        leading="₦"
        value={salary}
        onChange={(e) => setSalary(e.target.value)}
        error={salary.trim() !== '' && kobo === null ? 'Enter an amount like 600,000.' : undefined}
      />
      {result && rules.length === 0 && <p className="mt-4 text-sm text-slate-500">Activate a rule to see it here.</p>}
      {result && rules.length > 0 && (
        <div aria-live="polite">
          <ol className="mt-4 divide-y divide-slate-100 text-sm">
            {result.lines.map((l) => (
              <li key={l.rule.id} className="flex justify-between gap-3 py-2">
                <span className="text-slate-700">{l.rule.priority}. {l.rule.name}</span>
                {l.skip ? (
                  <span className="text-right text-amber-700">
                    Skipped<span className="block text-xs text-slate-500">needs {formatNaira(l.requestedKobo)}</span>
                  </span>
                ) : (
                  <span className="font-medium">{formatNaira(l.allocatedKobo)}</span>
                )}
              </li>
            ))}
          </ol>
          <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">Split</dt>
              <dd className="font-semibold">{formatNaira(result.allocatedKobo)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Stays on salary</dt>
              <dd className="font-semibold">{formatNaira(result.remainingKobo)}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  )
}

function DeleteRule({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api.del(`/rules/${rule.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rules'] })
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