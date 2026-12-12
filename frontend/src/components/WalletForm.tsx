

import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, SelectField, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { humanize, koboToInput, parseNaira } from '../lib/money'
import type { Wallet } from '../lib/types'

const CATEGORIES = ['savings', 'emergency', 'rent', 'bills', 'education', 'travel', 'investment', 'other']

export function WalletForm({ wallet, onClose }: { wallet?: Wallet; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(wallet?.name ?? '')
  const [category, setCategory] = useState(wallet?.category ?? 'savings')
  const [target, setTarget] = useState(wallet?.target_kobo ? koboToInput(wallet.target_kobo) : '')
  const [description, setDescription] = useState(wallet?.description ?? '')
  const [targetError, setTargetError] = useState('')

  const save = useMutation({
    mutationFn: (body: object) =>
      wallet ? api.put<Wallet>(`/wallets/${wallet.id}`, body) : api.post<Wallet>('/wallets', body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['wallets'] })
      onClose()
    },
  })
  const error = save.error instanceof ApiError ? save.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    let targetKobo: number | null = null
    if (target.trim() !== '') {
      targetKobo = parseNaira(target)
      if (targetKobo === null || targetKobo <= 0) {
        setTargetError('Enter an amount like 500000 or 500,000.50.')
        return
      }
    }
    setTargetError('')
    save.mutate({ name, category, target_kobo: targetKobo, description: description.trim() || null })
  }

  return (
    <Modal title={wallet ? 'Edit wallet' : 'Create a wallet'} onClose={onClose} busy={save.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <TextField
          label="Wallet name"
          placeholder="e.g. House rent"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error?.fields.name}
        />
        <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} error={error?.fields.category}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{humanize(c)}</option>
          ))}
        </SelectField>
        <TextField
          label="Savings target (optional)"
          inputMode="decimal"
          leading="₦"
          placeholder="500,000"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value)
            setTargetError('')
          }}
          error={targetError || error?.fields.target_kobo}
          hint="Leave empty if this wallet has no target."
        />
        <TextField
          label="Description (optional)"
          maxLength={200}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={error?.fields.description}
        />
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{wallet ? 'Save changes' : 'Create wallet'}</Button>
        </div>
      </form>
    </Modal>
  )
}