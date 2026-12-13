import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button, PasswordField, TextField } from '../components/ui'
import { api, ApiError } from '../lib/api'

// Only allow going back to a page on THIS website, never to an outside address.
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app'
}

// Figma "Welcome back!": email, password, Remember for 30 days, Forgot password.
export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const notice = (location.state as { notice?: string } | null)?.notice

  const login = useMutation({
    mutationFn: () => api.post('/auth/login', { email, password, remember }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      navigate(safeNext(params.get('next')), { replace: true })
    },
  })
  const error = login.error instanceof ApiError ? login.error : null
  const codeLink = `/check-email?email=${encodeURIComponent(email.trim())}`

  return (
    <AuthShell title="Welcome back!" subtitle="Please enter your details, to log in to your account">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          login.mutate()
        }}
      >
        <div className="space-y-5 px-6 pb-6 sm:px-10">
          {notice && !error && <Alert tone="success">{notice}</Alert>}
          {error?.code === 'email_not_verified' ? (
            <Alert tone="info">
              {error.message}{' '}
              <Link to={codeLink} className="font-semibold underline">Enter or resend the code</Link>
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
          <div className="flex items-center justify-between gap-3 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-4 rounded accent-brand-500"
              />
              Remember for 30 days
            </label>
            <Link
              to={`/forgot-password?email=${encodeURIComponent(email.trim())}`}
              className="font-medium text-brand-600 hover:underline"
            >
              Forgot password
            </Link>
          </div>
        </div>
        <div className="border-t border-slate-200 px-6 py-6 sm:px-10">
          <Button type="submit" loading={login.isPending} className="w-full">
            Confirm
          </Button>
          <p className="mt-4 text-center text-sm text-slate-600">
            Don't have an account?{' '}
            <Link to="/signup" className="font-semibold text-brand-600 underline">
              Create One
            </Link>
          </p>
          {/* Not in Figma: added at the owner's request so admins can find their own sign-in page. */}
          <p className="mt-2 text-center text-xs text-slate-500">
            Are you an admin?{' '}
            <Link to="/admin/login" className="font-medium text-brand-600 hover:underline">
              Sign in as admin
            </Link>
          </p>
        </div>
      </form>
    </AuthShell>
  )
}
