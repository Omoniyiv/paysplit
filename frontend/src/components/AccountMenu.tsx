import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Button } from './ui'
import { Avatar } from './Avatar'
import { CopyButton } from './CopyButton'
import { api } from '../lib/api'
import type { SalaryAccountInfo, User } from '../lib/types'

// The name pill in the top bar. Opens "account details" (Figma) and the sign-out confirmation.
export function AccountMenu({ user }: { user: User }) {
  const [open, setOpen] = useState<'details' | 'signout' | null>(null)

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen('details')}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-1.5 text-sm hover:bg-slate-50"
      >
        <Avatar firstName={user.first_name} photoVersion={user.photo_version} />
        <span className="hidden sm:inline">{user.first_name}</span>
        <span className="sr-only">: open account details</span>
      </button>
      {open === 'details' && (
        <AccountDetails user={user} onClose={() => setOpen(null)} onSignOut={() => setOpen('signout')} />
      )}
      {open === 'signout' && <SignOutDialog onClose={() => setOpen(null)} />}
    </>
  )
}

// Figma account window (name button): photo, name and tier; account number with copy; account name; bank;
// Log Out and View Profile.
export function AccountDetails({ user, onClose, onSignOut }: { user: User; onClose: () => void; onSignOut?: () => void }) {
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const account = salary.data?.account
  const first = account?.bank_accounts?.[0]

  return (
    <Modal
      title={`${user.first_name} ${user.last_name}`}
      subtitle={user.kyc_status === 'approved' ? 'Tier 2' : 'Tier 1'}
      leading={<Avatar firstName={user.first_name} photoVersion={user.photo_version} size="size-12" text="text-lg" />}
      onClose={onClose}
    >
      {salary.isPending ? (
        <p className="py-6 text-slate-500" role="status">Loading…</p>
      ) : account && first ? (
        <dl className="-mt-2 space-y-4 border-t border-slate-100 pt-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <dt className="text-sm text-slate-500">Account Number:</dt>
              <dd className="text-3xl font-medium tracking-wide text-slate-900">{first.account_number}</dd>
            </div>
            <CopyButton text={first.account_number} label="account number" />
          </div>
          <div>
            <dt className="text-sm text-slate-500">Account Name:</dt>
            <dd className="font-medium text-slate-900">{account.account_name}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Bank Name:</dt>
            <dd className="font-medium text-slate-900">{first.bank_name}</dd>
          </div>
        </dl>
      ) : (
        <p className="-mt-2 border-t border-slate-100 pt-5 text-slate-600">
          You haven't opened a salary account yet. You can do it from the dashboard.
        </p>
      )}

      {onSignOut && (
        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5">
          <Button variant="secondary" onClick={onSignOut}>Log Out</Button>
          <Link
            to="/app/settings"
            onClick={onClose}
            className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600"
          >
            View Profile
          </Link>
        </div>
      )}
    </Modal>
  )
}

function SignOutDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      queryClient.clear()
      navigate('/login', { replace: true })
    },
  })
  return (
    <Modal title="Sign out of Paysplit?" onClose={onClose} busy={logout.isPending}>
      <p className="-mt-4 text-slate-600">If you sign out You'll need to sign in again to access your account.</p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={onClose} disabled={logout.isPending}>Cancel</Button>
        <Button loading={logout.isPending} onClick={() => logout.mutate()}>Sign out</Button>
      </div>
    </Modal>
  )
}
