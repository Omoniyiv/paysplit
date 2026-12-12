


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

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-NG', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  })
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