

import type { Rule } from './types'

// A copy of backend/internal/split/plan.go, used ONLY for the "Try a salary" rehearsal.
// The real split always runs on the server. If you change one, change the other.
//  - Priority 1 runs first; equal priorities run oldest first.
//  - Percentages come from the whole salary, rounded DOWN to the kobo.
//  - A rule that can't be paid in full is skipped, never part-paid.

export type PlanLine = {
  rule: Rule
  requestedKobo: number
  allocatedKobo: number
  skip?: 'insufficient_funds' | 'amount_too_small'
}

export function planSplit(rules: Rule[], salaryKobo: number) {
  const sorted = [...rules].sort(
    (a, b) => a.priority - b.priority || Date.parse(a.created_at) - Date.parse(b.created_at),
  )

  let remaining = salaryKobo
  const lines: PlanLine[] = []
  for (const rule of sorted) {
    const requestedKobo =
      rule.method === 'fixed'
        ? rule.amount_kobo ?? 0
        : Number((BigInt(salaryKobo) * BigInt(rule.percentage_bps ?? 0)) / 10000n) // BigInt division rounds down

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