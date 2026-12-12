import type { ReactNode } from 'react'

export function StatCard({ title, value, note }: { title: string; value: string; note?: ReactNode }) {
  return (
    <section className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <h2 className="text-sm font-medium text-slate-700">{title}</h2>
      <p className="mt-6 text-3xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-sm text-slate-500">{note}</p>}
    </section>
  )
}
