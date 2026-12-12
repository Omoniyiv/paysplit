


import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, SelectField, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { bpsToInput, koboToInput, parseNaira, parsePercent } from '../lib/money'
import type { Beneficiary, Rule, Wallet } from '../lib/types'

type Props = {
  rule?: Rule
  initialDestination?: string // "wallet:<id>" or "beneficiary:<id>", from a "Create Rule" button
  rules: Rule[]
  wallets: Wallet[]
  beneficiaries: Beneficiary[]
  onClose: () => void
}

export function RuleForm({ rule, initialDestination, rules, wallets, beneficiaries, onClose }: Props) {
  const queryClient = useQueryClient()
  // Each destination may have only one rule.
  const taken = new Set(rules.filter((r) => r.id !== rule?.id).map((r) => r.destination_id))
  const nextPriority = Math.min(10, Math.max(0, ...rules.map((r) => r.priority)) + 1)

  const freeCount = wallets.filter((w) => !taken.has(w.id)).length + beneficiaries.filter((b) => !taken.has(b.id)).length

  const preset = !rule && initialDestination?.match(/^(wallet|beneficiary):[0-9a-f-]{36}$/) ? initialDestination : ''
  const presetName = preset
    ? (wallets.find((w) => w.id === preset.split(':')[1]) ?? beneficiaries.find((b) => b.id === preset.split(':')[1]))?.name
    : undefined
  const [name, setName] = useState(rule?.name ?? presetName ?? '')
  const [destination, setDestination] = useState(rule ? `${rule.destination_type}:${rule.destination_id}` : preset)
  // Figma: first choose "Move to Wallet" or "Send to Beneficiary", then pick which one.
  const [destType, setDestType] = useState<'wallet' | 'beneficiary'>(
    rule?.destination_type ?? (preset.startsWith('beneficiary') ? 'beneficiary' : 'wallet'),
  )
  const [method, setMethod] = useState<'fixed' | 'percentage'>(rule?.method ?? 'percentage')
  const [value, setValue] = useState(
    rule ? (rule.method === 'fixed' ? koboToInput(rule.amount_kobo ?? 0) : bpsToInput(rule.percentage_bps ?? 0)) : '',
  )
  const [priority, setPriority] = useState(String(rule?.priority ?? nextPriority))
  const [local, setLocal] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: (body: object) => (rule ? api.put<Rule>(`/rules/${rule.id}`, body) : api.post<Rule>('/rules', body)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rules'] })
      queryClient.invalidateQueries({ queryKey: ['wallet-summary'] })
      queryClient.invalidateQueries({ queryKey: ['beneficiary-summary'] })
      onClose()
    },
  })
  const error = save.error instanceof ApiError ? save.error : null
  const fieldError = (k: string) => local[k] ?? error?.fields[k]

  function chooseDestination(v: string) {
    setDestination(v)
    if (name.trim() === '') {
      const id = v.split(':')[1]
      const found = wallets.find((w) => w.id === id) ?? beneficiaries.find((b) => b.id === id)
      if (found) setName(found.name)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!rule && destination === '') errs.destination_id = 'Choose where the money goes.'

    let amountKobo: number | null = null
    let percentageBps: number | null = null
    if (method === 'fixed') {
      amountKobo = parseNaira(value)
      if (amountKobo === null || amountKobo <= 0) errs.amount_kobo = 'Enter an amount like 100,000.'
    } else {
      percentageBps = parsePercent(value)
      if (percentageBps === null) errs.percentage_bps = 'Enter a percentage between 0.01 and 100, like 10 or 12.5.'
    }
    setLocal(errs)
    if (Object.keys(errs).length > 0) return

    const body: Record<string, unknown> = {
      name,
      method,
      amount_kobo: amountKobo,
      percentage_bps: percentageBps,
      priority: Number(priority),
    }
    if (!rule) {
      const [type, id] = destination.split(':')
      body.destination_type = type
      body.destination_id = id
    }
    save.mutate(body)
  }

  return (
    <Modal title={rule ? 'Edit Rule' : 'Add Rule'} onClose={onClose} busy={save.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}

        {!rule && freeCount === 0 && (
        <Alert tone="info">
            All your wallets and beneficiaries already have a rule. Each one can have only one.{' '}
            <Link to="/app/wallets" className="font-medium underline">Create a wallet or add a beneficiary</Link>, or edit an
            existing rule instead.
        </Alert>
        )}

        <fieldset disabled={Boolean(rule)}>
          <legend className="mb-2 text-sm font-medium text-slate-700">Destination type</legend>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['wallet', 'Move to Wallet', 'Kept inside PaySplit'],
                ['beneficiary', 'Send to Beneficiary', 'Bank transfer'],
              ] as const
            ).map(([value, label, sub]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                  destType === value ? 'border-brand-500 bg-brand-50' : 'border-slate-300'
                } ${rule ? 'cursor-not-allowed opacity-70' : ''}`}
              >
                <input
                  type="radio"
                  name="dest_type"
                  checked={destType === value}
                  onChange={() => {
                    setDestType(value)
                    setDestination('')
                  }}
                  className="mt-1 accent-brand-500"
                />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-slate-500">{sub}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <SelectField
          label={destType === 'wallet' ? 'Which wallet?' : 'Which beneficiary?'}
          value={destination}
          onChange={(e) => chooseDestination(e.target.value)}
          disabled={Boolean(rule)}
          error={fieldError('destination_id')}
          hint={rule ? 'To send money somewhere else, delete this rule and create a new one.' : undefined}
        >
          <option value="">{destType === 'wallet' ? 'Choose a wallet' : 'Choose a beneficiary'}</option>
          {destType === 'wallet'
            ? wallets.map((w) => (
                <option key={w.id} value={`wallet:${w.id}`} disabled={taken.has(w.id)}>
                  {w.name}{taken.has(w.id) ? ' (has a rule)' : ''}
                </option>
              ))
            : beneficiaries.map((b) => (
                <option key={b.id} value={`beneficiary:${b.id}`} disabled={taken.has(b.id)}>
                  {b.name} · {b.bank_name}{taken.has(b.id) ? ' (has a rule)' : ''}
                </option>
              ))}
        </SelectField>

        <TextField label="Rule name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} error={fieldError('name')} />

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">How much?</legend>
          <div className="grid grid-cols-2 gap-3">
            {(['percentage', 'fixed'] as const).map((m) => (
              <label
                key={m}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${
                  method === m ? 'border-brand-500 bg-brand-50' : 'border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="method"
                  checked={method === m}
                  onChange={() => {
                    setMethod(m)
                    setValue('')
                    setLocal({})
                  }}
                  className="accent-brand-500"
                />
                <span className="font-medium">{m === 'percentage' ? 'Percentage' : 'Fixed amount'}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {method === 'percentage' ? (
          <TextField
            label="Percentage of salary"
            inputMode="decimal"
            placeholder="10"
            trailing={<span className="text-slate-500">%</span>}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            error={fieldError('percentage_bps')}
            hint="Taken from the whole salary, before other rules."
          />
        ) : (
          <TextField
            label="Amount each payday"
            inputMode="decimal"
            leading="₦"
            placeholder="100,000"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            error={fieldError('amount_kobo')}
            hint="If there isn't enough left, this rule is skipped that month, never part-paid."
          />
        )}

        <SelectField
          label="Priority"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          error={fieldError('priority')}
          hint="1 runs first. Put the most important things at the top."
        >
          {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => (
            <option key={p} value={p}>{p}{p === 1 ? ' (first)' : p === 10 ? ' (last)' : ''}</option>
          ))}
        </SelectField>

        {!rule && <p className="text-sm text-slate-500">New rules start as a draft. Activate it when you're ready.</p>}

        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{rule ? 'Save changes' : 'Save as draft'}</Button>
        </div>
      </form>
    </Modal>
  )
}