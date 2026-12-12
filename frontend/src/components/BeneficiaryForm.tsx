import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, SelectField, Spinner, TextField } from './ui'
import { FormActions } from './FormActions'
import { defaultNext, type FormAction } from '../lib/forms'
import { api, ApiError } from '../lib/api'
import { humanize } from '../lib/money'
import type { Bank, Beneficiary } from '../lib/types'

const CATEGORIES = ['family', 'personal', 'rent', 'utilities', 'education', 'bills', 'other']

// "MEKILIUWA SMART CHINONSO" → "Mekiliuwa Smart Chinonso", used as the display name if no nickname is given.
function titleCase(s: string) {
  return s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase())
}

// Figma "Add Recipient/Beneficiary": bank, account number (name checked live), category, narration.
export function BeneficiaryForm({ beneficiaryId, onClose }: { beneficiaryId?: string; onClose: () => void }) {
  const navigate = useNavigate()
  // When editing, fetch the full record: lists only show the masked account number.
  const detail = useQuery({
    queryKey: ['beneficiary', beneficiaryId],
    queryFn: () => api.get<Beneficiary>(`/beneficiaries/${beneficiaryId}`),
    enabled: Boolean(beneficiaryId),
    gcTime: 0,
  })

  return (
    <Modal title={beneficiaryId ? 'Edit Recipient/Beneficiary' : 'Add Recipient/Beneficiary'} onClose={onClose}>
      {beneficiaryId && detail.isPending ? (
        <p className="flex items-center gap-2 text-slate-600" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      ) : detail.isError ? (
        <Alert>{detail.error.message}</Alert>
      ) : (
        <BeneficiaryFields
          initial={detail.data}
          actions={
            beneficiaryId
              ? [
                  { label: 'Cancel', onClick: onClose },
                  { label: 'Save changes', next: 'close' },
                ]
              : [
                  { label: 'Save', variant: 'secondary', next: 'close' },
                  { label: 'Create Rule', next: 'rule' },
                ]
          }
          onSaved={(saved, next) => {
            onClose()
            if (next === 'rule') navigate(`/app/rules?new=beneficiary:${saved.id}`)
          }}
        />
      )}
    </Modal>
  )
}

// The recipient fields on their own, so the setup wizard can use them with its own buttons.
export function BeneficiaryFields({
  initial,
  actions,
  onSaved,
  showNickname = true,
}: {
  initial?: Beneficiary
  actions: FormAction[]
  onSaved: (saved: Beneficiary, next: string) => void
  showNickname?: boolean
}) {
  const queryClient = useQueryClient()
  const banks = useQuery({ queryKey: ['banks'], queryFn: () => api.get<Bank[]>('/banks'), staleTime: Infinity })

  const [bankCode, setBankCode] = useState(initial?.bank_code ?? '')
  const [accountNumber, setAccountNumber] = useState(initial?.account_number ?? '')
  const [category, setCategory] = useState(initial?.category ?? 'family')
  const [narration, setNarration] = useState(initial?.narration ?? '')
  const [nickname, setNickname] = useState(initial?.name ?? '')

  // The name enquiry runs by itself once the bank and all 10 digits are in.
  const ready = bankCode !== '' && /^[0-9]{10}$/.test(accountNumber)
  const lookup = useQuery({
    queryKey: ['resolve', bankCode, accountNumber],
    queryFn: () =>
      api.get<{ account_name: string }>(`/banks/resolve?bank_code=${encodeURIComponent(bankCode)}&account_number=${accountNumber}`),
    enabled: ready,
    retry: false,
    staleTime: 5 * 60_000,
  })
  const verifiedName = ready ? lookup.data?.account_name : undefined
  const lookupError = lookup.error instanceof ApiError ? lookup.error : null

  const save = useMutation({
    mutationFn: ({ body }: { body: object; next: string }) =>
      initial ? api.put<Beneficiary>(`/beneficiaries/${initial.id}`, body) : api.post<Beneficiary>('/beneficiaries', body),
    onSuccess: async (saved, { next }) => {
      await queryClient.invalidateQueries({ queryKey: ['beneficiaries'] })
      queryClient.invalidateQueries({ queryKey: ['beneficiary-summary'] })
      onSaved(saved, next)
    },
  })
  const error = save.error instanceof ApiError ? save.error : null

  function submit(next: string) {
    if (!verifiedName) return
    save.mutate({
      next,
      body: {
        name: nickname.trim() || titleCase(verifiedName),
        category,
        bank_code: bankCode,
        account_number: accountNumber,
        account_name: verifiedName,
        narration: narration.trim() || null,
      },
    })
  }

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        submit(defaultNext(actions))
      }}
      className="space-y-5"
    >
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      {banks.isError && <Alert>{banks.error.message}</Alert>}

      <SelectField label="Bank Name *" value={bankCode} onChange={(e) => setBankCode(e.target.value)} error={error?.fields.bank_code}>
        <option value="">{banks.isPending ? 'Loading banks…' : 'e.g Access Bank'}</option>
        {banks.data?.map((b) => (
          <option key={b.code} value={b.code}>{b.name}</option>
        ))}
      </SelectField>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <TextField
            label="Account Number (10 Digits)"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            placeholder="e.g 1234567898"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
            error={error?.fields.account_number}
          />
          <div aria-live="polite" className="mt-1.5 min-h-5 text-sm">
            {ready && lookup.isFetching && (
              <span className="flex items-center gap-1.5 text-slate-600">
                <Spinner className="text-brand-500" /> Checking name…
              </span>
            )}
            {ready && !lookup.isFetching && verifiedName && (
              <span className="flex items-center gap-1.5 font-medium text-green-700">
                {titleCase(verifiedName)}
                <svg viewBox="0 0 24 24" className="size-4" aria-label="verified">
                  <circle cx="12" cy="12" r="10" className="fill-green-600" />
                  <path d="m8 12 3 3 5-6" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}
            {ready && !lookup.isFetching && lookupError && (
              <span className="text-red-600">
                {lookupError.message}{' '}
                {lookupError.code === 'provider_unavailable' && (
                  <button type="button" onClick={() => lookup.refetch()} className="font-medium underline">Try again</button>
                )}
              </span>
            )}
          </div>
        </div>
        <SelectField label="Select Category" value={category} onChange={(e) => setCategory(e.target.value)} error={error?.fields.category}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{humanize(c)}</option>
          ))}
        </SelectField>
      </div>

      <TextField
        label="Payment Narration / Reference Note (optional)"
        maxLength={50}
        placeholder="e.g., payment for rent"
        value={narration}
        onChange={(e) => setNarration(e.target.value)}
        error={error?.fields.narration}
      />

      {showNickname && (
        <TextField
          label="Nickname (optional)"
          maxLength={80}
          placeholder={verifiedName ? titleCase(verifiedName) : 'e.g. Mama'}
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          error={error?.fields.name}
          hint="What you call them in PaySplit. Leave empty to use the account name."
        />
      )}

      <FormActions
        actions={actions}
        busy={save.isPending}
        pendingNext={save.variables?.next}
        disabled={!verifiedName}
        onNext={submit}
      />
    </form>
  )
}
