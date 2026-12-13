

import { Link, NavLink, Outlet } from 'react-router'
import { Logo } from './Logo'
import { AccountMenu } from './AccountMenu'
import { useMe } from '../lib/auth'
import { useUserNotifications } from '../lib/notifications'
import { NotificationsButton, SearchButton } from './TopBarTools'

const links = [
  { to: '/app', label: 'Dashboard', end: true },
  { to: '/app/transactions', label: 'Transactions' },
  { to: '/app/wallets', label: 'Destination' },
  { to: '/app/rules', label: 'Split Rules' },
]

export function AppLayout() {
  const me = useMe()
  const notes = useUserNotifications()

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
            <SearchButton to="/app/transactions" placeholder="Search transactions" />
            <NotificationsButton notes={notes} />
            {me.data && <AccountMenu user={me.data} />}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}