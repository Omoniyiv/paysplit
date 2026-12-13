// Figma's small "Search" box in a table's header (magnifier on the left).
export function SearchBox({
  value,
  onChange,
  label,
  className = 'w-44',
}: {
  value: string
  onChange: (v: string) => void
  label: string
  className?: string
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        placeholder="Search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-10 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100 ${className}`}
      />
    </label>
  )
}
