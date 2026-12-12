import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, SelectField, TextField } from './ui'
import { FormActions } from './FormActions'
import { api, ApiError } from '../lib/api'
import { defaultNext, type FormAction } from '../lib/forms'
import { koboToInput, ordinal, parseNaira } from '../lib/money'
import type { Settings } from '../lib/types'

type Body = { employer: string; expected_salary_kobo: number | null; expected_salary_day: number | null }

// Figma "Salary Income Source": employer, monthly salary, payday.
// Used on Profile & Setting and as step 1 of the setup wizard.
export function SalarySourceFields({
  settings,
  actions,
  onSaved,
  onlyWhenChanged = false,
}: {
  settings: Settings
  actions: FormAction[]
  onSaved?: (next: string) => void
  onlyWhenChanged?: boolean // Profile page: the Save button only works after a change, and says "Saved" after
}) {
  const queryClient = useQueryClient()
  const initialAmount = settings.expected_salary_kobo ? koboToInput(settings.expected_salary_kobo) : ''
  const initialDay = settings.expected_salary_day ? String(settings.expected_salary_day) : ''
  const [employer, setEmployer] = useState(settings.employer ?? '')
  const [amount, setAmount] = useState(initialAmount)
  const [day, setDay] = useState(initialDay)
  const [localError, setLocalError] = useState('')

  const save = useMutation({
    mutationFn: ({ body }: { body: Body; next: string }) => api.put<Settings>('/me/salary-source', body),
    onSuccess: (data, { next }) => {
      queryClient.setQueryData(['settings'], data)
      queryClient.invalidateQueries({ queryKey: ['salary-account'] })
      onSaved?.(next)
    },
  })
  const error = save.error instanceof ApiError ? save.error : null
  const dirty = employer !== (settings.employer ?? '') || amount !== initialAmount || day !== initialDay

  function submit(next: string) {
    let kobo: number | null = null
    if (amount.trim() !== '') {
      kobo = parseNaira(amount)
      if (kobo === null || kobo <= 0) {
        setLocalError('Enter your monthly salary, like 850,000.')
        return
      }
    }
    setLocalError('')
    save.mutate({ next, body: { employer, expected_salary_kobo: kobo, expected_salary_day: day ? Number(day) : null } })
  }

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        submit(defaultNext(actions))
      }}
      className="space-y-4"
    >
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      <TextField
        label="Employer"
        autoComplete="organization"
        placeholder="e.g Talent Nation"
        maxLength={100}
        value={employer}
        onChange={(e) => setEmployer(e.target.value)}
        error={error?.fields.employer}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Monthly Salary Amount"
          inputMode="decimal"
          leading="NGN"
          placeholder="₦850,000"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={localError || error?.fields.expected_salary_kobo}
          hint="Used as the example salary on the Split Rules page."
        />
        <SelectField
          label="Expected Payday Day of Month"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          error={error?.fields.expected_salary_day}
          hint="If the day doesn't exist in a month, we use the last day."
        >
          <option value="">Not set</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{ordinal(d)}</option>
          ))}
        </SelectField>
      </div>
      {onlyWhenChanged && (
        <p role="status" className="min-h-5 text-right text-sm text-green-700">
          {save.isSuccess && !dirty ? 'Saved' : ''}
        </p>
      )}
      <FormActions
        actions={actions}
        busy={save.isPending}
        pendingNext={save.variables?.next}
        disabled={onlyWhenChanged && !dirty}
        onNext={submit}
      />
    </form>
  )
}
