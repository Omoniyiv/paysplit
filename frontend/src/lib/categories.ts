// One colour per category, so a wallet or payment looks the same on every screen.
export const CATEGORY_STYLE: Record<string, { bg: string; fg: string; soft: string }> = {
  savings: { bg: 'bg-green-600', fg: 'text-green-700', soft: 'bg-green-50' },
  emergency: { bg: 'bg-orange-500', fg: 'text-orange-700', soft: 'bg-orange-50' },
  investment: { bg: 'bg-violet-600', fg: 'text-violet-700', soft: 'bg-violet-50' },
  rent: { bg: 'bg-sky-600', fg: 'text-sky-700', soft: 'bg-sky-50' },
  bills: { bg: 'bg-amber-500', fg: 'text-amber-800', soft: 'bg-amber-50' },
  utilities: { bg: 'bg-amber-500', fg: 'text-amber-800', soft: 'bg-amber-50' },
  education: { bg: 'bg-indigo-600', fg: 'text-indigo-700', soft: 'bg-indigo-50' },
  travel: { bg: 'bg-teal-600', fg: 'text-teal-700', soft: 'bg-teal-50' },
  family: { bg: 'bg-rose-500', fg: 'text-rose-700', soft: 'bg-rose-50' },
  personal: { bg: 'bg-pink-500', fg: 'text-pink-700', soft: 'bg-pink-50' },
  salary: { bg: 'bg-emerald-600', fg: 'text-emerald-700', soft: 'bg-emerald-50' },
  other: { bg: 'bg-slate-500', fg: 'text-slate-700', soft: 'bg-slate-100' },
}

export function categoryStyle(category: string) {
  return CATEGORY_STYLE[category] ?? CATEGORY_STYLE.other
}
