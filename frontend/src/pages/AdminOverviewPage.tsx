import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { StatCard } from '../components/StatCard'
import { KycBadge } from '../components/KycBadge'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'
import { formatDateTime, formatNaira } from '../lib/money'
import type { AdminOverview } from '../lib/types'

export default function AdminOverviewPage() {
  const me = useMe()
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.get<AdminOverview>('/admin/overview') })

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const o = overview.data
  const rate = o && o.total_users ? Math.round((o.verified_users / o.total_users) * 100) : 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-slate-900">{greeting}, {me.data?.first_name}!</h1>
        <p className="mt-1 text-slate-600">
          {now.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </div>

      {overview.isPending && (
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      )}
      {overview.isError && <Alert>{overview.error.message}</Alert>}

      {o && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Total Users"
              value={String(o.total_users)}
              note={<>Registered · <Link to="/admin/users" className="text-brand-600 underline">Browse all</Link></>}
            />
            <StatCard title="Verified Users" value={String(o.verified_users)} note={`${rate}% verification rate`} />
            <StatCard title="Pending Verification" value={String(o.unverified_users)} note="Not yet identity-verified" />
            <StatCard
              title="Total Salary Paid"
              value={formatNaira(o.total_salary_kobo)}
              note={`Into ${o.paid_users} user${o.paid_users === 1 ? '' : 's'}' salary accounts`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">Recent Users</h2>
                <Link to="/admin/users" className="text-sm font-medium text-brand-600 hover:underline">View full list</Link>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Five most recent sign-ups</caption>
                  <thead className="text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th scope="col" className="py-2 pr-4 font-medium">User</th>
                      <th scope="col" className="py-2 pr-4 font-medium">Joined</th>
                      <th scope="col" className="py-2 font-medium">Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.recent_users.map((u) => (
                      <tr key={u.id} className="border-b border-slate-50">
                        <td className="py-3 pr-4">
                          <Link to={`/admin/users?search=${encodeURIComponent(u.email)}`} className="font-medium text-slate-900 hover:underline">
                            {u.first_name} {u.last_name}
                          </Link>
                          <span className="block text-xs text-slate-500">{u.email}</span>
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(u.created_at)}</td>
                        <td className="py-3"><KycBadge status={u.kyc_status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-semibold text-slate-900">Recent Salary Payments</h2>
              {o.recent_salary_payments.length === 0 ? (
                <p className="mt-4 text-slate-600">No salary payments yet.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Five most recent salary payments</caption>
                    <thead className="text-slate-500">
                      <tr className="border-b border-slate-100">
                        <th scope="col" className="py-2 pr-4 font-medium">User</th>
                        <th scope="col" className="py-2 pr-4 font-medium">Received</th>
                        <th scope="col" className="py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {o.recent_salary_payments.map((p) => (
                        <tr key={p.id} className="border-b border-slate-50">
                          <td className="py-3 pr-4">
                            <span className="font-medium text-slate-900">{p.first_name} {p.last_name}</span>
                            {p.simulated && (
                              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Sandbox</span>
                            )}
                            <span className="block text-xs text-slate-500">{p.email}</span>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(p.received_at)}</td>
                          <td className="py-3 text-right font-medium text-brand-600">{formatNaira(p.amount_kobo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
