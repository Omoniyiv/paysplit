import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { CodeInput } from '../components/CodeInput'
import { Alert, Button } from '../components/ui'
import { api, ApiError } from '../lib/api'

// Figma "Please check your email": type the 6-digit code. A correct code verifies the email
// and signs you in, then the dashboard shows "Welcome to PaySplit".
export default function CheckEmailPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const email = params.get('email') ?? ''
  const [code, setCode] = useState('')
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  const verify = useMutation({
    mutationFn: () => api.post('/auth/verify-email', { email, code }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      navigate('/app', { replace: true, state: { welcome: true } })
    },
  })
  const resend = useMutation({
    mutationFn: () => api.post('/auth/resend-verification', { email }),
    onSuccess: () => {
      setCooldown(60)
      setCode('')
      verify.reset()
    },
  })
  const error = verify.error instanceof ApiError ? verify.error : null
  const codeError = error?.fields.code

  if (!email) {
    return (
      <AuthShell title="Please check your email">
        <div className="space-y-4 px-6 pb-8 sm:px-10">
          <Alert tone="info">Open this page from the sign-up form, or sign in to get a new code.</Alert>
          <Link to="/login" className="block text-center font-semibold text-brand-600 underline">Sign in</Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Please check your email" subtitle={`We've sent a code to ${email}`}>
      <form
        noValidate
        className="space-y-5 px-6 pb-8 sm:px-10"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.length === 6) verify.mutate()
        }}
      >
        {error && !codeError && <Alert>{error.message}</Alert>}
        <CodeInput value={code} onChange={setCode} invalid={Boolean(codeError)} describedBy="code-help" />
        <p id="code-help" className="text-center text-sm text-slate-600">
          {codeError ? (
            <span className="text-red-600">{codeError} </span>
          ) : null}
          Didn't get a code?{' '}
          <button
            type="button"
            className="font-medium underline disabled:no-underline disabled:opacity-60"
            disabled={cooldown > 0 || resend.isPending}
            onClick={() => resend.mutate()}
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Click to resend'}
          </button>
          .
        </p>
        {resend.isSuccess && cooldown > 0 && <Alert tone="success">A new code is on its way. Check spam too.</Alert>}
        <Button type="submit" className="w-full" loading={verify.isPending} disabled={code.length !== 6}>
          Verify email
        </Button>
      </form>
    </AuthShell>
  )
}
