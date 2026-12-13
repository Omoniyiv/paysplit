import { useState, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button, PasswordField, TextField } from '../components/ui'
import { api, ApiError } from '../lib/api'

type Form = { first_name: string; last_name: string; email: string; password: string; confirm_password: string }

// The same rules as the backend, checked early so the user gets instant feedback.
// The backend still checks everything: the browser can never be trusted on its own.
function validate(f: Form): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!f.first_name.trim()) errors.first_name = 'First name is required.'
  if (!f.last_name.trim()) errors.last_name = 'Last name is required.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = 'Enter a valid email address.'
  if (f.password.length < 8) errors.password = 'Password must be at least 8 characters.'
  else if (!/[A-Za-z]/.test(f.password) || !/[0-9]/.test(f.password))
    errors.password = 'Password must contain at least one letter and one number.'
  if (f.confirm_password !== f.password) errors.confirm_password = 'Passwords do not match.'
  return errors
}

// Figma "Create an account". Figma's form has no password box; PaySplit keeps one
// because the Login window asks for a password (see BUILD_NOTES, S1).
export default function SignupPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState<Form>({ first_name: '', last_name: '', email: '', password: '', confirm_password: '' })
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({})

  const signup = useMutation({
    mutationFn: () => api.post('/auth/register', form),
    onSuccess: () => navigate(`/check-email?email=${encodeURIComponent(form.email.trim())}`),
  })

  const serverError = signup.error instanceof ApiError ? signup.error : null
  const errors = { ...(serverError?.fields ?? {}), ...clientErrors }
  const set = (key: keyof Form) => (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }))

  return (
    <AuthShell title="Create an account" subtitle="Enter your details to create your account">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          const found = validate(form)
          setClientErrors(found)
          if (Object.keys(found).length === 0) signup.mutate()
        }}
      >
        <div className="space-y-5 px-6 pb-6 sm:px-10">
          {serverError && Object.keys(serverError.fields).length === 0 && <Alert>{serverError.message}</Alert>}
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="First Name" autoComplete="given-name" placeholder="Enter first name"
              value={form.first_name} onChange={set('first_name')} error={errors.first_name} />
            <TextField label="Last Name" autoComplete="family-name" placeholder="Enter last name"
              value={form.last_name} onChange={set('last_name')} error={errors.last_name} />
          </div>
          <TextField label="Email" type="email" autoComplete="email" placeholder="Enter your email"
            value={form.email} onChange={set('email')} error={errors.email} />
          <PasswordField label="Password" autoComplete="new-password" placeholder="Create a password"
            hint="At least 8 characters, with a letter and a number." value={form.password}
            onChange={set('password')} error={errors.password} />
          <PasswordField label="Confirm Password" autoComplete="new-password" placeholder="Repeat your password"
            value={form.confirm_password} onChange={set('confirm_password')} error={errors.confirm_password} />
        </div>
        <div className="border-t border-slate-200 px-6 py-6 sm:px-10">
          <Button type="submit" loading={signup.isPending} className="w-full">Confirm</Button>
          <p className="mt-4 text-center text-sm text-slate-600">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-brand-600 underline">Sign in</Link>
          </p>
        </div>
      </form>

    </AuthShell>
  )
}
