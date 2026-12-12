import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, PasswordField, SelectField, Spinner, TextField } from '../components/ui'
import { Modal } from '../components/Modal'
import { Avatar } from '../components/Avatar'
import { CopyButton } from '../components/CopyButton'
import { CategoryIcon } from '../components/CategoryIcon'
import { api, ApiError } from '../lib/api'
import { useMe } from '../lib/auth'
import { walletStyle } from '../lib/categories'
import { formatNaira, humanize, koboToInput, parseNaira } from '../lib/money'
import { shrinkPhoto } from '../lib/photo'
import type { NotificationPrefs, SalaryAccountInfo, Settings, User, Wallet } from '../lib/types'

// Figma "Profile & Setting".
// Left: who you are (photo, tier, IDs), your salary account, your wallets, support.
// Right: forms to change personal details, salary source, email notifications and password.

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL as string | undefined

export default function ProfilePage() {
  const me = useMe()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/me/settings') })

  if (settings.isPending || !me.data) {
    return (
      <div className="flex justify-center py-20" role="status">
        <Spinner />
        <span className="sr-only">Loading your profile…</span>
      </div>
    )
  }
  if (settings.isError) return <Alert>{settings.error.message}</Alert>
  const s = settings.data

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Profile &amp; Setting</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Profile &amp; Setting
        </nav>
      </div>

      <div className="grid gap-4 rounded-3xl border border-slate-200 bg-white p-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <div className="space-y-4">
          <ProfileCard user={me.data} settings={s} />
          <AccountDetailsCard />
          <WalletsCard />
          <HelpCard />
        </div>

        <div className="space-y-1 rounded-2xl bg-slate-50 p-2">
          <Section title="Personal details">
            <PersonalDetailsForm key={`${s.first_name}|${s.last_name}|${s.phone}`} settings={s} />
          </Section>
          <Section title="Salary Income Source">
            <SalarySourceForm
              key={`${s.employer}|${s.expected_salary_kobo}|${s.expected_salary_day}`}
              settings={s}
            />
          </Section>
          <Section title="Notifications">
            <NotificationsPanel prefs={s.notifications} />
          </Section>
          <Section title="Security">
            <SecurityPanel passwordUpdatedAt={s.password_updated_at} />
          </Section>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="px-3 pb-3 pt-4 text-lg font-medium text-slate-900">{title}</h2>
      <div className="rounded-xl border border-slate-200 bg-white p-4">{children}</div>
    </section>
  )
}

// ---------- Left column ----------

function ProfileCard({ user, settings }: { user: User; settings: Settings }) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [photoError, setPhotoError] = useState('')

  const refreshMe = () => queryClient.invalidateQueries({ queryKey: ['me'] })
  const upload = useMutation({
    mutationFn: async (file: File) => api.put<{ photo_version: number }>('/me/photo', await shrinkPhoto(file)),
    onSuccess: refreshMe,
    onError: (e) => setPhotoError(e instanceof ApiError ? (e.fields.photo ?? e.message) : (e as Error).message),
  })
  const remove = useMutation({ mutationFn: () => api.del('/me/photo'), onSuccess: refreshMe })

  // Tier 1: email verified (everyone who can sign in). Tier 2: identity verified (KYC approved).
  const tier = settings.kyc_status === 'approved' ? 'Tier 2 · Identity verified' : 'Tier 1 · Identity not verified yet'
  const memberSince = new Date(settings.member_since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return (
    <div className="rounded-2xl bg-gradient-to-b from-sky-50 to-white p-5">
      <div className="flex items-center gap-4">
        <span className="rounded-full border-4 border-white shadow-sm">
          <Avatar firstName={user.first_name} photoVersion={user.photo_version} size="size-20" text="text-2xl" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-2xl font-medium text-slate-900">{user.first_name} {user.last_name}</p>
          <p className="text-sm text-slate-500">{tier}</p>
          {settings.kyc_status !== 'approved' && (
            <Link to="/app/kyc" className="text-sm font-medium text-brand-600 hover:underline">Verify identity</Link>
          )}
        </div>
      </div>

      <dl className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Account ID:</dt>
          <dd className="flex items-center gap-1 font-medium text-slate-900">
            {settings.account_id}
            <CopyButton text={settings.account_id} label="account ID" />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Member since:</dt>
          <dd className="font-medium text-slate-900">{memberSince}</dd>
        </div>
      </dl>

      {photoError && <div className="mt-4"><Alert>{photoError}</Alert></div>}
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = '' // allow choosing the same file again
          if (f) {
            setPhotoError('')
            upload.mutate(f)
          }
        }}
      />
      <Button
        variant="secondary"
        className="mt-5 w-full border-brand-500 text-brand-600"
        loading={upload.isPending}
        onClick={() => fileRef.current?.click()}
      >
        Change profile photo
      </Button>
      {user.photo_version && (
        <button
          type="button"
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
          className="mt-2 w-full text-center text-sm text-slate-500 hover:text-red-600 hover:underline"
        >
          Remove photo
        </button>
      )}
    </div>
  )
}

function AccountDetailsCard() {
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const account = salary.data?.account
  const numbers = account?.bank_accounts ?? []

  return (
    <section aria-labelledby="acct-details" className="rounded-2xl bg-slate-50 p-2">
      <h2 id="acct-details" className="px-3 pb-3 pt-3 text-lg font-medium text-slate-900">Account Details</h2>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        {salary.isPending ? (
          <Spinner />
        ) : !account || numbers.length === 0 ? (
          <p className="text-sm text-slate-600">
            You don't have a salary account yet.{' '}
            <Link to="/app" className="font-medium text-brand-600 hover:underline">Open one from the dashboard</Link>.
          </p>
        ) : (
          <div className="space-y-4">
            {numbers.map((n, i) => (
              <div key={n.account_number} className={i > 0 ? 'border-t border-slate-100 pt-4' : ''}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm text-slate-500">Account Number:</p>
                    <p className={`${i === 0 ? 'text-4xl' : 'text-2xl'} font-medium tracking-wide text-slate-900`}>
                      {n.account_number}
                    </p>
                  </div>
                  <CopyButton text={n.account_number} label="account number" />
                </div>
                <p className="mt-3 text-sm text-slate-500">Bank Name:</p>
                <p className="font-medium text-slate-900">{n.bank_name}</p>
              </div>
            ))}
            <div>
              <p className="text-sm text-slate-500">Account Name:</p>
              <p className="font-medium text-slate-900">{account.account_name}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function WalletsCard() {
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  return (
    <section aria-labelledby="profile-wallets" className="rounded-2xl bg-slate-50 p-2">
      <h2 id="profile-wallets" className="px-3 pb-3 pt-3 text-lg font-medium text-slate-900">Wallets</h2>
      {wallets.isPending ? (
        <Spinner />
      ) : (wallets.data ?? []).length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          No wallets yet. <Link to="/app/wallets?create=1" className="font-medium text-brand-600 hover:underline">Create one</Link>
        </p>
      ) : (
        <ul className="space-y-2">
          {wallets.data!.map((w) => {
            const style = walletStyle(w)
            return (
              <li key={w.id}>
                <Link
                  to={`/app/wallets/${w.id}`}
                  className={`flex items-center gap-3 rounded-xl p-3 hover:brightness-95 ${style.soft}`}
                >
                  <CategoryIcon category={w.category} bg={style.bg} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{w.name}</span>
                    <span className="block text-xs text-slate-600">{humanize(w.category)}</span>
                  </span>
                  <span className="text-lg font-medium text-slate-900">{formatNaira(w.balance_kobo)}</span>
                  <svg viewBox="0 0 24 24" className="size-5 text-slate-700" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function HelpCard() {
  return (
    <section aria-labelledby="profile-help" className="rounded-2xl bg-slate-50 p-2">
      <h2 id="profile-help" className="px-3 pb-3 pt-3 text-lg font-medium text-slate-900">Here to help</h2>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <p className="text-slate-600">Questions about your account? Our support team is here to help.</p>
        {SUPPORT_EMAIL ? (
          <a href={`mailto:${SUPPORT_EMAIL}`} className="mt-3 inline-block font-medium text-brand-600 hover:underline">
            Contact support →
          </a>
        ) : (
          <p className="mt-3 text-slate-500">Support contact is not set up on this site yet.</p>
        )}
      </div>
    </section>
  )
}

// ---------- Right column ----------

function useSaveSettings<B>(path: string, alsoRefresh: string[] = []) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: B) => api.put<Settings>(path, body),
    onSuccess: (data) => {
      queryClient.setQueryData(['settings'], data)
      for (const k of alsoRefresh) queryClient.invalidateQueries({ queryKey: [k] })
    },
  })
}

function SavedNote({ show }: { show: boolean }) {
  return (
    <span role="status" className="text-sm text-green-700">
      {show ? 'Saved' : ''}
    </span>
  )
}

function PersonalDetailsForm({ settings }: { settings: Settings }) {
  const localPhone = settings.phone?.replace(/^\+234/, '') ?? ''
  const [first, setFirst] = useState(settings.first_name)
  const [last, setLast] = useState(settings.last_name)
  const [phone, setPhone] = useState(localPhone)
  const save = useSaveSettings<{ first_name: string; last_name: string; phone: string }>('/me/details', ['me'])
  const error = save.error instanceof ApiError ? save.error : null
  const dirty = first !== settings.first_name || last !== settings.last_name || phone !== localPhone
  const lockedHint = settings.names_locked ? 'Checked against your ID, so it can’t be changed here.' : undefined

  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutate({ first_name: first, last_name: last, phone })
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="First name"
          autoComplete="given-name"
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          readOnly={settings.names_locked}
          hint={lockedHint}
          error={error?.fields.first_name}
        />
        <TextField
          label="Last name"
          autoComplete="family-name"
          value={last}
          onChange={(e) => setLast(e.target.value)}
          readOnly={settings.names_locked}
          hint={lockedHint}
          error={error?.fields.last_name}
        />
        <TextField label="Email address" type="email" value={settings.email} readOnly hint="Your sign-in email can't be changed." />
        <TextField
          label="Phone Number"
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          leading="+234"
          placeholder="803 123 4567"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={error?.fields.phone}
          hint="Nigerian mobile number"
        />
      </div>
      <div className="flex items-center justify-end gap-3">
        <SavedNote show={save.isSuccess && !dirty} />
        <Button type="submit" loading={save.isPending} disabled={!dirty}>Save changes</Button>
      </div>
    </form>
  )
}

const ordinal = (d: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = d % 100
  return d + (s[(v - 20) % 10] || s[v] || s[0])
}

function SalarySourceForm({ settings }: { settings: Settings }) {
  const initialAmount = settings.expected_salary_kobo ? koboToInput(settings.expected_salary_kobo) : ''
  const initialDay = settings.expected_salary_day ? String(settings.expected_salary_day) : ''
  const [employer, setEmployer] = useState(settings.employer ?? '')
  const [amount, setAmount] = useState(initialAmount)
  const [day, setDay] = useState(initialDay)
  const [localError, setLocalError] = useState('')
  const save = useSaveSettings<{ employer: string; expected_salary_kobo: number | null; expected_salary_day: number | null }>(
    '/me/salary-source',
    ['salary-account'],
  )
  const error = save.error instanceof ApiError ? save.error : null
  const dirty = employer !== (settings.employer ?? '') || amount !== initialAmount || day !== initialDay

  function submit(e: FormEvent) {
    e.preventDefault()
    let kobo: number | null = null
    if (amount.trim() !== '') {
      kobo = parseNaira(amount)
      if (kobo === null || kobo <= 0) {
        setLocalError('Enter your monthly salary, like 850,000.')
        return
      }
    }
    setLocalError('')
    save.mutate({ employer, expected_salary_kobo: kobo, expected_salary_day: day ? Number(day) : null })
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
      <TextField
        label="Employer"
        autoComplete="organization"
        placeholder="e.g Talent Nation"
        maxLength={100}
        value={employer}
        onChange={(e) => setEmployer(e.target.value)}
        error={error?.fields.employer}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Monthly Salary Amount"
          inputMode="decimal"
          leading="NGN"
          placeholder="₦850,000"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={localError || error?.fields.expected_salary_kobo}
          hint="Used as the example salary on the Split Rules page."
        />
        <SelectField
          label="Expected Payday Day of Month"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          error={error?.fields.expected_salary_day}
          hint="If the day doesn't exist in a month, we use the last day."
        >
          <option value="">Not set</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{ordinal(d)}</option>
          ))}
        </SelectField>
      </div>
      <div className="flex items-center justify-end gap-3">
        <SavedNote show={save.isSuccess && !dirty} />
        <Button type="submit" loading={save.isPending} disabled={!dirty}>Save changes</Button>
      </div>
    </form>
  )
}

const EMAIL_SWITCHES: { key: keyof NotificationPrefs; label: string }[] = [
  { key: 'salary_received', label: 'Email me when my salary arrives' },
  { key: 'split_summary', label: 'Email me a summary after each salary split' },
  { key: 'transfer_receipt', label: 'Email me a receipt when a bank transfer succeeds' },
  { key: 'transfer_failed', label: 'Email me if a bank transfer fails' },
]

type Channel = 'push' | 'sms' | 'email'
const CHANNELS: { id: Channel; label: string }[] = [
  { id: 'push', label: 'Push Notifications' },
  { id: 'sms', label: 'SMS Alerts' },
  { id: 'email', label: 'Email Notifications' },
]

function NotificationsPanel({ prefs }: { prefs: NotificationPrefs }) {
  const [channel, setChannel] = useState<Channel>('email')
  const save = useSaveSettings<NotificationPrefs>('/me/notifications')
  // While a change is saving, show the new position straight away.
  const shown = save.isPending && save.variables ? save.variables : prefs

  return (
    <div>
      <div role="tablist" aria-label="Notification channel" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-50 p-1">
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            id={`tab-${c.id}`}
            aria-selected={channel === c.id}
            aria-controls={`panel-${c.id}`}
            onClick={() => setChannel(c.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              channel === c.id ? 'bg-sky-50 text-brand-600' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${channel}`} aria-labelledby={`tab-${channel}`} className="mt-4">
        {channel === 'email' ? (
          <>
            {save.isError && <Alert>{save.error.message}</Alert>}
            <ul className="divide-y divide-slate-50">
              {EMAIL_SWITCHES.map((s) => (
                <li key={s.key} className="flex items-center justify-between gap-4 py-2.5">
                  <span id={`sw-${s.key}`} className="text-slate-800">{s.label}</span>
                  <Switch
                    labelledBy={`sw-${s.key}`}
                    checked={shown[s.key]}
                    disabled={save.isPending}
                    onChange={(v) => save.mutate({ ...prefs, [s.key]: v })}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-slate-500">
              Security emails, like a password change, are always sent.
            </p>
          </>
        ) : (
          <p className="text-slate-600">
            {channel === 'push' ? 'Push notifications' : 'SMS alerts'} aren't available yet. PaySplit sends important
            updates to your email, and you can choose which ones in the Email Notifications tab.
          </p>
        )}
      </div>
    </div>
  )
}

function Switch({
  checked,
  onChange,
  labelledBy,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  labelledBy: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition disabled:opacity-60 ${checked ? 'bg-brand-500' : 'bg-slate-200'}`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[1.125rem]' : 'left-0.5'}`}
      />
    </button>
  )
}

function SecurityPanel({ passwordUpdatedAt }: { passwordUpdatedAt: string }) {
  const [open, setOpen] = useState(false)
  const updated = new Date(passwordUpdatedAt).toLocaleDateString('en-GB').replaceAll('/', '.')
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-lg text-slate-900">Password</p>
        <p className="text-sm text-slate-500">Last updated {updated}</p>
      </div>
      <Button variant="secondary" className="border-brand-500 text-brand-600" onClick={() => setOpen(true)}>
        Change password
      </Button>
      {open && <ChangePasswordDialog onClose={() => setOpen(false)} />}
    </div>
  )
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const change = useMutation({
    mutationFn: () =>
      api.post<{ password_updated_at: string }>('/me/password', {
        current_password: current,
        new_password: next,
        confirm_password: confirm,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings'] }),
  })
  const error = change.error instanceof ApiError ? change.error : null

  if (change.isSuccess) {
    return (
      <Modal title="Password changed" onClose={onClose}>
        <Alert tone="success">
          Your password has been changed. Any other devices were signed out, and we've emailed you a confirmation.
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  return (
    <Modal title="Change password" onClose={onClose} busy={change.isPending}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          change.mutate()
        }}
      >
        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          error={error?.fields.current_password}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={error?.fields.new_password}
          hint="At least 8 characters, with a letter and a number."
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={error?.fields.confirm_password}
        />
        <p className="text-sm text-slate-500">Other devices signed in to your account will be signed out.</p>
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={change.isPending}>Cancel</Button>
          <Button type="submit" loading={change.isPending}>Change password</Button>
        </div>
      </form>
    </Modal>
  )
}
