import type { Rule } from './types'

// A copy of backend/internal/split/plan.go (PlanFor), used ONLY for the on-screen preview.
// The real split always runs on the server. If you change one, change the other.
//  - Priority 1 runs first; equal priorities run oldest first.
//  - A rule whose condition doesn't match the inflow is "not applicable".
//  - Percentages come from the whole salary, rounded DOWN to the kobo.
//  - A monthly-target rule takes at most what's left of its target this month.
//  - A rule that can't be paid in full is skipped, never part-paid.

export type SkipReason = 'insufficient_funds' | 'amount_too_small' | 'condition_not_met' | 'monthly_target_reached'

export type PlanLine = {
  rule: Rule
  requestedKobo: number
  allocatedKobo: number
  skip?: SkipReason
}

export type Inflow = { amountKobo: number; sender?: string }

function nameWords(s: string) {
  const m = new Map<string, number>()
  for (const w of s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) m.set(w, (m.get(w) ?? 0) + 1)
  return m
}

// Same as Go's SameName: case, punctuation and word order don't matter.
export function sameName(a: string, b: string) {
  const wa = nameWords(a)
  const wb = nameWords(b)
  if (wa.size === 0 || wa.size !== wb.size) return false
  for (const [w, n] of wa) if (wb.get(w) !== n) return false
  return true
}

function conditionMet(rule: Rule, inflow: Inflow) {
  switch (rule.condition_type) {
    case 'min_amount':
      return inflow.amountKobo >= (rule.condition_min_kobo ?? 0)
    case 'sender':
      return Boolean(inflow.sender) && sameName(inflow.sender ?? '', rule.condition_sender ?? '')
    default:
      return true
  }
}

export function planSplit(rules: Rule[], salaryKobo: number, inflow: Inflow = { amountKobo: salaryKobo }) {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority || Date.parse(a.created_at) - Date.parse(b.created_at))

  let remaining = salaryKobo
  const lines: PlanLine[] = []
  for (const rule of sorted) {
    let requestedKobo =
      rule.method === 'fixed'
        ? (rule.amount_kobo ?? 0)
        : Number((BigInt(salaryKobo) * BigInt(rule.percentage_bps ?? 0)) / 10000n) // BigInt division rounds down

    if (!conditionMet(rule, inflow)) {
      lines.push({ rule, requestedKobo, allocatedKobo: 0, skip: 'condition_not_met' })
      continue
    }
    if (rule.execution_mode === 'monthly_target') {
      const left = (rule.monthly_target_kobo ?? 0) - (rule.allocated_this_month_kobo ?? 0)
      if (left <= 0) {
        lines.push({ rule, requestedKobo, allocatedKobo: 0, skip: 'monthly_target_reached' })
        continue
      }
      requestedKobo = Math.min(requestedKobo, left)
    }

    if (requestedKobo <= 0) {
      lines.push({ rule, requestedKobo, allocatedKobo: 0, skip: 'amount_too_small' })
    } else if (requestedKobo > remaining) {
      lines.push({ rule, requestedKobo, allocatedKobo: 0, skip: 'insufficient_funds' })
    } else {
      remaining -= requestedKobo
      lines.push({ rule, requestedKobo, allocatedKobo: requestedKobo })
    }
  }
  return { lines, allocatedKobo: salaryKobo - remaining, remainingKobo: remaining }
}

// Short descriptions for tables.
export function conditionLabel(r: Pick<Rule, 'condition_type' | 'condition_min_kobo' | 'condition_sender'>, naira: (k: number) => string) {
  if (r.condition_type === 'min_amount') return `Inflows ≥ ${naira(r.condition_min_kobo ?? 0)}`
  if (r.condition_type === 'sender') return `From ${r.condition_sender}`
  return 'Every inflow'
}

export function modeLabel(r: Pick<Rule, 'execution_mode' | 'monthly_target_kobo'>, naira: (k: number) => string) {
  return r.execution_mode === 'monthly_target' ? `Monthly target ${naira(r.monthly_target_kobo ?? 0)}` : 'As money arrives'
}
