import { Link, NavLink, Outlet } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Logo } from './Logo'
import { Avatar } from './Avatar'
import { NotificationsButton, SearchButton } from './TopBarTools'
import type { AdminOverview, AdminTransfer } from '../lib/types'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'

const links = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/users', label: 'Manage Users', end: false },
  { to: '/admin/transfers', label: 'Transfers', end: false },
  { to: '/admin/settings', label: 'Settings', end: false },
]

// Figma admin top bar: logo, Overview / Manage Users / Settings (+ Transfers, kept on purpose),
// then search, bell and the admin's name. Signing out is on the Settings page (Figma "Sign Out").
export function AdminLayout() {
  const me = useMe()
  const firstName = me.data?.first_name ?? ''

  // The admin's bell: people waiting for identity verification, and bank transfers waiting for approval.
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.get<AdminOverview>('/admin/overview') })
  const waiting = useQuery({
    queryKey: ['admin-transfers', 'awaiting_authorization'],
    queryFn: () => api.get<AdminTransfer[]>('/admin/transfers?status=awaiting_authorization'),
  })
  const unverified = overview.data?.unverified_users ?? 0
  const toApprove = waiting.data?.length ?? 0
  const notes = [
    ...(unverified > 0
      ? [{ text: `${unverified} user${unverified === 1 ? ' is' : 's are'} not identity-verified yet.`, to: '/admin/users' }]
      : []),
    ...(toApprove > 0
      ? [{ text: `${toApprove} bank transfer${toApprove === 1 ? ' is' : 's are'} waiting for approval.`, to: '/admin/transfers' }]
      : []),
  ]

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
          <Link to="/admin" aria-label="PaySplit admin overview" className="flex items-center gap-2">
            <Logo />
          </Link>
          <nav aria-label="Admin" className="flex flex-1 justify-center gap-1 overflow-x-auto">
            {links.map((l) => (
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
            <SearchButton to="/admin/users" placeholder="Search users by name or email" />
            <NotificationsButton notes={notes} />
            <Link
              to="/admin/settings"
              className="hidden items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50 md:inline-flex"
            >
              <Avatar firstName={firstName || '?'} photoVersion={me.data?.photo_version} />
              {firstName}
              <span className="sr-only">: settings</span>
            </Link>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}
