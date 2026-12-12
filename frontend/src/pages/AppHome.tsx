

import { useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../components/ui'
import { Logo } from '../components/Logo'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'

export default function AppHome() {
  const me = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      queryClient.setQueryData(['me'], null)
      navigate('/login', { replace: true })
    },
  })

  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="flex items-center justify-between">
        <Logo />
        <Button variant="secondary" loading={logout.isPending} onClick={() => logout.mutate()}>
          Log out
        </Button>
      </header>
      <h1 className="mt-12 text-3xl font-semibold">Good day, {me.data?.first_name}!</h1>
      <p className="mt-2 text-slate-600">The dashboard comes next. You're signed in.</p>
    </div>
  )
}