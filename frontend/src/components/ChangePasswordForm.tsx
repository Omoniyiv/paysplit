import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, PasswordField } from './ui'
import { api, ApiError } from '../lib/api'

// Change password: current, new, confirm. Other devices are signed out by the server.
// Shown in a window on the user's profile, and inline on the admin Settings page (as in Figma).
export function ChangePasswordForm({
  onChanged,
  onCancel,
  inline = false,
}: {
  onChanged?: () => void
  onCancel?: () => void
  inline?: boolean
}) {
  const queryClient = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const change = useMutation({
    mutationFn: () =>
      api.post<{ password_updated_at: string }>('/me/password', {
        current_password: current,
        new_password: next,
        confirm_password: confirm,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      setCurrent('')
      setNext('')
      setConfirm('')
      onChanged?.()
    },
  })
  const error = change.error instanceof ApiError ? change.error : null

  function submit(e: FormEvent) {
    e.preventDefault()
    change.mutate()
  }

  return (
    <form noValidate className="space-y-4" onSubmit={submit}>
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      {inline && change.isSuccess && (
        <Alert tone="success">Password changed. Other devices were signed out, and we've emailed you a confirmation.</Alert>
      )}
      <PasswordField
        label="Current Password"
        placeholder="Enter current password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        error={error?.fields.current_password}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <PasswordField
          label="New Password"
          placeholder="Enter new password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={error?.fields.new_password}
          hint="At least 8 characters, with a letter and a number."
        />
        <PasswordField
          label="Confirm New Password"
          placeholder="Re-enter new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={error?.fields.confirm_password}
        />
      </div>
      <p className="text-sm text-slate-500">Other devices signed in to this account will be signed out.</p>
      {inline ? (
        <Button type="submit" variant="secondary" className="border-brand-500 text-brand-600" loading={change.isPending}>
          Change password
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={change.isPending}>Cancel</Button>
          <Button type="submit" loading={change.isPending}>Change password</Button>
        </div>
      )}
    </form>
  )
}
