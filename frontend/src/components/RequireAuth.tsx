

import { Navigate, Outlet, useLocation } from 'react-router'
import { useMe } from '../lib/auth'
import { Alert, Button, FullPageSpinner } from './ui'

export function RequireAuth() {
  const me = useMe()
  const location = useLocation()

  if (me.isPending) return <FullPageSpinner />
  if (me.isError) {
    return (
      <div className="mx-auto mt-24 max-w-md space-y-4 p-4">
        <Alert>{me.error.message}</Alert>
        <Button onClick={() => me.refetch()}>Try again</Button>
      </div>
    )
  }
  if (!me.data) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }
  return <Outlet />
}