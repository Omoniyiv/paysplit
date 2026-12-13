import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import type { ExecutionDetail, SplitList } from './types'

const WAIT_MS = 40_000

// The split a salary payment started, seen through the admin's read-only window on that user.
// The split runs a moment after the salary is recorded, so we look again every 2 seconds until it appears
// (and while it's still in progress), for up to 40 seconds.
export function useRunForPayment(userId: string, paymentId: string | null) {
  const base = `/admin/users/${userId}/view/splits`
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (!paymentId) return
    const t = setTimeout(() => setExpired(true), WAIT_MS)
    return () => clearTimeout(t)
  }, [paymentId])

  const list = useQuery({
    queryKey: ['admin-run-for-payment', userId, paymentId],
    queryFn: () => api.get<SplitList>(`${base}?payment_id=${paymentId}&limit=1`),
    enabled: Boolean(paymentId),
    refetchInterval: (q) => (q.state.data?.items.length || expired ? false : 2000),
  })
  const runId = list.data?.items[0]?.id ?? null

  const detail = useQuery({
    queryKey: ['admin-run', userId, runId],
    queryFn: () => api.get<ExecutionDetail>(`${base}/${runId}`),
    enabled: Boolean(runId),
    refetchInterval: (q) => (q.state.data?.execution.status === 'pending' && !expired ? 2000 : false),
  })

  const error = list.error ?? detail.error
  return {
    detail: detail.data ?? null,
    waiting: Boolean(paymentId) && !detail.data && !expired && !error,
    notFound: Boolean(paymentId) && !runId && expired,
    error,
  }
}
