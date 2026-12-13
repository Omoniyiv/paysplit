import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Logo } from '../components/Logo'
import { Alert, Button, PasswordField, TextField } from '../components/ui'
import { api, ApiError } from '../lib/api'
import type { User } from '../lib/types'

export default function AdminLoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)

  const login = useMutation({
    mutationFn: async () => {
      await api.post('/auth/login', { email, password, remember })
      const me = await api.get<User>('/me')
      if (me.role !== 'admin') {
        // Don't leave a normal user signed in through the admin door.
        await api.post('/auth/logout')
        queryClient.clear()
        throw new ApiError(403, 'not_admin', "This account doesn't have admin access. Use the regular sign-in page instead.")
      }
      return me
    },
    onSuccess: (me) => {
      queryClient.setQueryData(['me'], me)
      const next = params.get('next')
      navigate(next && next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin', { replace: true })
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    login.mutate()
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-slate-200 px-6 py-4">
        <Logo />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <form noValidate onSubmit={submit} className="w-full max-w-md space-y-5">
          <div className="text-center">
            <h1 className="text-3xl font-semibold text-slate-900">Welcome back!</h1>
            <p className="mt-2 text-slate-600">Admin sign-in. Please enter your details.</p>
          </div>
          {login.isError && <Alert>{login.error.message}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex items-center justify-between gap-3 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 rounded accent-brand-500" />
              Remember for 30 days
            </label>
            <Link to={`/forgot-password?email=${encodeURIComponent(email.trim())}`} className="font-medium text-brand-600 hover:underline">
              Forgot password
            </Link>
          </div>
          <Button type="submit" loading={login.isPending} className="w-full">Confirm</Button>
        </form>
      </main>
      <footer className="flex flex-wrap gap-x-4 border-t border-slate-200 px-6 py-4 text-sm text-slate-500">
        <span>PaySplit {new Date().getFullYear()}</span>
        <Link to="/terms" className="hover:text-slate-800 hover:underline">Terms of use</Link>
        <Link to="/privacy" className="hover:text-slate-800 hover:underline">Privacy Policy</Link>
      </footer>
    </div>
  )
}
