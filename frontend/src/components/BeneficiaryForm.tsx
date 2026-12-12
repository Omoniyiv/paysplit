



import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, SelectField, Spinner, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { humanize } from '../lib/money'
import type { Bank, Beneficiary } from '../lib/types'

const CATEGORIES = ['family', 'personal', 'rent', 'utilities', 'education', 'bills', 'other']

export function BeneficiaryForm({ beneficiaryId, onClose }: { beneficiaryId?: string; onClose: () => void }) {
  // When editing, fetch the full record: lists only show the masked account number.
  const detail = useQuery({
    queryKey: ['beneficiary', beneficiaryId],
    queryFn: () => api.get<Beneficiary>(`/beneficiaries/${beneficiaryId}`),
    enabled: Boolean(beneficiaryId),
    gcTime: 0,
  })

  return (
    <Modal title={beneficiaryId ? 'Edit beneficiary' : 'Add a beneficiary'} onClose={onClose}>
      {beneficiaryId && detail.isPending ? (
        <p className="flex items-center gap-2 text-slate-600" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      ) : detail.isError ? (
        <Alert>{detail.error.message}</Alert>
      ) : (
        <Fields initial={detail.data} onClose={onClose} />
      )}
    </Modal>
  )
}

function Fields({ initial, onClose }: { initial?: Beneficiary; onClose: () => void }) {
  const queryClient = useQueryClient()
  const banks = useQuery({ queryKey: ['banks'], queryFn: () => api.get<Bank[]>('/banks'), staleTime: Infinity })

  const [name, setName] = useState(initial?.name ?? '')
  const [category, setCategory] = useState(initial?.category ?? 'family')
  const [bankCode, setBankCode] = useState(initial?.bank_code ?? '')
  const [accountNumber, setAccountNumber] = useState(initial?.account_number ?? '')
  const [narration, setNarration] = useState(initial?.narration ?? '')

  // The name enquiry runs by itself once the bank and all 10 digits are in.
  const ready = bankCode !== '' && /^[0-9]{10}$/.test(accountNumber)
  const lookup = useQuery({
    queryKey: ['resolve', bankCode, accountNumber],
    queryFn: () =>
      api.get<{ account_name: string }>(
        `/banks/resolve?bank_code=${encodeURIComponent(bankCode)}&account_number=${accountNumber}`,
      ),
    enabled: ready,
    retry: false,
    staleTime: 5 * 60_000,
  })
  const verifiedName = ready ? lookup.data?.account_name : undefined
  const lookupError = lookup.error instanceof ApiError ? lookup.error : null

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name,
        category,
        bank_code: bankCode,
        account_number: accountNumber,
        account_name: verifiedName,
        narration: narration.trim() || null,
      }
      return initial ? api.put(`/beneficiaries/${initial.id}`, body) : api.post('/beneficiaries', body)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['beneficiaries'] })
      onClose()
    },
  })
  const error = save.error instanceof ApiError ? save.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (verifiedName) save.mutate()
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      {banks.isError && <Alert>{banks.error.message}</Alert>}

      <TextField
        label="What do you call them?"
        placeholder="e.g. Mama"
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error?.fields.name}
      />
      <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} error={error?.fields.category}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>{humanize(c)}</option>
        ))}
      </SelectField>
      <SelectField label="Bank" value={bankCode} onChange={(e) => setBankCode(e.target.value)} error={error?.fields.bank_code}>
        <option value="">{banks.isPending ? 'Loading banks…' : 'Choose a bank'}</option>
        {banks.data?.map((b) => (
          <option key={b.code} value={b.code}>{b.name}</option>
        ))}
      </SelectField>
      <TextField
        label="Account number"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        placeholder="10 digits"
        value={accountNumber}
        onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
        error={error?.fields.account_number}
      />

      <div aria-live="polite" className="text-sm">
        {!ready && <p className="text-slate-500">Choose a bank and enter the 10-digit number. We'll confirm the account name.</p>}
        {ready && lookup.isFetching && (
          <p className="flex items-center gap-2 text-slate-600">
            <Spinner className="text-brand-500" /> Checking the account name…
          </p>
        )}
        {ready && !lookup.isFetching && verifiedName && (
          <p className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 font-medium text-green-800">✓ {verifiedName}</p>
        )}
        {ready && !lookup.isFetching && lookupError && (
          <p className="text-red-600">
            {lookupError.message}{' '}
            {lookupError.code === 'provider_unavailable' && (
              <button type="button" onClick={() => lookup.refetch()} className="font-medium underline">Try again</button>
            )}
          </p>
        )}
      </div>

      <TextField
        label="Narration (optional)"
        maxLength={50}
        placeholder="e.g. Monthly upkeep"
        value={narration}
        onChange={(e) => setNarration(e.target.value)}
        error={error?.fields.narration}
        hint="Shows on their bank statement."
      />

      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" loading={save.isPending} disabled={!verifiedName}>
          {initial ? 'Save changes' : 'Add beneficiary'}
        </Button>
      </div>
    </form>
  )
}