// Small shared helpers: India time, working days, names and emails.

const IST_MS = 5.5 * 3600 * 1000
const pad = (n) => String(n).padStart(2, '0')

// The current date and time in India, as plain parts.
export function istNow(at = Date.now()) {
  const d = new Date(at + IST_MS)
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    dow: d.getUTCDay() // 0 Sun ... 6 Sat
  }
}
export const istStamp = (at = Date.now()) => { const n = istNow(at); return `${n.date} ${n.hm}` }
export const todayIST = () => istNow().date

const parse = (s) => new Date(`${s}T00:00:00Z`)
const fmt = (d) => d.toISOString().slice(0, 10)
const dowOf = (s) => parse(s).getUTCDay()

export function isWorkingDay(s, holidays = []) {
  const w = dowOf(s)
  return w !== 0 && w !== 6 && !holidays.includes(s)
}
export function addDays(s, n) {
  const d = parse(s)
  d.setUTCDate(d.getUTCDate() + n)
  return fmt(d)
}
// The next working day after s.
export function nextWorkingDay(s, holidays = []) {
  let d = addDays(s, 1)
  while (!isWorkingDay(d, holidays)) d = addDays(d, 1)
  return d
}
// Follow-up date: gap days after the send; a weekend or holiday moves to the next working day.
export function followUpDate(sentOn, gap, holidays = []) {
  let d = addDays(sentOn, gap)
  while (!isWorkingDay(d, holidays)) d = addDays(d, 1)
  return d
}

// The name as it reads in a mail. Research writes "Official name (short name)".
// "JTC Corporation (JTC)" -> "JTC Corporation"; a long official name uses its short form:
// "Singapore Indian Chamber of Commerce and Industry (SICCI)" -> "SICCI".
// Asides are dropped: "NUSX (formerly NUS Enterprise), including BLOCK71" -> "NUSX".
export function orgName(s) {
  const raw = String(s || '').replace(/\s+/g, ' ').trim()
  const shorts = [...raw.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim()).filter((x) => x && !/^(formerly|previously|now|part of|a |an |the )/i.test(x) && x.length <= 30)
  const full = raw.replace(/\s*\([^)]*\)/g, '').split(/,\s*(?:including|incl\.?|part of|formerly|now)\b/i)[0].replace(/\s*,\s*$/, '').replace(/\s+/g, ' ').trim()
  return full.length > 40 && shorts[0] ? shorts[0] : full
}
// The name to greet someone by: "Lala Lala Sample" -> "Lala Lala", "Alex Example" -> "Alex".
// fullName() joins the words inside each half with no-break spaces, so a contact from Apollo keeps its exact split.
// A name typed with plain spaces: three words are read as two given names and a surname, unless the middle one is an initial or "bin", "van"...
const NBSP = '\u00a0'
const glue = (s) => String(s || '').trim().replace(/\s+/g, NBSP)
export const fullName = (first, last) => [glue(first), glue(last)].filter(Boolean).join(' ')
const SURNAME_PART = /^(bin|binte|binti|bte|van|von|de|del|della|der|di|da|dos|al|el|st\.?|[a-z]\.?|[sd]\/o)$/i
export function firstName(s) {
  const parts = String(s || '').replace(/^[ \t\n]+|[ \t\n]+$/g, '').split(/[ \t\n]+/)
  const given = parts.some((p) => p.includes(NBSP)) ? parts[0].split(NBSP)
    : parts.length === 3 && !SURNAME_PART.test(parts[1]) ? parts.slice(0, 2) : parts.slice(0, 1)
  // More than two given names, or a middle initial ("Mary J."): only the first is used.
  return given.length === 2 && !/^[a-z]\.?$/i.test(given[1]) ? given.join(' ') : given[0]
}

export function domainOf(u) {
  const s = String(u || '').trim()
  if (!s || /not confirmed/i.test(s)) return ''
  try { return new URL(/^https?:/i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}
export const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
export const PERSONAL = /@(gmail|googlemail|hotmail|yahoo|outlook|live|icloud|me|aol|proton|protonmail)\./i
// Mail providers and our own companies: an address here never stands for a lead's company.
const SHARED_DOMAINS = /^(?:(?:gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|rocketmail|icloud|me|mac|aol|proton|protonmail|pm|gmx|zoho|yandex|mail|qq|163|126|singnet|starhub|pacific)\.(?:com?|net|org|me|sg|de|ru)(?:\.\w{2})?|(?:.+\.)?(?:msg91|walkover|viasocket)\.\w+)$/i
export const companyDomain = (email) => { const d = String(email || '').toLowerCase().split('@')[1] || ''; return d && !SHARED_DOMAINS.test(d) ? d : '' }
export const firstEmail = (s) => (String(s || '').match(EMAIL_RE) || [''])[0].toLowerCase()

// Lookups by one column, built once, instead of searching the whole list for every row. The first row wins, as with find().
export const indexBy = (rows, col) => { const m = new Map(); for (const r of rows) if (!m.has(r[col])) m.set(r[col], r); return m }
export const groupBy = (rows, keyOf) => { const m = new Map(); for (const r of rows) { const k = keyOf(r); m.has(k) ? m.get(k).push(r) : m.set(k, [r]) } return m }

export const isTrue = (v) => v === true || String(v).toUpperCase() === 'TRUE'
export const shortHash = (s) => {
  let h = 2166136261
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) }
  return (h >>> 0).toString(36)
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Runs a READ again after a temporary error, waiting a little longer each time. Never use it for sending or for adding rows
// (setting the cells of one row to fixed values is safe to repeat).
// RETRY_SCALE=0 removes the waits in the test scripts.
export async function retryRead(fn, temporary, waits, maxMs = 90_000) {
  const startedAt = Date.now()
  for (let i = 0; ; i++) {
    try { return await fn() } catch (e) {
      const wait = waits[i] * Number(process.env.RETRY_SCALE ?? 1)
      if (i >= waits.length || !temporary(e) || Date.now() - startedAt + wait > maxMs) throw e
      await sleep(wait)
    }
  }
}
// Keeps the work of the last minute under a budget: take(cost) waits until there is room.
// take(cost, true) never waits, but still counts (someone is looking at the page).
export function pacer({ budget, windowMs = 60_000, now = Date.now, wait = sleep }) {
  let used = [] // [time, cost]
  return async (cost, hurry = false) => {
    for (;;) {
      const t = now()
      used = used.filter(([at]) => t - at < windowMs)
      if (hurry || !used.length || used.reduce((n, [, c]) => n + c, cost) <= budget) { used.push([t, cost]); return }
      await wait(windowMs - (t - used[0][0]) + 50)
    }
  }
}
export const tempStatus = (s) => s === 429 || s >= 500
