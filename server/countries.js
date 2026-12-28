// The countries this bot works in. One entry = one card on the home page and one set of pages (/sg/leads, /uk/leads).
// ready: false shows the card, but its pages say the country is still being set up.
export const APP_NAME = 'MSG91 Partner Bot'

export const COUNTRIES = [
  { key: 'sg', name: 'Singapore', bot: 'Singapore Bot', code: 'SG', ready: true, timeZone: 'Asia/Singapore', clock: 'SGT', sendIST: '11:30 to 13:30', sendLocal: '14:00 to 16:00', weekend: 'Sat, Sun' },
  { key: 'uk', name: 'United Kingdom', bot: 'UK Bot', code: 'UK', ready: false, timeZone: 'Europe/London', clock: 'UK time', sendIST: '15:00 to 17:00', sendLocal: '09:30 to 11:30', weekend: 'Sat, Sun' }
]
export const countryByKey = (key) => COUNTRIES.find((c) => c.key === key)
export const readyCountries = () => COUNTRIES.filter((c) => c.ready)

// Divides the day's leads equally between the countries that are on; the first ones take what is left over (20 in 3 = 7, 7, 6).
export function shareLeads(total, list = readyCountries()) {
  const base = Math.floor(total / list.length)
  const extra = total % list.length
  return Object.fromEntries(list.map((c, i) => [c.key, base + (i < extra ? 1 : 0)]))
}
