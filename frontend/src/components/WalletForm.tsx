import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, SelectField, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { ACCENTS } from '../lib/categories'
import { humanize, koboToInput, parseNaira } from '../lib/money'
import type { Wallet } from '../lib/types'

const CATEGORIES = ['savings', 'emergency', 'rent', 'bills', 'education', 'travel', 'investment', 'other']

// Figma "Create New Wallet": name, category, budget target (or "No targeted amount"), accent colour.
// Two ways to finish: Save, or Create Rule (save, then go straight to making this wallet's split rule).
export function WalletForm({ wallet, onClose }: { wallet?: Wallet; onClose: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [name, setName] = useState(wallet?.name ?? '')
  const [category, setCategory] = useState(wallet?.category ?? 'savings')
  const [noTarget, setNoTarget] = useState(wallet ? wallet.target_kobo === null : false)
  const [target, setTarget] = useState(wallet?.target_kobo ? koboToInput(wallet.target_kobo) : '')
  const [accent, setAccent] = useState(wallet?.accent_color ?? 'green')
  const [localError, setLocalError] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: ({ body }: { body: object; next: 'close' | 'rule' }) =>
      wallet ? api.put<Wallet>(`/wallets/${wallet.id}`, body) : api.post<Wallet>('/wallets', body),
    onSuccess: async (saved, { next }) => {
      await queryClient.invalidateQueries({ queryKey: ['wallets'] })
      queryClient.invalidateQueries({ queryKey: ['wallet-summary'] })
      onClose()
      if (next === 'rule') navigate(`/app/rules?new=wallet:${saved.id}`)
    },
  })
  const error = save.error instanceof ApiError ? save.error : null
  const fieldError = (k: string) => localError[k] ?? error?.fields[k]

  function submit(e: FormEvent, next: 'close' | 'rule') {
    e.preventDefault()
    const errs: Record<string, string> = {}
    let targetKobo: number | null = null
    if (!noTarget) {
      targetKobo = parseNaira(target)
      if (targetKobo === null || targetKobo <= 0) errs.target_kobo = 'Enter an amount like 1,500,000, or tick "No targeted amount".'
    }
    setLocalError(errs)
    if (Object.keys(errs).length > 0) return
    save.mutate({
      next,
      body: {
        name,
        category,
        target_kobo: targetKobo,
        description: wallet?.description ?? null, // not on the Figma form; an existing description is kept
        accent_color: accent,
      },
    })
  }

  return (
    <Modal title={wallet ? 'Edit Wallet' : 'Create New Wallet'} onClose={onClose} busy={save.isPending}>
      <form noValidate onSubmit={(e) => submit(e, 'close')} className="space-y-5">
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Wallet Name *"
            placeholder="e.g Children school fees"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fieldError('name')}
          />
          <SelectField label="Select Category" value={category} onChange={(e) => setCategory(e.target.value)} error={fieldError('category')}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{humanize(c)}</option>
            ))}
          </SelectField>

          <div>
            <TextField
              label="Budget Target Amount (₦)"
              inputMode="decimal"
              placeholder="e.g 1,500,000"
              value={noTarget ? '' : target}
              disabled={noTarget}
              onChange={(e) => {
                setTarget(e.target.value)
                setLocalError({})
              }}
              error={fieldError('target_kobo')}
            />
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={noTarget}
                onChange={(e) => {
                  setNoTarget(e.target.checked)
                  setLocalError({})
                }}
                className="size-4 accent-brand-500"
              />
              No Targeted Amount
            </label>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">Accent Color</legend>
            <div className="flex flex-wrap gap-2">
              {Object.entries(ACCENTS).map(([key, a]) => (
                <label key={key} title={a.label} className="cursor-pointer">
                  <input type="radio" name="accent" value={key} checked={accent === key} onChange={() => setAccent(key)} className="peer sr-only" />
                  <span
                    className={`block size-9 rounded-full ${a.bg} ring-offset-2 peer-checked:ring-2 peer-checked:ring-slate-900 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500`}
                  />
                  <span className="sr-only">{a.label}</span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-slate-500">{ACCENTS[accent]?.label}</p>
            {fieldError('accent_color') && <p className="text-sm text-red-600">{fieldError('accent_color')}</p>}
          </fieldset>
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-5">
          {wallet ? (
            <>
              <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
              <Button type="submit" loading={save.isPending}>Save changes</Button>
            </>
          ) : (
            <>
              <Button type="submit" variant="secondary" loading={save.isPending && save.variables?.next === 'close'} disabled={save.isPending}>
                Save
              </Button>
              <Button type="button" loading={save.isPending && save.variables?.next === 'rule'} disabled={save.isPending} onClick={(e) => submit(e, 'rule')}>
                Create Rule
              </Button>
            </>
          )}
        </div>
      </form>
    </Modal>
  )
}
