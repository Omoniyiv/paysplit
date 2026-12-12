

import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { LogoMark } from './Logo'

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-ink-900">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(51,166,245,0.35),transparent_60%)]"
      />
      <main className="relative flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-[540px] rounded-3xl bg-white shadow-2xl">
          <div className="relative px-6 pb-6 pt-8 text-center sm:px-10">
            <Link
              to="/"
              aria-label="Close and go to the home page"
              className="absolute right-6 top-6 rounded-md p-1 text-slate-500 hover:text-slate-800"
            >
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </Link>
            <LogoMark className="mx-auto size-10 text-ink-900" />
            <h1 className="mt-4 text-2xl font-semibold text-slate-900">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}