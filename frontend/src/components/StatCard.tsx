import type { ReactNode } from 'react'
import { Link } from 'react-router'

// Figma's summary card. `to` adds the › in the top-right corner, which opens the related list.
export function StatCard({ title, value, note, to }: { title: string; value: string; note?: ReactNode; to?: string }) {
  return (
    <section className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-5 ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-slate-700">{title}</h2>
        {to && (
          <Link to={to} aria-label={`Open ${title}`} className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-900">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        )}
      </div>
      <p className="mt-6 text-3xl font-semibold text-slate-900">{value}</p>
      {note && <div className="mt-1 text-sm text-slate-500">{note}</div>}
    </section>
  )
}
