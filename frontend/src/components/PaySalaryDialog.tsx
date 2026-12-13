import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner, TextField } from './ui'
import { Modal } from './Modal'
import { SplitRunResult } from './SplitRunResult'
import { api, ApiError } from '../lib/api'
import { formatBps, formatNaira, koboToInput, parseNaira } from '../lib/money'
import { useRunForPayment } from '../lib/splitRun'
import type { AdminUser, Rule } from '../lib/types'

type PayResult = { payment_id: string; duplicate: boolean; amount_kobo: number }

// PRD FR-32: before paying, the admin reviews the employee's salary account and active split rules;
// after paying, the admin sees the split that the salary started, rule by rule.
export function PaySalaryDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState(koboToInput(user.expected_salary_kobo ?? 60000000))
  const [payer, setPayer] = useState('')
  const [localError, setLocalError] = useState('')
  const [key] = useState(() => crypto.randomUUID()) // one key per window: a double-click pays once

  // The employee's rules, through the admin's read-only window on their account.
  const rules = useQuery({
    queryKey: ['admin-user-rules', user.id],
    queryFn: () => api.get<Rule[]>(`/admin/users/${user.id}/view/rules`),
  })
  const active = (rules.data ?? []).filter((r) => r.status === 'active').sort((a, b) => a.priority - b.priority)

  const pay = useMutation({
    mutationFn: (kobo: number) =>
      api.post<PayResult>(`/admin/users/${user.id}/pay-salary`, {
        amount_kobo: kobo,
        idempotency_key: key,
        payer_name: payer.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      queryClient.invalidateQueries({ queryKey: ['admin-recent-payments'] })
      queryClient.invalidateQueries({ queryKey: ['admin-salary-payments'] })
    },
  })
  const error = pay.error instanceof ApiError ? pay.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const kobo = parseNaira(amount)
    if (kobo === null || kobo <= 0) {
      setLocalError('Enter an amount like 600,000.')
      return
    }
    setLocalError('')
    pay.mutate(kobo)
  }

  if (pay.data) {
    return <PaidResult user={user} result={pay.data} onClose={onClose} />
  }

  return (
    <Modal title={`Pay salary to ${user.first_name} ${user.last_name}`} onClose={onClose} busy={pay.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        <Alert tone="info">
          Sandbox only: no real money moves. This records a salary the way a confirmed bank payment is recorded, so the
          employee's active split rules run on it.
        </Alert>
        {user.paid_this_month && (
          <Alert tone="info">
            {user.first_name} already received a salary this month. Paying again records a second salary, and their split
            rules run again on it.
          </Alert>
        )}

        <section aria-labelledby="pay-review" className="rounded-2xl border border-slate-200 p-4">
          <h3 id="pay-review" className="font-medium text-slate-900">Review before paying</h3>
          <p className="mt-1 text-sm text-slate-600">
            Into <span className="font-medium text-slate-900">{user.salary_bank_name}</span>{' '}
            {user.salary_account_masked}
          </p>
          <p className="mt-3 text-sm font-medium text-slate-700">Active split rules (they run in this order)</p>
          {rules.isPending && (
            <p className="mt-2 flex items-center gap-2 text-sm text-slate-500" role="status">
              <Spinner className="text-brand-500" /> Loading rules…
            </p>
          )}
          {rules.isError && <div className="mt-2"><Alert>{rules.error.message}</Alert></div>}
          {rules.data && active.length === 0 && (
            <p className="mt-2 text-sm text-slate-600">
              No active rules: the whole salary will stay on the salary account.
            </p>
          )}
          {active.length > 0 && (
            <div className="mt-2 overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Active split rules in priority order</caption>
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className="px-3 py-2 font-medium">Priority</th>
                    <th scope="col" className="px-3 py-2 font-medium">Rule</th>
                    <th scope="col" className="px-3 py-2 font-medium">Destination</th>
                    <th scope="col" className="px-3 py-2 font-medium">Method</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((r) => (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0">
                      <td className="px-3 py-2 text-slate-500">{r.priority}</td>
                      <td className="px-3 py-2 text-slate-900">{r.name}</td>
                      <td className="px-3 py-2">
                        {r.destination_name}{' '}
                        <span className="text-slate-500">({r.destination_type === 'wallet' ? 'wallet' : 'bank transfer'})</span>
                      </td>
                      <td className="px-3 py-2">{r.method === 'percentage' ? 'Percentage' : 'Fixed amount'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {r.method === 'percentage' ? formatBps(r.percentage_bps ?? 0) : formatNaira(r.amount_kobo ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <TextField
          label="Salary amount"
          inputMode="decimal"
          leading="₦"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={localError || error?.fields.amount_kobo}
        />
        <TextField
          label="Sender name (optional)"
          placeholder="e.g Talent Nation Ltd"
          maxLength={100}
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
          error={error?.fields.payer_name}
          hint="Who the payment appears to come from (shown on the employee's receipt)."
        />
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pay.isPending}>Cancel</Button>
          <Button type="submit" loading={pay.isPending}>Pay salary</Button>
        </div>
      </form>
    </Modal>
  )
}

// After paying: the amount, then the split it started (looked up again every 2 seconds until it appears).
function PaidResult({ user, result, onClose }: { user: AdminUser; result: PayResult; onClose: () => void }) {
  const run = useRunForPayment(user.id, result.payment_id)
  return (
    <Modal title="Salary recorded" onClose={onClose}>
      <div className="space-y-5">
        <Alert tone="success">
          {formatNaira(result.amount_kobo)} was paid into {user.first_name}'s salary account (sandbox).
          {result.duplicate && ' This was already recorded, so nothing was added twice.'}
        </Alert>

        <h3 className="font-medium text-slate-900">Split result</h3>
        {run.waiting && (
          <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
            <Spinner className="text-brand-500" /> Running {user.first_name}'s split rules…
          </p>
        )}
        {run.error && <Alert>{run.error.message}</Alert>}
        {run.notFound && (
          <Alert tone="info">
            The split hasn't started yet. It will run automatically; you can check it later on the Salary Payments page.
          </Alert>
        )}
        {run.detail && <SplitRunResult detail={run.detail} />}

        <div className="grid grid-cols-2 gap-3">
          <Link
            to={`/admin/salary-payments?search=${encodeURIComponent(user.email)}`}
            onClick={onClose}
            className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View in Salary Payments
          </Link>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  )
}
