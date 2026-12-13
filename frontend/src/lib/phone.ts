// Country codes for the phone field's picker (Figma "+1 ▾").
// Nigeria comes first because PaySplit's users are in Nigeria. To offer another country, add a line.
export const DIAL_CODES = [
  { code: '234', short: 'NG', country: 'Nigeria' },
  { code: '233', short: 'GH', country: 'Ghana' },
  { code: '254', short: 'KE', country: 'Kenya' },
  { code: '27', short: 'ZA', country: 'South Africa' },
  { code: '44', short: 'GB', country: 'United Kingdom' },
  { code: '1', short: 'US', country: 'United States / Canada' },
] as const

// Splits a saved number like "+2348031234567" into its country code and the rest.
export function splitPhone(saved: string | null): { code: string; local: string } {
  if (!saved) return { code: '234', local: '' }
  const digits = saved.replace(/^\+/, '')
  // Longest code first, so "+234…" is not mistaken for another code.
  const match = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length).find((d) => digits.startsWith(d.code))
  return match ? { code: match.code, local: digits.slice(match.code.length) } : { code: '234', local: digits }
}

// What the server receives: a Nigerian number as typed (it accepts 0803… or 803…),
// any other country's number with its + code in front.
export function joinPhone(code: string, local: string) {
  const trimmed = local.trim()
  if (!trimmed) return ''
  return code === '234' ? trimmed : `+${code}${trimmed.replace(/[\s()-]/g, '')}`
}
