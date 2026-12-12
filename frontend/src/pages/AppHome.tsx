import { Link } from 'react-router'
import { useMe } from '../lib/auth'

export default function AppHome() {
  const me = useMe()
  const user = me.data
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold text-slate-900">
        {greeting}, {user?.first_name}!
      </h1>

      {user && user.kyc_status !== 'approved' && (
        <div className="flex flex-col gap-4 rounded-2xl border border-brand-100 bg-brand-50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">Verify your identity</h2>
            <p className="text-sm text-slate-600">
              You can set up wallets and rules now, but money can only move after verification.
            </p>
          </div>
          <Link to="/app/kyc" className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600">
            Start verification
          </Link>
        </div>
      )}

      <p className="text-slate-600">Your salary account and balances will appear here next.</p>
    </div>
  )
}