export function LogoMark({ className = 'size-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path d="M12 3h16l9 9v16l-9 9H12l-9-9V12z" fill="currentColor" />
      <path d="M35 5 5 35" stroke="white" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  )
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold ${dark ? 'text-white' : 'text-slate-900'}`}>
      <LogoMark className="size-7 text-brand-500" />
      Paysplit
    </span>
  )
}