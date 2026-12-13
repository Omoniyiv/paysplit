import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, SelectField, TextField } from './ui'
import { FormActions } from './FormActions'
import { defaultNext, type FormAction } from '../lib/forms'
import { api, ApiError } from '../lib/api'
import { bpsToInput, formatNaira, koboToInput, parseNaira, parsePercent } from '../lib/money'
import type { Beneficiary, Rule, Wallet } from '../lib/types'

type FieldsProps = {
  rule?: Rule
  initialDestination?: string // "wallet:<id>" or "beneficiary:<id>", from a "Create Rule" button
  rules: Rule[]
  wallets: Wallet[]
  beneficiaries: Beneficiary[]
  // simple = the setup wizard's short version (Figma): no condition or execution mode (defaults are used)
  simple?: boolean
  actions: FormAction[]
  onSaved: (result: { saved: Rule; activationError: string | null }, next: string) => void
}

type Props = Omit<FieldsProps, 'actions' | 'onSaved' | 'simple'> & { onClose: () => void }

const DEST_TYPES = [
  {
    value: 'wallet',
    title: 'Move to Wallet',
    sub: 'Internal budget, savings account',
    icon: 'M4 8h16v11H4zM16 13h2M7 8V6a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v2',
  },
  {
    value: 'beneficiary',
    title: 'Send to Beneficiary',
    sub: 'External bank payout',
    icon: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c1-4 11-4 12 0M12 20c1-4 9-4 10 0',
  },
] as const

// Figma "Create Split Rule" as its own window.
export function RuleForm({ onClose, ...props }: Props) {
  const [activationNote, setActivationNote] = useState<string | null>(null)

  if (activationNote) {
    return (
      <Modal title="Rule saved as a draft" onClose={onClose}>
        <Alert tone="info">
          The rule was saved, but it couldn't be switched on yet: {activationNote} You can activate it from the rules list
          once that's resolved.
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>OK</Button>
      </Modal>
    )
  }

  return (
    <Modal title={props.rule ? 'Edit Split Rule' : 'Create Split Rule'} onClose={onClose}>
      <p className="-mt-4 mb-5 text-sm text-slate-600">Configure automatic distribution of incoming funds.</p>
      <RuleFields
        {...props}
        simple
        actions={
          props.rule
            ? [
                { label: 'Cancel', onClick: onClose },
                { label: 'Save changes', next: 'close' },
              ]
            : [{ label: 'Activate Split Rule', next: 'close' }]
        }
        onSaved={({ activationError }) => (activationError ? setActivationNote(activationError) : onClose())}
      />
    </Modal>
  )
}

// Destination type → which one → method and value → when it applies → how often.
// New rules are created, then switched on straight away (Figma's single "Activate" button).
export function RuleFields({
  rule,
  initialDestination,
  rules,
  wallets,
  beneficiaries,
  simple = false,
  actions,
  onSaved,
}: FieldsProps) {
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  // Jump to the first field with a problem, so an error is never hidden above the button.
  const showFirstError = () =>
    requestAnimationFrame(() => {
      const bad = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      bad?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      bad?.focus({ preventScroll: true })
    })
  // Each destination may have only one rule.
  const taken = new Set(rules.filter((r) => r.id !== rule?.id).map((r) => r.destination_id))
  const nextPriority = Math.min(10, Math.max(0, ...rules.map((r) => r.priority)) + 1)
  const freeCount = wallets.filter((w) => !taken.has(w.id)).length + beneficiaries.filter((b) => !taken.has(b.id)).length

  const preset = !rule && initialDestination?.match(/^(wallet|beneficiary):[0-9a-f-]{36}$/) ? initialDestination : ''
  const presetName = preset
    ? (wallets.find((w) => w.id === preset.split(':')[1]) ?? beneficiaries.find((b) => b.id === preset.split(':')[1]))?.name
    : undefined

  const [name, setName] = useState(rule?.name ?? presetName ?? '')
  const [priority, setPriority] = useState(String(rule?.priority ?? nextPriority))
  const [destType, setDestType] = useState<'wallet' | 'beneficiary'>(
    rule?.destination_type ?? (preset.startsWith('beneficiary') ? 'beneficiary' : 'wallet'),
  )
  const [destination, setDestination] = useState(rule ? `${rule.destination_type}:${rule.destination_id}` : preset)
  const [method, setMethod] = useState<'fixed' | 'percentage'>(rule?.method ?? 'fixed')
  const [value, setValue] = useState(
    rule ? (rule.method === 'fixed' ? koboToInput(rule.amount_kobo ?? 0) : bpsToInput(rule.percentage_bps ?? 0)) : '',
  )
  const [condition, setCondition] = useState<Rule['condition_type']>(rule?.condition_type ?? 'any')
  const [minAmount, setMinAmount] = useState(rule?.condition_min_kobo ? koboToInput(rule.condition_min_kobo) : '')
  const [sender, setSender] = useState(rule?.condition_sender ?? '')
  const [mode, setMode] = useState<Rule['execution_mode']>(rule?.execution_mode ?? 'per_inflow')
  const [monthly, setMonthly] = useState(rule?.monthly_target_kobo ? koboToInput(rule.monthly_target_kobo) : '')
  const [local, setLocal] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: async ({ body }: { body: Record<string, unknown>; next: string }) => {
      if (rule) return { saved: await api.put<Rule>(`/rules/${rule.id}`, body), activationError: null }
      // Figma's single button: create the rule, then switch it on.
      const saved = await api.post<Rule>('/rules', body)
      try {
        await api.post<Rule>(`/rules/${saved.id}/activate`)
        return { saved, activationError: null }
      } catch (e) {
        return { saved, activationError: e instanceof Error ? e.message : 'Could not activate the rule.' }
      }
    },
    onSuccess: (result, { next }) => {
      for (const k of ['rules', 'insights', 'wallet-summary', 'beneficiary-summary']) {
        queryClient.invalidateQueries({ queryKey: [k] })
      }
      onSaved(result, next)
    },
    onError: showFirstError,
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

  function submit(next: string) {
    const errs: Record<string, string> = {}
    if (!rule && destination === '') errs.destination_id = `Choose a ${destType === 'wallet' ? 'wallet' : 'beneficiary'}.`

    let amountKobo: number | null = null
    let percentageBps: number | null = null
    if (method === 'fixed') {
      amountKobo = parseNaira(value)
      if (amountKobo === null || amountKobo <= 0) errs.amount_kobo = 'Enter an amount like 30,000.'
    } else {
      percentageBps = parsePercent(value)
      if (percentageBps === null) errs.percentage_bps = 'Enter a percentage between 0.01 and 100, like 10 or 12.5.'
    }

    let minKobo: number | null = null
    if (condition === 'min_amount') {
      minKobo = parseNaira(minAmount)
      if (minKobo === null || minKobo <= 0) errs.condition_min_kobo = 'Enter the minimum inflow, like 500,000.'
    }
    if (condition === 'sender' && sender.trim().length < 2) {
      errs.condition_sender = "Enter the sender's name as it appears on their bank account."
    }
    let monthlyKobo: number | null = null
    if (mode === 'monthly_target') {
      monthlyKobo = parseNaira(monthly)
      if (monthlyKobo === null || monthlyKobo <= 0) errs.monthly_target_kobo = 'Enter the monthly allocation amount.'
    }

    setLocal(errs)
    if (Object.keys(errs).length > 0) {
      showFirstError()
      return
    }

    const body: Record<string, unknown> = {
      name,
      method,
      amount_kobo: amountKobo,
      percentage_bps: percentageBps,
      priority: Number(priority),
      condition_type: condition,
      condition_min_kobo: minKobo,
      condition_sender: condition === 'sender' ? sender.trim() : null,
      execution_mode: mode,
      monthly_target_kobo: monthlyKobo,
    }
    if (!rule) {
      const [type, id] = destination.split(':')
      body.destination_type = type
      body.destination_id = id
    }
    save.mutate({ body, next })
  }

  const list = destType === 'wallet' ? wallets : beneficiaries

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        submit(defaultNext(actions))
      }}
      className="space-y-5"
    >
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      {!rule && freeCount === 0 && (
        <Alert tone="info">
          All your wallets and beneficiaries already have a rule. Each one can have only one.{' '}
          <Link to="/app/wallets" className="font-medium underline">Create a wallet or add a beneficiary</Link>, or edit an existing rule instead.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <TextField
          label="Rule Name *"
          placeholder="e.g Payment for rent"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldError('name')}
        />
        <SelectField label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} error={fieldError('priority')}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </SelectField>
      </div>

      <fieldset disabled={Boolean(rule)}>
        <legend className="mb-2 text-sm font-medium text-slate-700">Destination Type *</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {DEST_TYPES.map((d) => (
            <label
              key={d.value}
              className={`flex items-center gap-3 rounded-xl border p-3 ${destType === d.value ? 'border-slate-900' : 'border-slate-200'} ${
                rule ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
              }`}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-800" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d={d.icon} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-slate-900">{d.title}</span>
                <span className="block truncate text-xs text-slate-500">{d.sub}</span>
              </span>
              <input
                type="radio"
                name="dest_type"
                checked={destType === d.value}
                onChange={() => {
                  setDestType(d.value)
                  setDestination('')
                }}
                className="size-5 accent-slate-900"
              />
            </label>
          ))}
        </div>
      </fieldset>

      <SelectField
        label={destType === 'wallet' ? 'Select Wallet *' : 'Select Beneficiary *'}
        value={destination}
        onChange={(e) => chooseDestination(e.target.value)}
        disabled={Boolean(rule)}
        error={fieldError('destination_id')}
        hint={
          rule
            ? 'To send money somewhere else, delete this rule and create a new one.'
            : list.length === 0
              ? // A link instead of a dead end. After saving, the form's "Create Rule" button
                // comes back here with the new wallet or beneficiary already chosen.
                destType === 'wallet'
                ? (
                    <>
                      You don't have any wallets yet.{' '}
                      <Link to="/app/wallets?create=1" className="font-medium text-brand-600 underline">
                        Create a wallet
                      </Link>
                    </>
                  )
                : (
                    <>
                      You haven't added any beneficiaries yet.{' '}
                      <Link to="/app/wallets?tab=beneficiaries&create=1" className="font-medium text-brand-600 underline">
                        Add a beneficiary
                      </Link>
                    </>
                  )
              : list.every((d) => taken.has(d.id))
                ? `Every ${destType === 'wallet' ? 'wallet' : 'beneficiary'} already has a rule. Each one can have only one.`
                : undefined
        }
      >
        <option value="">
          {list.length === 0
            ? destType === 'wallet'
              ? 'No wallets yet'
              : 'No beneficiaries yet'
            : destType === 'wallet'
              ? 'Choose a wallet'
              : 'Choose a beneficiary'}
        </option>
        {list.map((d) => {
          const label =
            'balance_kobo' in d ? `${d.name} (current bal: ${formatNaira(d.balance_kobo)})` : `${d.name} · ${d.bank_name} ${d.account_number}`
          return (
            <option key={d.id} value={`${destType}:${d.id}`} disabled={taken.has(d.id)}>
              {label}
              {taken.has(d.id) ? ' (has a rule)' : ''}
            </option>
          )
        })}
      </SelectField>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Allocation Method &amp; Value *</legend>
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {(
            [
              ['fixed', 'Fix Amount (₦)'],
              ['percentage', 'Percentage (%)'],
            ] as const
          ).map(([m, label]) => (
            <label key={m} className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium ${method === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
              <input
                type="radio"
                name="method"
                className="sr-only"
                checked={method === m}
                onChange={() => {
                  setMethod(m)
                  setValue('')
                  setLocal({})
                }}
              />
              {label}
            </label>
          ))}
        </div>
        <TextField
          className="mt-3"
          label={method === 'fixed' ? 'Amount' : 'Percentage of each inflow'}
          hideLabel
          inputMode="decimal"
          placeholder={method === 'fixed' ? 'e.g ₦30,000' : 'e.g 10'}
          leading={method === 'fixed' ? '₦' : undefined}
          trailing={method === 'percentage' ? <span className="text-slate-500">%</span> : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={fieldError(method === 'fixed' ? 'amount_kobo' : 'percentage_bps')}
        />
      </fieldset>

      {!simple && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <SelectField
              label="Qualifying-Inflow Condition"
              value={condition}
              onChange={(e) => {
                setCondition(e.target.value as Rule['condition_type'])
                setLocal({})
              }}
              error={fieldError('condition_type')}
            >
              <option value="any">Every eligible inflow</option>
              <option value="min_amount">Inflow above a minimum amount</option>
              <option value="sender">Inflow from a specific sender</option>
            </SelectField>
            {condition === 'min_amount' && (
              <TextField
                label="Minimum inflow amount"
                inputMode="decimal"
                leading="₦"
                placeholder="500,000"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                error={fieldError('condition_min_kobo')}
                hint="The rule only runs on payments of at least this amount."
              />
            )}
            {condition === 'sender' && (
              <TextField
                label="Sender's name"
                placeholder="e.g Talent Nation Ltd"
                maxLength={100}
                value={sender}
                onChange={(e) => setSender(e.target.value)}
                error={fieldError('condition_sender')}
                hint="Must match the account name of the sender. Case and word order don't matter."
              />
            )}
          </div>

          <div className="space-y-3">
            <SelectField
              label="Execution Mode"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as Rule['execution_mode'])
                setLocal({})
              }}
              error={fieldError('execution_mode')}
            >
              <option value="per_inflow">As money comes in</option>
              <option value="monthly_target">Monthly target</option>
            </SelectField>
            {mode === 'monthly_target' && (
              <TextField
                label="Monthly allocation amount"
                inputMode="decimal"
                leading="₦"
                placeholder="300,000"
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
                error={fieldError('monthly_target_kobo')}
                hint="The rule takes its share from each inflow until it reaches this amount for the month."
              />
            )}
          </div>
        </div>
      )}

      <FormActions actions={actions} busy={save.isPending} pendingNext={save.variables?.next} onNext={submit} />
    </form>
  )
}
