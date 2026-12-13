import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Note } from '../lib/notifications'

// Figma top bar "Utilities": a search button and a notifications (bell) button, 40×40, next to the name.
// Search jumps to the page's own search box; the bell lists the same notifications as the dashboard card.

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])
  return ref
}

function IconButton({ label, expanded, onClick, children }: { label: string; expanded: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      className="relative grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-800 hover:bg-slate-50"
    >
      {children}
    </button>
  )
}

export function SearchButton({ to, placeholder }: { to: string; placeholder: string }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const ref = useDismiss(open, () => setOpen(false))

  return (
    <div ref={ref} className="relative">
      <IconButton label="Search" expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </IconButton>
      {open && (
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            setOpen(false)
            navigate(`${to}?search=${encodeURIComponent(q.trim())}`)
          }}
          className="absolute right-0 top-12 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg"
        >
          <label className="sr-only" htmlFor="topbar-search">{placeholder}</label>
          <input
            id="topbar-search"
            autoFocus
            type="search"
            placeholder={placeholder}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
          />
        </form>
      )}
    </div>
  )
}

export function NotificationsButton({ notes }: { notes: Note[] }) {
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))

  return (
    <div ref={ref} className="relative">
      <IconButton label={`Notifications${notes.length ? ` (${notes.length})` : ''}`} expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4" strokeLinecap="round" />
        </svg>
        {notes.length > 0 && <span aria-hidden="true" className="absolute right-2 top-2 size-2 rounded-full bg-brand-500" />}
      </IconButton>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-12 z-40 w-80 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg">
          {notes.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">No notifications.</p>
          ) : (
            <ul>
              {notes.map((n) => (
                <li key={n.text}>
                  <Link
                    to={n.to.startsWith('#') ? `/app${n.to}` : n.to}
                    onClick={() => setOpen(false)}
                    className="block rounded-xl p-3 text-sm text-slate-800 hover:bg-slate-50"
                  >
                    {n.text} <span className="text-brand-600">View ›</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
