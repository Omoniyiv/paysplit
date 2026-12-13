import { Link } from 'react-router'

type Step = { title: string; text: string; done: boolean; action?: { label: string; to?: string; onClick?: () => void } }

// Figma "Complete Onboarding": a progress ring and the three steps to a working account.
export function OnboardingCard({ steps }: { steps: Step[] }) {
  const done = steps.filter((s) => s.done).length
  const pct = Math.round((done / steps.length) * 100)
  const r = 42
  const c = 2 * Math.PI * r

  return (
    <section aria-labelledby="onboarding-title" className="rounded-3xl bg-slate-100 p-2">
      <h2 id="onboarding-title" className="px-3 pb-3 pt-2 text-lg text-slate-900">Complete Onboarding</h2>
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 p-5">
          <div>
            <p className="text-2xl font-semibold leading-tight text-slate-900">Complete your account setup</p>
            <p className="mt-2 text-sm text-slate-600">
              Verify your account to upgrade to Tier 2. Unlock splitting and get a dedicated account number.
            </p>
          </div>
          <div className="relative size-28 shrink-0" role="img" aria-label={`${pct}% complete`}>
            <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
              <circle cx="50" cy="50" r={r} fill="none" strokeWidth="14" className="stroke-sky-50" />
              <circle cx="50" cy="50" r={r} fill="none" strokeWidth="14" className="stroke-brand-500"
                strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
            </svg>
            <span className="absolute inset-0 grid place-items-center text-xl text-slate-900" aria-hidden="true">{pct}%</span>
          </div>
        </div>
        <ol className="space-y-3 p-5">
          {steps.map((s) => (
            <li key={s.title} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4">
              <div>
                <p className="text-lg text-slate-900">{s.title}</p>
                <p className="text-sm text-slate-600">{s.text}</p>
              </div>
              {s.done ? (
                <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-500">
                  <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" className="fill-green-600" />
                    <path d="m8 12 3 3 5-6" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Done
                </span>
              ) : s.action?.to ? (
                s.action.to.startsWith('#') ? (
                  <a href={s.action.to} className="shrink-0 rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
                    {s.action.label}
                  </a>
                ) : (
                  <Link to={s.action.to} className="shrink-0 rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
                    {s.action.label}
                  </Link>
                )
              ) : s.action ? (
                <button type="button" onClick={s.action.onClick} className="shrink-0 rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
                  {s.action.label}
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
