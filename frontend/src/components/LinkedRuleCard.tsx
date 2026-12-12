import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { RuleForm } from './RuleForm'
import { SmallIcon } from './DestinationIcons'
import { ICON } from '../lib/icons'
import { api } from '../lib/api'
import { formatBps, formatDateTime, formatNaira } from '../lib/money'
import type { Beneficiary, LinkedRule, Rule, Wallet } from '../lib/types'

// Figma "Linked Rule": the rule that feeds this wallet or beneficiary, with "Reconfigure Rule".
export function LinkedRuleCard({ rule, destination, layout = 'row' }: { rule: LinkedRule | null; destination: string; layout?: 'row' | 'stack' }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules'), enabled: editing })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets'), enabled: editing })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries'), enabled: editing })
  const fullRule = rules.data?.find((r) => r.id === rule?.id)

  if (!rule) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-white p-4">
        <p className="text-sm text-slate-600">No split rule feeds this yet.</p>
        <button
          type="button"
          onClick={() => navigate(`/app/rules?new=${destination}`)}
          className="inline-flex items-center gap-2 rounded-xl border border-brand-500 px-4 py-2 text-sm font-medium text-brand-600 hover:bg-brand-50"
        >
          + Create Rule
        </button>
      </div>
    )
  }

  const value = rule.method === 'fixed' ? formatNaira(rule.amount_kobo ?? 0) : formatBps(rule.percentage_bps ?? 0)
  const button = (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="inline-flex items-center justify-center gap-2 rounded-xl border border-brand-500 px-4 py-2 text-sm font-medium text-brand-600 hover:bg-brand-50"
    >
      <SmallIcon d={ICON.refresh} />
      Reconfigure Rule
    </button>
  )

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className={layout === 'row' ? 'flex flex-wrap items-center justify-between gap-4' : 'space-y-3'}>
        <div>
          <p className="text-sm text-slate-500">Allocation Method/Value</p>
          <p className="text-lg font-semibold text-slate-900">
            {value}{' '}
            <span className={`ml-1 rounded-full px-2 py-0.5 align-middle text-xs font-medium capitalize ${rule.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
              {rule.status}
            </span>
          </p>
        </div>
        {layout === 'row' ? (
          <div className="flex items-center gap-4">
            <span className="text-sm text-slate-500">Last Modified: {formatDateTime(rule.updated_at)}</span>
            {button}
          </div>
        ) : (
          <>
            <div className="[&>button]:w-full">{button}</div>
            <p className="text-sm text-slate-500">Last Modified: {formatDateTime(rule.updated_at)}</p>
          </>
        )}
      </div>
      {editing && fullRule && wallets.data && beneficiaries.data && rules.data && (
        <RuleForm rule={fullRule} rules={rules.data} wallets={wallets.data} beneficiaries={beneficiaries.data} onClose={() => setEditing(false)} />
      )}
    </div>
  )
}
