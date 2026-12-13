import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import { DIAL_CODES, joinPhone, splitPhone } from '../lib/phone'
import type { Settings } from '../lib/types'

// Figma "Personal details": first and last name, email (read-only), phone.
// Used on the user's Profile & Setting page and on the admin Settings page.
// phoneOptional: admins may leave the phone empty (users need one for KYC).
export function PersonalDetailsForm({ settings, phoneOptional = false }: { settings: Settings; phoneOptional?: boolean }) {
  const queryClient = useQueryClient()
  const saved = splitPhone(settings.phone)
  const [first, setFirst] = useState(settings.first_name)
  const [last, setLast] = useState(settings.last_name)
  const [code, setCode] = useState(saved.code)
  const [phone, setPhone] = useState(saved.local)
  const phoneId = useId()
  const save = useMutation({
    mutationFn: (body: { first_name: string; last_name: string; phone: string }) => api.put<Settings>('/me/details', body),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings'], data)
      queryClient.invalidateQueries({ queryKey: ['me'] })
    },
  })
  const error = save.error instanceof ApiError ? save.error : null
  const dirty = first !== settings.first_name || last !== settings.last_name || phone !== saved.local || code !== saved.code
  const lockedHint = settings.names_locked ? 'Checked against your ID, so it can’t be changed here.' : undefined

  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutate({ first_name: first, last_name: last, phone: joinPhone(code, phone) })
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="First name"
          autoComplete="given-name"
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          readOnly={settings.names_locked}
          hint={lockedHint}
          error={error?.fields.first_name}
        />
        <TextField
          label="Last name"
          autoComplete="family-name"
          value={last}
          onChange={(e) => setLast(e.target.value)}
          readOnly={settings.names_locked}
          hint={lockedHint}
          error={error?.fields.last_name}
        />
        <TextField label="Email address" type="email" value={settings.email} readOnly hint="Your sign-in email can't be changed." />
        {/* Figma: a country-code picker ("+1 ▾") joined to the number box. */}
        <div>
          <label htmlFor={phoneId} className="mb-1.5 block text-sm font-medium text-slate-700">
            Phone Number
          </label>
          <div className="flex">
            <select
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-label="Country code"
              className={`h-14 rounded-l-xl border border-r-0 bg-white pl-3 pr-2 text-slate-700 outline-none focus:ring-4 ${
                error?.fields.phone ? 'border-red-400 focus:ring-red-100' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100'
              }`}
            >
              {DIAL_CODES.map((d) => (
                <option key={d.code} value={d.code} title={d.country}>
                  +{d.code} {d.short}
                </option>
              ))}
            </select>
            <input
              id={phoneId}
              type="tel"
              autoComplete="tel-national"
              inputMode="tel"
              placeholder={code === '234' ? '803 123 4567' : 'Phone number'}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={error?.fields.phone ? true : undefined}
              aria-describedby={`${phoneId}-message`}
              className={`h-14 w-full min-w-0 rounded-r-xl border bg-white px-4 text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-4 ${
                error?.fields.phone ? 'border-red-400 focus:ring-red-100' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100'
              }`}
            />
          </div>
          <p id={`${phoneId}-message`} className={`mt-1.5 text-sm ${error?.fields.phone ? 'text-red-600' : 'text-slate-500'}`}>
            {error?.fields.phone ?? (phoneOptional ? 'Optional' : 'Your mobile number')}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end gap-3">
        <span role="status" className="text-sm text-green-700">{save.isSuccess && !dirty ? 'Saved' : ''}</span>
        <Button type="submit" loading={save.isPending} disabled={!dirty}>Save changes</Button>
      </div>
    </form>
  )
}
