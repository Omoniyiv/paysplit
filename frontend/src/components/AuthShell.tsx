import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { LogoMark } from './Logo'
import { LandingContent } from './LandingContent'

// The sign-in windows (Figma: Login, Create an account, Please check your email…) float over
// the landing page. The page behind is dimmed and made "inert": it can't be clicked or tabbed into,
// and screen readers skip it, so only the window is in focus.
export function AuthShell({
  title,
  subtitle,
  children,
  wide = false,
}: {
  title?: string
  subtitle?: string
  children: ReactNode
  wide?: boolean
}) {
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    card.current?.querySelector<HTMLElement>('input, button:not([data-close])')?.focus()
  }, [])

  return (
    <div className="relative min-h-screen">
      <div inert aria-hidden="true" className="pointer-events-none select-none">
        <LandingContent />
      </div>
      <div className="fixed inset-0 overflow-y-auto bg-slate-900/70">
        <main className="flex min-h-full items-center justify-center p-4">
          <div
            ref={card}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? 'auth-title' : undefined}
            className={`w-full rounded-3xl bg-white shadow-2xl ${wide ? 'max-w-[800px]' : 'max-w-[540px]'}`}
          >
            {title && (
              <div className="relative px-6 pb-6 pt-8 text-center sm:px-10">
                <Link
                  to="/"
                  data-close
                  aria-label="Close and go to the home page"
                  className="absolute right-6 top-6 rounded-md p-1 text-slate-500 hover:text-slate-800"
                >
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </Link>
                <LogoMark className="mx-auto size-10 text-ink-900" />
                <h1 id="auth-title" className="mt-4 text-2xl font-semibold text-slate-900">{title}</h1>
                {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
