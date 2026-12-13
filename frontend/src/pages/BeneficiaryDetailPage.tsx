import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Alert, Spinner } from '../components/ui'
import { ActivityTable } from '../components/ActivityTable'
import { LinkedRuleCard } from '../components/LinkedRuleCard'
import { SmallIcon } from '../components/DestinationIcons'
import { ICON } from '../lib/icons'
import { api, ApiError } from '../lib/api'
import { formatNaira, humanize } from '../lib/money'
import type { BeneficiarySummary } from '../lib/types'

// Figma "Destinations / Funke Adebayo": one beneficiary in detail.
export default function BeneficiaryDetailPage() {
  const { id = '' } = useParams()
  const summary = useQuery({
    queryKey: ['beneficiary-summary', id],
    queryFn: () => api.get<BeneficiarySummary>(`/beneficiaries/${id}/summary`),
  })
  const [copied, setCopied] = useState(false)

  if (summary.isPending) {
    return (
      <p className="flex items-center gap-2 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  }
  if (summary.isError) {
    const notFound = summary.error instanceof ApiError && summary.error.status === 404
    return (
      <div className="space-y-4">
        <Link to="/app/wallets?tab=beneficiaries" className="text-brand-600 hover:underline">← Destinations</Link>
        <Alert>{notFound ? "We couldn't find that beneficiary." : summary.error.message}</Alert>
      </div>
    )
  }

  const { beneficiary: b, total_sent_kobo, rule } = summary.data

  async function copy() {
    try {
      await navigator.clipboard.writeText(b.account_number)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard blocked: the number is visible to copy by hand
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="sr-only">{b.name}</h1>
        <p className="text-2xl font-semibold text-slate-900" aria-hidden="true">Destinations</p>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> /{' '}
          <Link to="/app/wallets?tab=beneficiaries" className="text-brand-600 hover:underline">Destinations</Link> / {b.name}
        </nav>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/app/wallets?tab=beneficiaries" aria-label="Back to Destinations" className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100">
              <SmallIcon d={ICON.back} className="size-5" />
            </Link>
            <p className="text-xl font-semibold text-slate-900">{b.name}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="space-y-4 rounded-2xl bg-slate-50 p-3">
            <section className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-slate-700">Total Allocated</h2>
                {/* Figma's ›: jumps to the transfers that make up this total. */}
                <a href="#transfer-history" aria-label="See the transfers" className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-900">
                  <SmallIcon d="m9 6 6 6-6 6" />
                </a>
              </div>
              <p className="mt-6 text-3xl font-semibold text-slate-900">{formatNaira(total_sent_kobo)}</p>
              <p className="mt-1 text-sm text-slate-500">Cumulative salary split</p>
            </section>

            <div>
              <h2 className="mb-2 px-1 font-medium text-slate-900">Linked Rule</h2>
              <LinkedRuleCard rule={rule} destination={`beneficiary:${b.id}`} layout="stack" />
            </div>

            <dl className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <div className="flex items-center justify-between">
                  <dt className="text-sm text-slate-500">Account Number:</dt>
                  <button type="button" onClick={copy} aria-label="Copy account number" className="rounded-md p-1 text-slate-700 hover:bg-slate-100">
                    <SmallIcon d="M8 8h11v11H8zM5 16V5h11" />
                  </button>
                </div>
                <dd className="text-3xl tracking-wide text-slate-900">{b.account_number}</dd>
                <p aria-live="polite" className="text-xs text-green-700">{copied ? 'Copied' : ''}</p>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Account Name:</dt>
                <dd className="font-medium text-slate-900">{b.account_name ?? 'Not verified'}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Bank Name:</dt>
                <dd className="font-medium text-slate-900">{b.bank_name}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Category</dt>
                <dd className="font-medium text-slate-900">{humanize(b.category)}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Narration:</dt>
                <dd className="font-medium text-slate-900">{b.narration ?? '—'}</dd>
              </div>
            </dl>
          </div>

          <div id="transfer-history" className="scroll-mt-24">
            <ActivityTable
              title="Transfer History"
              fixedType="transfer"
              destinationId={b.id}
              hideSearch
              rowIcon="download"
              emptyText="No transfers to this beneficiary yet."
            />
          </div>
        </div>
      </section>

    </div>
  )
}
