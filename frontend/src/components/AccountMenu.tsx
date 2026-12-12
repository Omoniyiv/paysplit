import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Button } from './ui'
import { AccountNumbers } from './SalaryWidgets'
import { Avatar } from './Avatar'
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

export function AccountDetails({ user, onClose, onSignOut }: { user: User; onClose: () => void; onSignOut?: () => void }) {
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const account = salary.data?.account

  return (
    <Modal title={`${user.first_name} ${user.last_name}`} onClose={onClose}>
      <p className="-mt-4 mb-4 text-sm text-slate-500">
        {user.kyc_status === 'approved' ? 'Identity verified' : 'Identity not verified yet'}
      </p>
      {account ? (
        <AccountNumbers name={account.account_name} accounts={account.bank_accounts ?? []} />
      ) : (
        <p className="text-slate-600">You haven't opened a salary account yet. You can do it from the dashboard.</p>
      )}
      {onSignOut && (
        <div className="mt-6 grid gap-3 border-t border-slate-100 pt-6">
          <Link
            to="/app/settings"
            onClick={onClose}
            className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600"
          >
            Profile &amp; Settings
          </Link>
          <Button variant="secondary" className="w-full" onClick={onSignOut}>Log out</Button>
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
    <Modal title="Sign out of PaySplit?" onClose={onClose} busy={logout.isPending}>
      <p className="text-slate-600">If you sign out, you'll need to sign in again to access your account.</p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={onClose} disabled={logout.isPending}>Cancel</Button>
        <Button loading={logout.isPending} onClick={() => logout.mutate()}>Sign out</Button>
      </div>
    </Modal>
  )
}
