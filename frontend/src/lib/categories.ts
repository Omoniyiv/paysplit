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

// A simple line icon per category (SVG path data, 24x24).
const ICONS: Record<string, string> = {
  savings: 'M5 11a7 6 0 0 1 14 0v3a2 2 0 0 1-2 2h-1l-1 3h-2l-1-2h-2l-1 2H7l-1-3a3 3 0 0 1-1-3zM15 10h.01',
  emergency: 'M3 12h4l3-7 4 14 3-7h4',
  investment: 'M4 19h16M6 16l4-5 3 3 5-7',
  rent: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  bills: 'M7 3h10v18l-2-1-2 1-2-1-2 1-2-1zM9 8h6M9 12h6',
  utilities: 'M13 2 4 14h7l-1 8 9-12h-7z',
  education: 'M3 8l9-4 9 4-9 4zM7 10v5c3 2 7 2 10 0v-5',
  travel: 'M2 16l20-8-4 10-6-3-4 4v-6z',
  family: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c1-4 11-4 12 0M12 20c1-4 9-4 10 0',
  personal: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-5 15-5 16 0',
  salary: 'M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  other: 'M3 7h18v12H3zM16 13h2M3 7l3-4h12l3 4',
}

export function categoryIcon(category: string) {
  return ICONS[category] ?? ICONS.other
}

// Accent colours a user can pick for a wallet (Figma "Accent Color"). Must match the backend list.
export const ACCENTS: Record<string, { label: string; bg: string; fg: string; soft: string }> = {
  green: { label: 'Green', bg: 'bg-green-600', fg: 'text-green-700', soft: 'bg-green-50' },
  orange: { label: 'Orange', bg: 'bg-orange-500', fg: 'text-orange-700', soft: 'bg-orange-50' },
  purple: { label: 'Purple', bg: 'bg-violet-600', fg: 'text-violet-700', soft: 'bg-violet-50' },
  blue: { label: 'Blue', bg: 'bg-sky-600', fg: 'text-sky-700', soft: 'bg-sky-50' },
  teal: { label: 'Teal', bg: 'bg-teal-600', fg: 'text-teal-700', soft: 'bg-teal-50' },
  pink: { label: 'Pink', bg: 'bg-pink-500', fg: 'text-pink-700', soft: 'bg-pink-50' },
  amber: { label: 'Amber', bg: 'bg-amber-500', fg: 'text-amber-800', soft: 'bg-amber-50' },
  slate: { label: 'Slate', bg: 'bg-slate-600', fg: 'text-slate-700', soft: 'bg-slate-100' },
}

// A wallet uses its chosen accent colour, or its category's colour if none was chosen.
export function walletStyle(w: { category: string; accent_color: string | null }) {
  return (w.accent_color && ACCENTS[w.accent_color]) || categoryStyle(w.category)
}
