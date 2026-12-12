import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'
import { formatDateTime, formatNaira, humanize } from '../lib/money'
import type { SalaryAccountInfo, SplitList, Wallet } from '../lib/types'
import { Alert, Button, Card, Spinner } from '../components/ui'
import { AccountNumbers, OpenSalaryAccount, SalaryDayCard } from '../components/SalaryWidgets'
import { RunSplitDialog } from '../components/RunSplitDialog'

function Loading() {
  return (
    <p className="flex items-center gap-2 text-slate-500" role="status">
      <Spinner className="text-brand-500" /> Loading…
    </p>
  )
}

export default function AppHome() {
  const me = useMe()
  const user = me.data
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const splits = useQuery({ queryKey: ['splits', 'recent'], queryFn: () => api.get<SplitList>('/splits?limit=5') })
  const [running, setRunning] = useState(false)

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const today = now.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  const account = salary.data?.account ?? null
  const kycApproved = user?.kyc_status === 'approved'
  const walletList = wallets.data ?? []
  const walletTotal = walletList.reduce((sum, w) => sum + w.balance_kobo, 0)

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-3xl bg-ink-900 p-6 text-white sm:flex-row sm:items-end sm:justify-between sm:p-8">
        <div>
          <p className="text-sm text-slate-300">{today}</p>
          <h1 className="mt-1 text-3xl font-semibold">{greeting}, {user?.first_name}!</h1>
        </div>
        {account && (
          <div className="flex gap-3">
            <Link to="/app/rules" className="inline-flex h-12 items-center rounded-xl border border-white/20 px-5 font-medium hover:bg-white/10">
              Manage rules
            </Link>
            <Button onClick={() => setRunning(true)}>Run split now</Button>
          </div>
        )}
      </section>

      {user && !kycApproved && (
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

      {salary.isPending && <Loading />}
      {salary.isError && (
        <div className="space-y-3">
          <Alert>{salary.error.message}</Alert>
          <Button variant="secondary" onClick={() => salary.refetch()}>Try again</Button>
        </div>
      )}
      {salary.data && !account && <OpenSalaryAccount kycApproved={kycApproved} />}
      {salary.data && account && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Unallocated salary">
            <p className="text-3xl font-semibold text-slate-900">{formatNaira(account.balance_kobo)}</p>
            <p className="mt-1 text-sm text-slate-500">Money on your salary account not yet split.</p>
            <AccountNumbers name={account.account_name} accounts={account.bank_accounts ?? []} />
          </Card>

          <Card title="Total in wallets">
            {wallets.isPending ? (
              <Loading />
            ) : wallets.isError ? (
              <Alert>{wallets.error.message}</Alert>
            ) : (
              <>
                <p className="text-3xl font-semibold text-slate-900">{formatNaira(walletTotal)}</p>
                <p className="mt-1 text-sm text-slate-500">
                  Across {walletList.length} wallet{walletList.length === 1 ? '' : 's'}.
                </p>
                <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                  {walletList.slice(0, 4).map((w) => (
                    <li key={w.id} className="flex justify-between text-sm">
                      <span className="text-slate-700">{w.name}</span>
                      <span className="font-medium">{formatNaira(w.balance_kobo)}</span>
                    </li>
                  ))}
                </ul>
                <Link to="/app/wallets" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
                  View wallets
                </Link>
              </>
            )}
          </Card>

          <SalaryDayCard day={salary.data.expected_salary_day} nextDate={salary.data.next_expected_salary_date} />
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Recent splits</h2>
        <div className="mt-4">
          {splits.isPending && <Loading />}
          {splits.isError && <Alert>{splits.error.message}</Alert>}
          {splits.data && splits.data.items.length === 0 && (
            <p className="text-slate-600">No splits yet. When salary arrives, your active rules run automatically.</p>
          )}
          {splits.data && splits.data.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Your five most recent splits</caption>
                <thead className="text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th scope="col" className="py-2 pr-4 font-medium">Date</th>
                    <th scope="col" className="py-2 pr-4 font-medium">How</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Split</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Left on salary</th>
                    <th scope="col" className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {splits.data.items.map((x) => (
                    <tr key={x.id} className="border-b border-slate-50">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Link to={`/app/transactions/${x.id}`} className="font-medium text-brand-600 hover:underline">
                          {formatDateTime(x.created_at)}
                        </Link>
                      </td>
                      <td className="py-3 pr-4">{x.trigger === 'manual' ? 'Run now' : 'Automatic'}</td>
                      <td className="py-3 pr-4 text-right font-medium">{formatNaira(x.allocated_kobo)}</td>
                      <td className="py-3 pr-4 text-right">{formatNaira(x.remaining_kobo)}</td>
                      <td className="py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {humanize(x.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {running && <RunSplitDialog onClose={() => setRunning(false)} />}
    </div>
  )
}