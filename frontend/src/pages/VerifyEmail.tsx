
import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Spinner } from '../components/ui'
import { api } from '../lib/api'

export default function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const verify = useMutation({ mutationFn: () => api.post('/auth/verify-email', { token }) })

  // React's development mode runs effects twice on purpose, to catch bugs.
  // A verification link works only once, so this guard makes sure we send it once.
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current || !token) return
    sent.current = true
    verify.mutate()
  }, [token, verify])

  return (
    <AuthShell title="Verify your email">
      <div className="space-y-5 px-6 pb-8 text-center sm:px-10">
        {!token && <Alert>This link is missing its code. Open the link from your email again.</Alert>}
        {verify.isPending && (
          <p className="flex items-center justify-center gap-2 text-slate-600" role="status">
            <Spinner className="text-brand-500" /> Verifying your email…
          </p>
        )}
        {verify.isSuccess && (
          <>
            <Alert tone="success">Your email is verified.</Alert>
            <Link to="/login" className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand-500 font-medium text-white hover:bg-brand-600">
              Continue to sign in
            </Link>
          </>
        )}
        {verify.isError && (
          <>
            <Alert>{verify.error.message}</Alert>
            <p className="text-sm text-slate-600">
              Go to{' '}
              <Link to="/login" className="font-semibold text-brand-600 underline">
                sign in
              </Link>{' '}
              and we'll offer to send you a new link.
            </p>
          </>
        )}
      </div>
    </AuthShell>
  )
}