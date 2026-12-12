

import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Logo } from './Logo'
import { Button } from './ui'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'

const links = [
  { to: '/app', label: 'Dashboard', end: true },
  { to: '/app/transactions', label: 'Transactions' },
  { to: '/app/wallets', label: 'My Wallet' },
  { to: '/app/rules', label: 'Split Rules' },
]

export function AppLayout() {
  const me = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      queryClient.clear()
      navigate('/login', { replace: true })
    },
  })
  const firstName = me.data?.first_name ?? ''

  return (
    <div className="min-h-screen bg-slate-50">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link to="/app" aria-label="PaySplit dashboard">
            <Logo />
          </Link>
          <nav aria-label="Main" className="flex flex-1 justify-center gap-1 overflow-x-auto">
            {(me.data?.role === 'admin' ? [...links, { to: '/app/admin', label: 'Admin', end: false }] : links).map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `whitespace-nowrap border-b-2 px-3 py-5 text-sm font-medium transition ${
                    isActive ? 'border-brand-500 text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5 text-sm sm:inline-flex">
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700">
                {firstName.charAt(0).toUpperCase()}
              </span>
              {firstName}
            </span>
            <Button variant="secondary" className="h-10" loading={logout.isPending} onClick={() => logout.mutate()}>
              Log out
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}