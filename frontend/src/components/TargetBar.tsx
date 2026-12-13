// Figma's wallet target bar: a dark striped fill with a round knob where the progress ends.
export function TargetBar({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="relative mt-2 h-4 rounded-full bg-white/70" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div
        className="h-full rounded-full"
        style={{ width: `${pct}%`, backgroundImage: 'repeating-linear-gradient(135deg, #1e293b 0 4px, #475569 4px 7px)' }}
      />
      <span
        className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-300 bg-gradient-to-b from-white to-slate-300 shadow"
        style={{ left: `${Math.max(3, pct)}%` }}
        aria-hidden="true"
      />
    </div>
  )
}
