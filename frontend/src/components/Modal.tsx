


import { useEffect, useId, useRef, type ReactNode } from 'react'

// Uses the browser's own <dialog>: it traps keyboard focus, closes on Escape,
// and tells screen readers "this is a dialog". We don't have to rebuild any of that.
export function Modal({
  title,
  onClose,
  busy = false,
  children,
  leading,
  subtitle,
  hideHeader = false,
}: {
  title: string
  onClose: () => void
  busy?: boolean
  children: ReactNode
  leading?: ReactNode // e.g. a photo before the title (Figma account window)
  subtitle?: string // a small line under the title
  hideHeader?: boolean // Figma "success" windows: no title bar; the title is still read by screen readers
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        if (busy) e.preventDefault() // don't let Escape close it while money is moving
      }}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-3xl p-0 backdrop:bg-slate-900/60"
    >
      <div className="p-6 sm:p-8">
        {hideHeader ? (
          <h2 id={titleId} className="sr-only">{title}</h2>
        ) : (
        <div className="mb-6 flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {leading}
            <div className="min-w-0">
              <h2 id={titleId} className="text-xl font-semibold text-slate-900">{title}</h2>
              {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        )}
        {children}
      </div>
    </dialog>
  )
}