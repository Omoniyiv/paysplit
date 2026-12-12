import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { useMe } from '../lib/auth'
import { FullPageSpinner } from './ui'

// The gatekeeper for /admin pages. The server checks again on every request; this only keeps the screens tidy.
export function RequireAdmin() {
  const me = useMe()
  const location = useLocation()

  if (me.isPending) return <FullPageSpinner />
  if (!me.data) return <Navigate to={`/admin/login?next=${encodeURIComponent(location.pathname)}`} replace />
  if (me.data.role !== 'admin') {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Admins only</h1>
          <p className="mt-2 text-slate-600">This account doesn't have admin access.</p>
          <Link to="/app" className="mt-4 inline-block font-medium text-brand-600 underline">Go to my dashboard</Link>
        </div>
      </div>
    )
  }
  return <Outlet />
}
