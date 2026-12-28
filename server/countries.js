// The countries this bot works in. One entry = one card on the home page and one set of pages (/sg/leads, /uk/leads).
// Every page and job is shared: a new country only needs an entry here, its flag (creatures.js) and its two sheet tabs.
import { getState } from './store.js'

export const APP_NAME = 'MSG91 Partner Bot'

// idPrefix: its Org IDs (S001, UK001) say which country a row belongs to.
// tabs: the ids of its own Partner Master and Outreach tabs; null = not made yet, so it cannot be turned on.
// window: when its mails go out, in its own local time.
export const COUNTRIES = [
  { key: 'sg', name: 'Singapore', bot: 'Singapore Bot', idPrefix: 'S', tabs: { 'Partner Master': '0', Outreach: '1027173225' }, timeZone: 'Asia/Singapore', clock: 'SGT', window: ['14:00', '16:00'], weekend: 'Sat, Sun' },
  { key: 'uk', name: 'United Kingdom', the: 'the ', bot: 'UK Bot', idPrefix: 'UK', tabs: null, timeZone: 'Europe/London', clock: 'UK time', window: ['09:30', '11:30'], weekend: 'Sat, Sun' }
]
export const countryByKey = (key) => COUNTRIES.find((c) => c.key === key)
// On or off is a switch in Settings, Countries. Off: no research, contacts, drafts, sending or reply checks for it.
export const isOn = (c) => !!c.tabs && getState().settings.countriesOn.includes(c.key)
export const countriesOn = () => { const on = getState().settings.countriesOn; return COUNTRIES.filter((c) => c.tabs && on.includes(c.key)) }

// The country of a row, from its Org ID. Rows without one (agent problems) show under the first country.
const BY_PREFIX = new Map(COUNTRIES.map((c) => [c.idPrefix, c]))
export const countryOf = (orgId) => BY_PREFIX.get(String(orgId || '').match(/^[A-Z]+/)?.[0]) || COUNTRIES[0]

// Divides the day's leads equally between the countries that are on; the first ones take what is left over (20 in 3 = 7, 7, 6).
export function shareLeads(total, list = countriesOn()) {
  if (!list.length) return {}
  const base = Math.floor(total / list.length)
  const extra = total % list.length
  return Object.fromEntries(list.map((c, i) => [c.key, base + (i < extra ? 1 : 0)]))
}
// Leads a day for one country; for one that is off, what it would get once it is on.
export const leadsPerDay = (c, total = getState().settings.researchPerDay) => shareLeads(total, COUNTRIES.filter((x) => x === c || isOn(x)))[c.key]

// ---------- sending window: kept in local time, so UK summer time needs no change ----------
const mins = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3))
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const clocks = {}
const localMins = (timeZone, at) => mins((clocks[timeZone] ??= new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).format(at))

// 'open' during the window, 'after' for the 25 minutes that follow (late drafts move on), otherwise ''.
export function windowNow(c, at = Date.now()) {
  const now = localMins(c.timeZone, at)
  const [from, to] = c.window.map(mins)
  return now >= from && now <= to ? 'open' : now > to && now <= to + 25 ? 'after' : ''
}
// True once today's window has closed: a new mail can only go on the next working day.
export const windowOver = (c, at = Date.now()) => localMins(c.timeZone, at) > mins(c.window[1])
// The same window on the clock in India, and the approval cut-off 15 minutes before it.
export function windowIST(c, at = Date.now()) {
  const ahead = localMins('Asia/Kolkata', at) - localMins(c.timeZone, at)
  const [from, to] = c.window.map((w) => (mins(w) + ahead + 2880) % 1440)
  return { from: hhmm(from), to: hhmm(to), cutoff: hhmm(from - 15) }
}
