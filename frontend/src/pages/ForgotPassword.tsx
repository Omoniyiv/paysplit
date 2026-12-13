import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button, TextField } from '../components/ui'
import { api } from '../lib/api'

// "Forgot password" from the Login window: ask for the email, then go and type the code.
export default function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [local, setLocal] = useState('')
  const send = useMutation({
    mutationFn: () => api.post('/auth/forgot-password', { email }),
    onSuccess: () => navigate(`/reset-password?email=${encodeURIComponent(email.trim())}`),
  })

  return (
    <AuthShell title="Reset your password" subtitle="Enter your email and we'll send you a 6-digit code">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            setLocal('Enter a valid email address.')
            return
          }
          setLocal('')
          send.mutate()
        }}
      >
        <div className="space-y-5 px-6 pb-6 sm:px-10">
          {send.isError && <Alert>{send.error.message}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" placeholder="Enter your email"
            value={email} onChange={(e) => setEmail(e.target.value)} error={local} />
        </div>
        <div className="border-t border-slate-200 px-6 py-6 sm:px-10">
          <Button type="submit" loading={send.isPending} className="w-full">Send code</Button>
          <p className="mt-4 text-center text-sm text-slate-600">
            Remembered it? <Link to="/login" className="font-semibold text-brand-600 underline">Sign in</Link>
          </p>
        </div>
      </form>
    </AuthShell>
  )
}
