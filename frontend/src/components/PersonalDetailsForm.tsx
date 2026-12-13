import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, TextField } from './ui'
import { api, ApiError } from '../lib/api'
import type { Settings } from '../lib/types'

// Figma "Personal details": first and last name, email (read-only), phone.
// Used on the user's Profile & Setting page and on the admin Settings page.
// phoneOptional: admins may leave the phone empty (users need one for KYC).
export function PersonalDetailsForm({ settings, phoneOptional = false }: { settings: Settings; phoneOptional?: boolean }) {
  const queryClient = useQueryClient()
  const localPhone = settings.phone?.replace(/^\+234/, '') ?? ''
  const [first, setFirst] = useState(settings.first_name)
  const [last, setLast] = useState(settings.last_name)
  const [phone, setPhone] = useState(localPhone)
  const save = useMutation({
    mutationFn: (body: { first_name: string; last_name: string; phone: string }) => api.put<Settings>('/me/details', body),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings'], data)
      queryClient.invalidateQueries({ queryKey: ['me'] })
    },
  })
  const error = save.error instanceof ApiError ? save.error : null
  const dirty = first !== settings.first_name || last !== settings.last_name || phone !== localPhone
  const lockedHint = settings.names_locked ? 'Checked against your ID, so it can’t be changed here.' : undefined

  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutate({ first_name: first, last_name: last, phone })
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
        <TextField
          label="Phone Number"
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          leading="+234"
          placeholder="803 123 4567"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={error?.fields.phone}
          hint={phoneOptional ? 'Nigerian mobile number (optional)' : 'Nigerian mobile number'}
        />
      </div>
      <div className="flex items-center justify-end gap-3">
        <span role="status" className="text-sm text-green-700">{save.isSuccess && !dirty ? 'Saved' : ''}</span>
        <Button type="submit" loading={save.isPending} disabled={!dirty}>Save changes</Button>
      </div>
    </form>
  )
}
