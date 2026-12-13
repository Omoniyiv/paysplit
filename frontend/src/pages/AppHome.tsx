import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMe } from '../lib/auth'
import { api } from '../lib/api'
import { walletStyle } from '../lib/categories'
import { formatDay, formatNaira, humanize } from '../lib/money'
import type { Insights, SalaryAccountInfo, User, Wallet } from '../lib/types'
import { Alert, Button, Spinner } from '../components/ui'
import { Modal } from '../components/Modal'
import { OpenSalaryAccount } from '../components/SalaryWidgets'
import { RunSplitDialog } from '../components/RunSplitDialog'
import { AccountDetails } from '../components/AccountMenu'
import { ActivityTable } from '../components/ActivityTable'
import { CashFlowChart } from '../components/charts/CashFlowChart'
import { PartitionRing } from '../components/charts/PartitionRing'
import { SetupWizard } from '../components/SetupWizard'
import { rememberSetupDismissed, setupDismissed } from '../lib/setup'

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// A small summary card from the Figma dashboard: title with an arrow link, a big number, a note.
function DashCard({ title, to, linkLabel, children }: { title: string; to?: string; linkLabel?: string; children: ReactNode }) {
  return (
    <section className="flex min-h-36 flex-col rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-slate-700">{title}</h2>
        {to && (
          <Link to={to} aria-label={linkLabel ?? title} className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900">
            <Chevron />
          </Link>
        )}
      </div>
      <div className="mt-auto pt-4">{children}</div>
    </section>
  )
}

// The hero's notification card always shows the user's single most useful next step.
function nextStep(user: User, hasAccount: boolean, activeRules: number, info?: SalaryAccountInfo) {
  if (user.kyc_status !== 'approved')
    return { text: 'Welcome to PaySplit. Your next step is to verify your identity so money can move.', to: '/app/kyc', cta: 'Verify now' }
  if (!hasAccount)
    return { text: 'Open your salary account to get the account number you give your employer.', to: '#salary-account', cta: 'Open account' }
  if (activeRules === 0)
    return { text: 'Create and activate a split rule so each salary is shared automatically.', to: '/app/rules', cta: 'Add a rule' }
  if (!info?.next_expected_salary_date)
    return { text: 'Tell us your payday so we can show when your next split will run.', to: '#next-split', cta: 'Set payday' }
  return {
    text: `Your next salary is expected on ${formatDay(info.next_expected_salary_date)}. ${activeRules} active rule${activeRules === 1 ? '' : 's'} will run automatically.`,
    to: '/app/rules',
    cta: 'View rules',
  }
}

export default function AppHome() {
  const me = useMe()
  const user = me.data
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const insights = useQuery({ queryKey: ['insights'], queryFn: () => api.get<Insights>('/insights?months=9') })
  const [running, setRunning] = useState(false)
  const [showBalance, setShowBalance] = useState(true)
  const [dialog, setDialog] = useState<'details' | 'payday' | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [setupClosed, setSetupClosed] = useState(() => setupDismissed(user?.id))

  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const today = now.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  const account = salary.data?.account ?? null
  const kycApproved = user?.kyc_status === 'approved'
  const walletList = wallets.data ?? []
  const walletTotal = walletList.reduce((sum, w) => sum + w.balance_kobo, 0)
  const months = insights.data?.months ?? []
  const thisMonth = months[months.length - 1]
  const lastMonth = months[months.length - 2]
  const splitThisMonth = thisMonth ? thisMonth.to_wallets_kobo + thisMonth.to_beneficiaries_kobo : 0
  const splitLastMonth = lastMonth ? lastMonth.to_wallets_kobo + lastMonth.to_beneficiaries_kobo : 0
  const change = splitLastMonth > 0 ? Math.round(((splitThisMonth - splitLastMonth) / splitLastMonth) * 100) : null
  const activeRules = insights.data?.active_rules ?? 0
  const balance = account?.balance_kobo ?? 0
  const firstNumber = account?.bank_accounts?.[0]
  const step = user ? nextStep(user, Boolean(account), activeRules, salary.data) : null

  // Setup Checklist (Figma): offered once identity is verified, the salary account is open
  // and no rule is active yet. It opens by itself the first time; after that, from the banner.
  const needsSetup = kycApproved && Boolean(account) && insights.isSuccess && activeRules === 0
  const showSetup = setupOpen || (needsSetup && !setupClosed)
  function closeSetup() {
    setSetupOpen(false)
    setSetupClosed(true)
    rememberSetupDismissed(user?.id)
  }

  const fundStatus = !account
    ? { label: 'No account', cls: 'bg-slate-100 text-slate-600' }
    : activeRules === 0
      ? { label: 'No active rules', cls: 'bg-amber-50 text-amber-800' }
      : balance > 0
        ? { label: 'Funds ready', cls: 'bg-green-50 text-green-700' }
        : { label: 'Awaiting salary', cls: 'bg-red-50 text-red-700' }

  return (
    <div className="space-y-6">
      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden rounded-3xl bg-ink-900 bg-[radial-gradient(circle_at_70%_20%,rgba(51,166,245,0.35),transparent_55%)] p-6 text-white sm:p-8">
        <div className="grid gap-6 lg:grid-cols-[1fr_auto_auto] lg:items-end">
          <div>
            <h1 className="text-3xl font-semibold sm:text-4xl">
              {greeting}, {user?.first_name}!
            </h1>
            <p className="mt-2 text-sm text-slate-300">{today}</p>
          </div>

          {step && (
            <div className="max-w-sm rounded-2xl border border-white/10 bg-white/10 p-5 backdrop-blur" role="status">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" strokeLinecap="round" />
                  </svg>
                  Notification
                </span>
                {step.to.startsWith('#') ? (
                  <a href={step.to} className="text-brand-100 hover:underline">{step.cta}</a>
                ) : (
                  <Link to={step.to} className="text-brand-100 hover:underline">{step.cta}</Link>
                )}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-100">{step.text}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-3 lg:justify-end">
            <a
              href="/api/activity/export"
              download
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/20 px-4 font-medium hover:bg-white/10"
            >
              Export
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
            <Link to="/app/analytics" className="inline-flex h-12 items-center rounded-xl border border-white/20 px-4 font-medium hover:bg-white/10">
              Analytics
            </Link>
            <Link to="/app/wallets?create=1" className="inline-flex h-12 items-center rounded-xl border border-white/20 px-4 font-medium hover:bg-white/10">
              + Create Wallet
            </Link>
            {account && <Button onClick={() => setRunning(true)}>Run split now</Button>}
          </div>
        </div>
      </section>

      {/* ---------- Onboarding banner ---------- */}
      {user && (!kycApproved || (salary.data && !account)) && (
        <div className="flex flex-col gap-4 rounded-2xl border border-brand-100 bg-brand-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-brand-700">Complete Onboarding</h2>
            <p className="text-sm text-slate-600">
              Verify your account to unlock splitting and get a dedicated salary account number.
            </p>
          </div>
          {!kycApproved ? (
            <Link to="/app/kyc" className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600">
              Complete Onboarding →
            </Link>
          ) : (
            <a href="#salary-account" className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600">
              Open salary account →
            </a>
          )}
        </div>
      )}

      {needsSetup && !showSetup && (
        <div className="flex flex-col gap-4 rounded-2xl border border-brand-100 bg-brand-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-brand-700">Configure your Salary Partitions</h2>
            <p className="text-sm text-slate-600">
              4 quick steps: your salary, a wallet, a recipient and your first split rule.
            </p>
          </div>
          <Button onClick={() => setSetupOpen(true)}>Start setup →</Button>
        </div>
      )}
      {showSetup && <SetupWizard onClose={closeSetup} />}

      {/* ---------- Balance and summary cards ---------- */}
      {salary.isPending && (
        <p className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      )}
      {salary.isError && <Alert>{salary.error.message}</Alert>}
      {salary.data && !account && (
        <div id="salary-account">
          <OpenSalaryAccount kycApproved={kycApproved} />
        </div>
      )}
      {salary.data && (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr_1fr_1fr]">
          <section className="flex flex-col justify-end p-1" id={account ? 'salary-account' : undefined}>
            <h2 className="text-sm font-medium text-slate-600">Salary Account Balance</h2>
            <div className="mt-2 flex items-center gap-3">
              <p className="text-4xl font-semibold text-slate-900" aria-live="polite">
                {showBalance ? formatNaira(balance) : '₦ • • • • • •'}
              </p>
              <button
                type="button"
                onClick={() => setShowBalance((v) => !v)}
                aria-pressed={!showBalance}
                aria-label={showBalance ? 'Hide balance' : 'Show balance'}
                className="rounded-md p-1 text-slate-500 hover:text-slate-900"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                  {!showBalance && <path d="M4 4l16 16" />}
                </svg>
              </button>
            </div>
            {account && (
              <p className="mt-2 text-sm text-slate-600">
                {firstNumber ? `*****${firstNumber.account_number.slice(-4)}` : ''} {account.account_name}{' '}
                <button type="button" onClick={() => setDialog('details')} className="font-medium text-brand-600 hover:underline">
                  View Account Details
                </button>
              </p>
            )}
          </section>

          <DashCard title="Split Allocation" to="/app/rules" linkLabel="Go to split rules">
            <p className="text-2xl font-semibold text-slate-900">{formatNaira(splitThisMonth)}</p>
            <p className="mt-1 flex items-center justify-between text-sm text-slate-500">
              <span>{activeRules > 0 ? `${activeRules} active rule${activeRules === 1 ? '' : 's'}` : 'No active rules'}</span>
              {change !== null && (
                <span className={change >= 0 ? 'text-green-600' : 'text-red-600'}>
                  {change >= 0 ? '↑' : '↓'} {Math.abs(change)}%
                </span>
              )}
            </p>
          </DashCard>

          <DashCard title="Total in Wallets" to="/app/wallets" linkLabel="Go to my wallets">
            <p className="text-2xl font-semibold text-slate-900">{formatNaira(walletTotal)}</p>
            <p className="mt-1 text-sm text-slate-500">
              {walletList.length > 0 ? `${walletList.length} active wallet${walletList.length === 1 ? '' : 's'}` : 'No wallet created'}
            </p>
          </DashCard>

          <section id="next-split">
            <DashCard title="Expected Next Split Run">
              <p className="text-2xl font-semibold text-slate-900">
                {salary.data.next_expected_salary_date ? formatDay(salary.data.next_expected_salary_date) : '—'}
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-500">
                <button type="button" onClick={() => setDialog('payday')} className="font-medium text-brand-600 hover:underline">
                  {salary.data.expected_salary_day ? 'Change payday' : 'Set payday'}
                </button>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${fundStatus.cls}`}>{fundStatus.label}</span>
              </div>
            </DashCard>
          </section>
        </div>
      )}

      {/* ---------- Chart and partition ---------- */}
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium text-slate-700">Salary Allocation & Split Cash Flow</h2>
              <p className="mt-1 text-3xl font-semibold text-slate-900">
                {formatNaira(splitThisMonth)}
                {change !== null && (
                  <span className={`ml-2 align-middle text-xs font-medium ${change >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {change >= 0 ? '+' : ''}
                    {change}% <span className="text-slate-500">from last month</span>
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand-500" aria-hidden="true" /> Wallets</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ink-900" aria-hidden="true" /> Beneficiaries</span>
              <span className="rounded-lg border border-slate-200 px-2.5 py-1">Last 9 months</span>
            </div>
          </div>
          <div className="mt-4">
            {insights.isPending && <p className="py-16 text-center text-slate-500">Loading chart…</p>}
            {insights.isError && <Alert>{insights.error.message}</Alert>}
            {insights.data && <CashFlowChart months={months} />}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-slate-700">Salary Partition</h2>
            <Link to="/app/rules" className="text-sm font-medium text-brand-600 hover:underline">See rules</Link>
          </div>
          <p className="mt-1 text-xs text-slate-500">This month, plus what's still on your salary account.</p>
          <div className="mt-4">
            <PartitionRing
              walletsKobo={thisMonth?.to_wallets_kobo ?? 0}
              beneficiariesKobo={thisMonth?.to_beneficiaries_kobo ?? 0}
              remainingKobo={balance}
            />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <Link to="/app/wallets" className="border-l-4 border-brand-500 pl-3 hover:bg-slate-50">
              <p className="font-semibold text-slate-900">{formatNaira(thisMonth?.to_wallets_kobo ?? 0)}</p>
              <p className="text-xs text-slate-500">Wallets</p>
            </Link>
            <Link to="/app/transactions" className="border-l-4 border-ink-900 pl-3 hover:bg-slate-50">
              <p className="font-semibold text-slate-900">{formatNaira(thisMonth?.to_beneficiaries_kobo ?? 0)}</p>
              <p className="text-xs text-slate-500">Beneficiaries</p>
            </Link>
          </div>
        </section>
      </div>

      {/* ---------- Activity and wallets ---------- */}
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <ActivityTable
          title="Recent Activity & Splits"
          pageSize={6}
          compact
          footer={
            <Link to="/app/transactions" className="font-medium text-brand-600 hover:underline">
              View all transactions →
            </Link>
          }
        />

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Wallets</h2>
            <Link to="/app/wallets" aria-label="Go to my wallets" className="rounded-md p-1 text-slate-500 hover:bg-slate-50 hover:text-slate-900">
              <Chevron />
            </Link>
          </div>
          {wallets.isPending && <p className="mt-4 text-slate-500">Loading…</p>}
          {wallets.data && walletList.length === 0 && (
            <div className="py-10 text-center">
              <p className="font-semibold text-slate-900">No wallet yet</p>
              <p className="text-sm text-slate-500">You have no wallet to display yet.</p>
              <Link to="/app/wallets?create=1" className="mt-3 inline-block rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
                Create Wallet
              </Link>
            </div>
          )}
          <ul className="mt-4 space-y-3">
            {walletList.slice(0, 5).map((w) => {
              const style = walletStyle(w)
              const pct = w.target_kobo ? Math.min(100, Math.round((w.balance_kobo / w.target_kobo) * 100)) : null
              return (
                <li key={w.id} className={`rounded-xl p-3 ${style.soft}`}>
                  <div className="flex items-center gap-3">
                    <span className={`grid size-9 place-items-center rounded-lg text-sm font-semibold text-white ${style.bg}`} aria-hidden="true">
                      {w.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900">{w.name}</p>
                      <p className="text-xs text-slate-500">{humanize(w.category)}</p>
                    </div>
                    <p className="font-semibold text-slate-900">{formatNaira(w.balance_kobo)}</p>
                  </div>
                  {pct !== null && (
                    <div
                      className="mt-2 h-1.5 rounded-full bg-white"
                      role="progressbar"
                      aria-label={`${w.name}: ${pct}% of target`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div className={`h-1.5 rounded-full ${style.bg}`} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      {running && <RunSplitDialog onClose={() => setRunning(false)} />}
      {dialog === 'details' && user && <AccountDetails user={user} onClose={() => setDialog(null)} />}
      {dialog === 'payday' && salary.data && (
        <PaydayDialog day={salary.data.expected_salary_day} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}

function PaydayDialog({ day, onClose }: { day: number | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [value, setValue] = useState(String(day ?? 25))
  const save = useMutation({
    mutationFn: () =>
      api.put<{ expected_salary_day: number; next_expected_salary_date: string }>('/me/salary-day', {
        expected_salary_day: Number(value),
      }),
    onSuccess: (d) => {
      queryClient.setQueryData<SalaryAccountInfo>(['salary-account'], (old) => (old ? { ...old, ...d } : old))
      onClose()
    },
  })
  return (
    <Modal title="Your payday" onClose={onClose} busy={save.isPending}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
        className="space-y-4"
      >
        <label htmlFor="payday" className="block text-sm font-medium text-slate-700">Which day of the month are you usually paid?</label>
        <select
          id="payday"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
        >
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>Day {d}</option>
          ))}
        </select>
        <p className="text-xs text-slate-500">If a month is shorter, we use its last day.</p>
        {save.isError && <Alert>{save.error.message}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  )
}
