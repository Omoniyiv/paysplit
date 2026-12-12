

import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button, PasswordField, TextField } from '../components/ui'
import { api, ApiError } from '../lib/api'

// Only allow going back to a page on THIS website, never to an outside address.
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app'
}

export default function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const login = useMutation({
    mutationFn: () => api.post('/auth/login', { email, password }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      navigate(safeNext(params.get('next')), { replace: true })
    },
  })
  const resend = useMutation({ mutationFn: () => api.post('/auth/resend-verification', { email }) })

  const error = login.error instanceof ApiError ? login.error : null

  return (
    <AuthShell title="Welcome back!" subtitle="Please enter your details to log in to your account">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          login.mutate()
        }}
      >
        <div className="space-y-5 px-6 pb-6 sm:px-10">
          {error?.code === 'email_not_verified' ? (
            <Alert tone="info">
              {error.message}{' '}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => resend.mutate()}
                disabled={resend.isPending || resend.isSuccess}
              >
                {resend.isSuccess ? 'New link sent. Check your inbox.' : 'Send a new link'}
              </button>
            </Alert>
          ) : error ? (
            <Alert>{error.message}</Alert>
          ) : null}

          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="Enter your email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="border-t border-slate-200 px-6 py-6 sm:px-10">
          <Button type="submit" loading={login.isPending} className="w-full">
            Confirm
          </Button>
          <p className="mt-4 text-center text-sm text-slate-600">
            Don't have an account?{' '}
            <Link to="/signup" className="font-semibold text-brand-600 underline">
              Create one
            </Link>
          </p>
        </div>
      </form>
    </AuthShell>
  )
}