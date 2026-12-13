


// Money arrives from the server as whole kobo (integers). We only turn it into naira for display.
const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' })

export function formatNaira(kobo: number) {
  return naira.format(kobo / 100)
}

// "2026-12-25" → "Fri, 25 Dec 2026". Built from parts so the browser's timezone can't shift the day.
export function formatDay(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-NG', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  })
}

// Figma's table dates: "Nov 21, 2025 | 12:00PM".
export function formatDateTime(iso: string) {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }).replace(' ', '')
  return `${formatDate(iso)} | ${time}`
}

// Figma's short date: "Nov 21, 2025".
export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function humanize(s: string) {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// "150,000.50" → 15000050 kobo. Returns null if it isn't a valid amount.
// Done with text, not decimals, because 0.1 + 0.2 is not exactly 0.3 in computers.
export function parseNaira(input: string): number | null {
  const s = input.replace(/[,\s₦]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  const kobo = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return Number.isSafeInteger(kobo) ? kobo : null
}

// 50000050 → "500000.50" for putting back into an input box.
export function koboToInput(kobo: number) {
  const naira = Math.floor(kobo / 100)
  const rest = kobo % 100
  return rest ? `${naira}.${String(rest).padStart(2, '0')}` : String(naira)
}


// Percentages travel as basis points: 1% = 100 bps, 12.5% = 1250 bps, 100% = 10000 bps.
// "12.5" → 1250. Returns null unless it's between 0.01 and 100.
export function parsePercent(input: string): number | null {
  const s = input.replace(/[%\s]/g, '')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return bps >= 1 && bps <= 10000 ? bps : null
}

// 1250 → "12.5", 1000 → "10"
export function bpsToInput(bps: number) {
  const whole = Math.floor(bps / 100)
  const rest = bps % 100
  return rest ? `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}` : String(whole)
}

export function formatBps(bps: number) {
  return `${bpsToInput(bps)}%`
}

// 6500000 kobo → "₦65K": short labels for chart axes.
const compact = new Intl.NumberFormat('en-NG', { notation: 'compact', maximumFractionDigits: 1 })
export function formatNairaCompact(kobo: number) {
  return (kobo < 0 ? '-₦' : '₦') + compact.format(Math.abs(kobo) / 100)
}

// "2026-12" → "Dec 26"
export function formatMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-NG', { month: 'short', year: '2-digit' })
}

// 1 → "1st", 22 → "22nd", 28 → "28th"
export function ordinal(d: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = d % 100
  return d + (s[(v - 20) % 10] || s[v] || s[0])
}
