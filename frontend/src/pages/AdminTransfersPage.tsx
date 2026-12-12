

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner, TextField } from '../components/ui'
import { Modal } from '../components/Modal'
import { useMe } from '../lib/auth'
import { api, ApiError } from '../lib/api'
import { formatDateTime, formatNaira, humanize } from '../lib/money'
import type { AdminTransfer } from '../lib/types'

const TABS = [
  { status: 'awaiting_authorization', label: 'Awaiting approval' },
  { status: 'pending', label: 'In progress' },
  { status: 'failed', label: 'Failed' },
  { status: 'success', label: 'Successful' },
]

export default function AdminTransfersPage() {
  const me = useMe()
  const [status, setStatus] = useState(TABS[0].status)
  const [authorizing, setAuthorizing] = useState<AdminTransfer | null>(null)
  const isAdmin = me.data?.role === 'admin'

  const transfers = useQuery({
    queryKey: ['admin-transfers', status],
    queryFn: () => api.get<AdminTransfer[]>(`/admin/transfers?status=${status}`),
    enabled: isAdmin,
  })

  if (!isAdmin) {
    return (
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Admin</h1>
        <p className="mt-2 text-slate-600">You don't have access to this page.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Admin · Transfers</h1>
        <p className="text-slate-600">
          Bank transfers across all users. Some need a one-time code from the provider before they can leave.
        </p>
      </div>

      <div role="tablist" aria-label="Transfer status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.status}
            type="button"
            role="tab"
            aria-selected={status === t.status}
            onClick={() => setStatus(t.status)}
            className={`rounded-full px-4 py-2 text-sm font-medium ${
              status === t.status ? 'bg-ink-900 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6" role="tabpanel">
        {transfers.isPending && (
          <p className="flex items-center gap-2 text-slate-500" role="status">
            <Spinner className="text-brand-500" /> Loading…
          </p>
        )}
        {transfers.isError && <Alert>{transfers.error.message}</Alert>}
        {transfers.data?.length === 0 && <p className="text-slate-600">Nothing here.</p>}
        {transfers.data && transfers.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Transfers with status {humanize(status)}</caption>
              <thead className="text-slate-500">
                <tr className="border-b border-slate-100">
                  <th scope="col" className="py-2 pr-4 font-medium">Created</th>
                  <th scope="col" className="py-2 pr-4 font-medium">User</th>
                  <th scope="col" className="py-2 pr-4 font-medium">To</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Amount</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Reference</th>
                  <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {transfers.data.map((t) => (
                  <tr key={t.id} className="border-b border-slate-50 align-top">
                    <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(t.created_at)}</td>
                    <td className="py-3 pr-4">{t.user_email}</td>
                    <td className="py-3 pr-4">
                      {t.beneficiary_name}
                      {t.last_error && <span className="block text-xs text-red-600">{t.last_error}</span>}
                    </td>
                    <td className="py-3 pr-4 text-right font-medium">{formatNaira(t.amount_kobo)}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-500">{t.reference}</td>
                    <td className="py-3 text-right">
                      {t.status === 'awaiting_authorization' && (
                        <Button className="h-9 px-3 text-sm" onClick={() => setAuthorizing(t)}>Authorize</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {authorizing && <AuthorizeDialog transfer={authorizing} onClose={() => setAuthorizing(null)} />}
    </div>
  )
}

function AuthorizeDialog({ transfer, onClose }: { transfer: AdminTransfer; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [otp, setOtp] = useState('')

  const authorize = useMutation({
    mutationFn: () => api.post<{ id: string; status: string }>(`/admin/transfers/${transfer.id}/authorize`, { otp }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-transfers'] })
      queryClient.invalidateQueries({ queryKey: ['splits'] })
    },
  })
  const resend = useMutation({
    mutationFn: () => api.post<{ id: string; status: string }>(`/admin/transfers/${transfer.id}/resend-otp`),
    onSuccess: (d) => {
      if (d.status !== 'awaiting_authorization') {
        queryClient.invalidateQueries({ queryKey: ['admin-transfers'] })
        queryClient.invalidateQueries({ queryKey: ['splits'] })
      }
    },
  })
  const error = authorize.error instanceof ApiError ? authorize.error : null

  if (authorize.data) {
    const s = authorize.data.status
    return (
      <Modal title="Transfer authorized" onClose={onClose}>
        <Alert tone={s === 'failed' ? 'error' : 'success'}>
          {(s === 'success' || s === 'successful') && `${formatNaira(transfer.amount_kobo)} was sent to ${transfer.beneficiary_name}.`}
          {s === 'pending' && 'Accepted. The bank is processing it, and the worker will confirm it shortly.'}
          {s === 'failed' && 'The bank refused this transfer. The money has been returned to the user\'s salary account.'}
          {!['success', 'successful', 'pending', 'failed'].includes(s) && `New status: ${humanize(s)}.`}
        </Alert>
        <Button className="mt-6 w-full" onClick={onClose}>Done</Button>
      </Modal>
    )
  }

  return (
    <Modal title="Authorize transfer" onClose={onClose} busy={authorize.isPending}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          authorize.mutate()
        }}
        className="space-y-5"
      >
        <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-4 text-sm">
          <div><dt className="text-slate-500">To</dt><dd className="font-medium">{transfer.beneficiary_name}</dd></div>
          <div><dt className="text-slate-500">Amount</dt><dd className="font-medium">{formatNaira(transfer.amount_kobo)}</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">Reference</dt><dd className="font-mono text-xs">{transfer.reference}</dd></div>
        </dl>

        <p className="text-sm text-slate-600">
          The provider emails a one-time code to the business account owner. Codes expire after a few minutes. If yours
          is old, request a new one.
        </p>

        {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}
                {resend.data?.status === 'awaiting_authorization' && (
          <Alert tone="success">A new code is on its way. Check the business email inbox.</Alert>
        )}
        {resend.data && resend.data.status !== 'awaiting_authorization' && (
          <Alert tone="info">
            The provider had already closed this transfer, so no code is needed. Its status is now{' '}
            <strong>{humanize(resend.data.status)}</strong>
            {resend.data.status === 'failed' && ', and the money has been returned to the user\'s salary account'}.
          </Alert>
        )}
        {resend.isError && <Alert>{resend.error.message}</Alert>}

        <TextField
          label="One-time code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
          error={error?.fields.otp}
        />

        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()} disabled={authorize.isPending}>
            Resend code
          </Button>
          <Button type="submit" loading={authorize.isPending} disabled={otp.length < 4}>Authorize</Button>
        </div>
      </form>
    </Modal>
  )
}