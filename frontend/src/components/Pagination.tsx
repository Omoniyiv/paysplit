// Numbered pages like Figma: ‹ 1 2 3 4 5 … 10 ›
function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const out: (number | '…')[] = [1]
  const from = Math.max(2, page - 1)
  const to = Math.min(pages - 1, page + 1)
  if (from > 2) out.push('…')
  for (let p = from; p <= to; p++) out.push(p)
  if (to < pages - 1) out.push('…')
  out.push(pages)
  return out
}

export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  if (pages <= 1) return null
  const btn = 'grid size-9 place-items-center rounded-full text-sm disabled:opacity-40'
  return (
    <nav aria-label="Pages" className="flex items-center gap-1">
      <button type="button" className={`${btn} hover:bg-slate-100`} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
        ‹
      </button>
      {pageList(page, pages).map((p, i) =>
        p === '…' ? (
          <span key={`gap-${i}`} className="px-1 text-slate-400" aria-hidden="true">…</span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            aria-label={`Page ${p}`}
            className={`${btn} ${p === page ? 'bg-ink-900 font-medium text-white' : 'text-slate-700 hover:bg-slate-100'}`}
          >
            {p}
          </button>
        ),
      )}
      <button type="button" className={`${btn} hover:bg-slate-100`} disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
        ›
      </button>
    </nav>
  )
}
