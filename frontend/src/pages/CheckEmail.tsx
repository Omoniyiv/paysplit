

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button } from '../components/ui'
import { api } from '../lib/api'

export default function CheckEmailPage() {
  const [params] = useSearchParams()
  const email = params.get('email') ?? ''
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  const resend = useMutation({
    mutationFn: () => api.post('/auth/resend-verification', { email }),
    onSuccess: () => setCooldown(60),
  })

  return (
    <AuthShell title="Check your email" subtitle={email ? `We sent a verification link to ${email}` : undefined}>
      <div className="space-y-5 px-6 pb-8 sm:px-10">
        <p className="text-center text-slate-600">
          Click the link in the email to verify your account. It expires in 30 minutes. Check your spam folder if you can't find it.
        </p>
        {resend.isSuccess && <Alert tone="success">A new link is on its way.</Alert>}
        {resend.isError && <Alert>{resend.error.message}</Alert>}
        <Button
          variant="secondary"
          className="w-full"
          loading={resend.isPending}
          disabled={!email || cooldown > 0}
          onClick={() => resend.mutate()}
        >
          {cooldown > 0 ? `Resend available in ${cooldown}s` : 'Resend verification email'}
        </Button>
        <p className="text-center text-sm text-slate-600">
          Already verified?{' '}
          <Link to="/login" className="font-semibold text-brand-600 underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}