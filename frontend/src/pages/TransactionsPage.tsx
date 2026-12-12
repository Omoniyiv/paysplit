

import { Link } from 'react-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { StatusBadge } from '../components/StatusBadge'
import { api } from '../lib/api'
import { formatDateTime, formatNaira } from '../lib/money'
import type { SplitList } from '../lib/types'

export default function TransactionsPage() {
  const history = useInfiniteQuery({
    queryKey: ['splits', 'history'],
    queryFn: ({ pageParam }) =>
      api.get<SplitList>(`/splits?limit=20${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_before ?? undefined,
  })
  const items = history.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Transactions</h1>
        <p className="text-slate-600">Every split of your salary, newest first. Open one to see each rule's result.</p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        {history.isPending && (
          <p className="flex items-center gap-2 text-slate-500" role="status">
            <Spinner className="text-brand-500" /> Loading…
          </p>
        )}
        {history.isError && <Alert>{history.error.message}</Alert>}
        {history.data && items.length === 0 && (
          <p className="text-slate-600">No splits yet. When salary arrives, your active rules run automatically.</p>
        )}

        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Split history</caption>
              <thead className="text-slate-500">
                <tr className="border-b border-slate-100">
                  <th scope="col" className="py-2 pr-4 font-medium">Date</th>
                  <th scope="col" className="py-2 pr-4 font-medium">How</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Available</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Split</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Left on salary</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 font-medium"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.id} className="border-b border-slate-50 hover:bg-slate-50">
                    <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(x.created_at)}</td>
                    <td className="py-3 pr-4">{x.trigger === 'manual' ? 'Run now' : 'Automatic'}</td>
                    <td className="py-3 pr-4 text-right">{formatNaira(x.available_kobo)}</td>
                    <td className="py-3 pr-4 text-right font-medium">{formatNaira(x.allocated_kobo)}</td>
                    <td className="py-3 pr-4 text-right">{formatNaira(x.remaining_kobo)}</td>
                    <td className="py-3 pr-4"><StatusBadge status={x.status} /></td>
                    <td className="py-3 text-right">
                      <Link
                        to={`/app/transactions/${x.id}`}
                        aria-label={`View split from ${formatDateTime(x.created_at)}`}
                        className="font-medium text-brand-600 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {history.hasNextPage && (
          <div className="mt-6 text-center">
            <Button variant="secondary" loading={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
              Load more
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}