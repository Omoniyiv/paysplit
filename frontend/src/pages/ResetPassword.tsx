import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { CodeInput } from '../components/CodeInput'
import { Alert, Button, PasswordField } from '../components/ui'
import { api, ApiError } from '../lib/api'

// Second half of "Forgot password": the code from the email, and the new password twice.
export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const email = params.get('email') ?? ''
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const reset = useMutation({
    mutationFn: () =>
      api.post('/auth/reset-password', { email, code, new_password: password, confirm_password: confirm }),
    onSuccess: () =>
      navigate(`/login?email=${encodeURIComponent(email)}`, {
        replace: true,
        state: { notice: 'Your password was reset. Sign in with the new one.' },
      }),
  })
  const resend = useMutation({ mutationFn: () => api.post('/auth/forgot-password', { email }) })
  const error = reset.error instanceof ApiError ? reset.error : null

  return (
    <AuthShell title="Please check your email" subtitle={email ? `We've sent a code to ${email}` : undefined}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          reset.mutate()
        }}
      >
        <div className="space-y-5 px-6 pb-6 sm:px-10">
          {!email && <Alert tone="info">Start from "Forgot password" on the sign-in window.</Alert>}
          {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
          <CodeInput value={code} onChange={setCode} invalid={Boolean(error?.fields.code)} describedBy="reset-code-help" />
          <p id="reset-code-help" className="text-center text-sm text-slate-600">
            {error?.fields.code && <span className="text-red-600">{error.fields.code} </span>}
            Didn't get a code?{' '}
            <button type="button" className="font-medium underline" disabled={resend.isPending || !email} onClick={() => resend.mutate()}>
              {resend.isSuccess ? 'Sent again' : 'Click to resend'}
            </button>
            .
          </p>
          <PasswordField label="New Password" autoComplete="new-password" placeholder="Enter new password"
            hint="At least 8 characters, with a letter and a number." value={password}
            onChange={(e) => setPassword(e.target.value)} error={error?.fields.new_password} />
          <PasswordField label="Confirm New Password" autoComplete="new-password" placeholder="Re-enter new password"
            value={confirm} onChange={(e) => setConfirm(e.target.value)} error={error?.fields.confirm_password} />
        </div>
        <div className="border-t border-slate-200 px-6 py-6 sm:px-10">
          <Button type="submit" loading={reset.isPending} disabled={!email || code.length !== 6} className="w-full">
            Reset password
          </Button>
          <p className="mt-4 text-center text-sm text-slate-600">
            <Link to="/login" className="font-semibold text-brand-600 underline">Back to sign in</Link>
          </p>
        </div>
      </form>
    </AuthShell>
  )
}
