import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { formatNaira, koboToInput, parseNaira } from '../lib/money'
import type { Wallet } from '../lib/types'

// "Money out": move money from a wallet back to the salary account.
export function MoveMoneyDialog({ wallet: w, onClose }: { wallet: Wallet; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [localError, setLocalError] = useState('')
  const [key] = useState(() => crypto.randomUUID()) // the tally stick for this window

  const move = useMutation({
    mutationFn: (kobo: number) =>
      api.post<{ id: string; amount_kobo: number; duplicate: boolean; wallet_balance_kobo: number }>(`/wallets/${w.id}/withdraw`, {
        amount_kobo: kobo,
        idempotency_key: key,
      }),
    onSuccess: () => {
      for (const k of ['wallets', 'wallet-summary', 'salary-account', 'activity', 'insights']) {
        queryClient.invalidateQueries({ queryKey: [k] })
      }
    },
  })
  const error = move.error instanceof ApiError ? move.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const kobo = parseNaira(amount)
    if (kobo === null || kobo <= 0) {
      setLocalError('Enter an amount like 10,000.')
      return
    }
    if (kobo > w.balance_kobo) {
      setLocalError(`This wallet holds ${formatNaira(w.balance_kobo)}.`)
      return
    }
    setLocalError('')
    move.mutate(kobo)
  }

  if (move.data) {
    return (
      <Modal title="Money moved" onClose={onClose}>
        <Alert tone="success">
          {formatNaira(move.data.amount_kobo)} moved from {w.name} to your salary account. {w.name} now holds{' '}
          {formatNaira(move.data.wallet_balance_kobo)}.
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  return (
    <Modal title={`Move money out of ${w.name}`} onClose={onClose} busy={move.isPending}>
      <form noValidate onSubmit={submit} className="space-y-5">
        <p className="text-slate-600">
          The money goes back to your <strong>salary account</strong>, where you can spend it. {w.name} holds{' '}
          <strong>{formatNaira(w.balance_kobo)}</strong>.
        </p>
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <TextField
          label="Amount"
          inputMode="decimal"
          leading="₦"
          placeholder="10,000"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            setLocalError('')
          }}
          error={localError || error?.fields.amount_kobo}
          trailing={
            <button type="button" onClick={() => setAmount(koboToInput(w.balance_kobo))} className="text-sm font-medium text-brand-600 hover:underline">
              All
            </button>
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={move.isPending}>Cancel</Button>
          <Button type="submit" loading={move.isPending}>Move money</Button>
        </div>
      </form>
    </Modal>
  )
}
