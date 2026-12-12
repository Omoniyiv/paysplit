

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { formatDay } from '../lib/money'
import type { BankAccount, SalaryAccountInfo } from '../lib/types'

// ---------- Open the salary account ----------

export function OpenSalaryAccount({ kycApproved }: { kycApproved: boolean }) {
  const queryClient = useQueryClient()
  const [idType, setIdType] = useState<'bvn' | 'nin'>('bvn')
  const [idNumber, setIdNumber] = useState('')
  const [localError, setLocalError] = useState('')

  const open = useMutation({
    mutationFn: () => api.post<SalaryAccountInfo>('/salary-account', { id_type: idType, id_number: idNumber }),
    onSuccess: (data) => queryClient.setQueryData(['salary-account'], data),
  })
  const error = open.error instanceof ApiError ? open.error : null

  if (!kycApproved) {
    return (
      <Card title="Salary account">
        <p className="text-slate-700">
          Your salary account opens after identity verification. It's the account number you give your employer.
        </p>
        <Link to="/app/kyc" className="mt-4 inline-flex h-12 items-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600">
          Verify identity first
        </Link>
      </Card>
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^[0-9]{11}$/.test(idNumber)) {
      setLocalError(`Your ${idType.toUpperCase()} is exactly 11 digits.`)
      return
    }
    setLocalError('')
    open.mutate()
  }

  return (
    <Card title="Open your salary account">
      <form noValidate onSubmit={submit} className="max-w-xl space-y-5">
        <p className="text-slate-700">
          For your security, re-enter the BVN or NIN you verified with. Our banking partner needs it to open the account.
          We don't store the full number.
        </p>
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">I verified with</legend>
          <div className="grid grid-cols-2 gap-3">
            {(['bvn', 'nin'] as const).map((t) => (
              <label
                key={t}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${
                  idType === t ? 'border-brand-500 bg-brand-50' : 'border-slate-300'
                }`}
              >
                <input type="radio" name="open_id_type" checked={idType === t} onChange={() => setIdType(t)} className="accent-brand-500" />
                <span className="font-medium">{t.toUpperCase()}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <TextField
          label={idType === 'bvn' ? 'BVN' : 'NIN'}
          inputMode="numeric"
          autoComplete="off"
          maxLength={11}
          placeholder="11 digits"
          value={idNumber}
          onChange={(e) => {
            setIdNumber(e.target.value.replace(/\D/g, ''))
            setLocalError('')
          }}
          error={localError || error?.fields.id_number}
        />

        <Button type="submit" loading={open.isPending}>
          {open.isPending ? 'Opening your account…' : 'Open salary account'}
        </Button>
      </form>
    </Card>
  )
}

// ---------- Account numbers with copy buttons ----------

export function AccountNumbers({ name, accounts }: { name: string; accounts: BankAccount[] }) {
  const [copied, setCopied] = useState<string | null>(null)

  async function copy(n: string) {
    try {
      await navigator.clipboard.writeText(n)
      setCopied(n)
      setTimeout(() => setCopied((c) => (c === n ? null : c)), 2000)
    } catch {
      // Clipboard blocked: the number is still visible to copy by hand.
    }
  }

  return (
    <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
      <p className="text-xs text-slate-500">
        Give your employer any one of these · <span className="font-medium text-slate-700">{name}</span>
      </p>
      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.account_number} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <div>
              <p className="font-mono text-base tracking-wider text-slate-900">{a.account_number}</p>
              <p className="text-xs text-slate-500">{a.bank_name}</p>
            </div>
            <button
              type="button"
              onClick={() => copy(a.account_number)}
              aria-label={`Copy ${a.bank_name} account number`}
              className="rounded-lg px-2 py-1 text-sm font-medium text-brand-600 hover:bg-brand-50"
            >
              {copied === a.account_number ? 'Copied' : 'Copy'}
            </button>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="sr-only">{copied ? 'Account number copied' : ''}</p>
    </div>
  )
}

// ---------- Expected salary day ----------

export function SalaryDayCard({ day, nextDate }: { day: number | null; nextDate: string | null }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(day === null)
  const [value, setValue] = useState(String(day ?? 25))

  const save = useMutation({
    mutationFn: () =>
      api.put<{ expected_salary_day: number; next_expected_salary_date: string }>('/me/salary-day', {
        expected_salary_day: Number(value),
      }),
    onSuccess: (d) => {
      queryClient.setQueryData<SalaryAccountInfo>(['salary-account'], (old) => (old ? { ...old, ...d } : old))
      setEditing(false)
    },
  })

  return (
    <Card title="Next expected salary">
      {!editing && nextDate ? (
        <>
          <p className="text-2xl font-semibold text-slate-900">{formatDay(nextDate)}</p>
          <p className="mt-1 text-sm text-slate-500">Paid on day {day} of each month.</p>
          <button type="button" onClick={() => setEditing(true)} className="mt-4 text-sm font-medium text-brand-600 hover:underline">
            Change day
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
          className="space-y-3"
        >
          <label htmlFor="salary-day" className="block text-sm text-slate-700">Which day of the month are you usually paid?</label>
          <select
            id="salary-day"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
          >
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>Day {d}</option>
            ))}
          </select>
          <p className="text-xs text-slate-500">If a month is shorter, we use its last day.</p>
          {save.isError && <Alert>{save.error.message}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending} className="h-10">Save</Button>
            {day !== null && (
              <Button type="button" variant="secondary" className="h-10" onClick={() => setEditing(false)}>Cancel</Button>
            )}
          </div>
        </form>
      )}
    </Card>
  )
}