// Slice 4: contacts for each new lead, following CONTACT-FINDING-PLAYBOOK.md.
// Free Apollo people search on the org's domain, pick the best To and Cc by title, reveal only those two.
// Never guesses an email. Counts every reveal against the daily and weekly credit caps.
import { fresh, addRows, updateRow, run } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { getState } from './store.js'
import { todayIST, istNow, addDays, domainOf, firstEmail, PERSONAL, isTrue, groupBy } from './util.js'
import { COUNTRIES, countryOf } from './countries.js'

const STOPPED = ['In conversation', 'Won', 'Lost', 'Rejected']

// Title scoring: who would own or route a startup-programme partnership.
// Mail 1 goes to 1 to 3 people: the best fit in To, up to 2 more in Cc.
export const MAIL1_MAX = 3

const GOOD = [
  [/partnership/i, 10], [/ecosystem/i, 9], [/(programme|program)\s*(manager|director|lead|head)/i, 9],
  [/incubat|accelerat/i, 8], [/startup|start-up/i, 7], [/portfolio/i, 7], [/platform/i, 6],
  [/community/i, 6], [/venture/i, 5], [/innovation|enterprise development/i, 5], [/(programme|program)/i, 4],
  [/(managing|founding|general)\s+partner/i, 6], [/\b(ceo|coo|cso|cpo|chief\s+\w+\s+officer|managing director|executive director|general manager)\b/i, 6],
  [/founder|co-founder/i, 5]
]
const RANK = [[/\b(head|director|lead|vp|vice president|chief)\b/i, 3], [/\bmanager\b/i, 2], [/\b(associate|executive|officer|analyst)\b/i, 1]]
const BAD = /\b(marketing|finance|financial|accountant|accounting|hr|human resources|talent|recruit|admin|legal|counsel|engineer|developer|designer|intern|assistant|procurement|it support)\b/i
const OTHER_MARKET = /\b(spain|portugal|vietnam|indonesia|thailand|malaysia|philippines|japan|korea|china|india|europe|emea|americas|usa|uk|germany|france|middle east|africa|australia|latam|dubai|uae|singapore)\b/gi
export const SENIOR = /\b(founder|co-founder|ceo|coo|chief|chair|chairman|chairperson|board|president|managing director|executive director|managing partner|founding partner|general partner|director|head)\b/i

const IN_COUNTRY = { sg: /singapore/i, uk: /\b(uk|united kingdom|england|scotland|wales|northern ireland|london)\b/i }
const inCountry = (text, place) => (IN_COUNTRY[place.key] || new RegExp(place.name, 'i')).test(text)
export function scoreTitle(title, loc = '', place = COUNTRIES[0]) {
  const t = String(title || '')
  if (!t) return -1
  let s = Math.max(0, ...GOOD.map(([re, w]) => (re.test(t) ? w : 0))) // best match, so one word is not counted twice
  if (s === 0) return BAD.test(t) ? -1 : 0 // only partnerships, ecosystem, programme, startup and CXO titles fit; "Director" alone does not
  s += RANK.reduce((n, [re, w]) => n + (re.test(t) ? w : 0), 0)
  // Lower: people who cover another country, and fundraising or alumni roles (not startup partnerships).
  if ((t.match(OTHER_MARKET) || []).some((w) => !inCountry(w, place))) s -= 8
  if (/fundrais|philanthrop|advancement|alumni relations|donor|executive education|faculty|professor|lecturer/i.test(t)) s -= 6
  if (inCountry(loc, place)) s += 2
  return s
}

const personLoc = (p) => [p.city, p.state, p.country, p.present_raw_address, p.location].filter(Boolean).join(' ')
const personName = (p) => [p.first_name, p.last_name || p.last_name_obfuscated].filter(Boolean).join(' ').trim() || p.name || ''

// Answers from Apollo through viaSocket are mapped loosely: the action has no sample result on record.
// viaSocket's Search_People_by_Filters answers { data: [people], total_entries, ... } (seen 22 Dec 2026).
const peopleOf = (r) => (Array.isArray(r?.data) ? r.data : null) || r?.people || r?.contacts || r?.data?.people || r?.data?.contacts || (Array.isArray(r) ? r : [])

// Apollo knows organisations by their main domain: iie.smu.edu.sg -> smu.edu.sg, asia.antler.co -> antler.co.
const SUFFIX2 = /\.(com|edu|gov|org|net|co|ac)\.[a-z]{2}$/i
export function domainsToTry(domain) {
  const out = [domain]
  let d = domain
  while (d.split('.').length > (SUFFIX2.test(d) ? 3 : 2)) { d = d.split('.').slice(1).join('.'); out.push(d) }
  return out.filter(Boolean)
}
// People in the lead's own country first: global organisations (Antler, Plug and Play, Endeavor) otherwise return staff in other countries.
// Only when nobody fits there are people elsewhere used.
async function searchPeople(place, domain, extra = {}, perPage = 100, { fits = (p) => scoreTitle(p.title) > 0 } = {}) {
  for (const d of domainsToTry(domain)) {
    const ask = (loc) => run('apollo', 'Search_People_by_Filters', 'v3', {
      ...extra, employer_filters: { q_organization_domains_list: d },
      ...(loc ? { person_filters: { ...(extra.person_filters || {}), person_locations: loc } } : {}),
      pagination_settings: { page: 1, per_page: perPage }
    })
    const local = peopleOf(await ask(place.name))
    if (local.some(fits)) return local
    const all = peopleOf(await ask(''))
    if (all.length) return all
  }
  return []
}

// An email at another company (a consultant's own firm, a past employer) is never used.
const rootOf = (d) => { const parts = String(d || '').split('.'); return parts.slice(SUFFIX2.test(d) ? -3 : -2).join('.') }
function sameCompany(email, orgDomain, p) {
  const ed = rootOf(email.split('@')[1] || '')
  const known = [orgDomain, domainOf(p.organization?.primary_domain || ''), domainOf(p.organization?.website_url || '')].filter(Boolean).map(rootOf)
  return known.includes(ed)
}
const matchOf = (r) => r?.person || r?.matches?.[0] || r?.people?.[0] || r?.data?.person || r?.data?.matches?.[0] || (r?.email !== undefined ? r : null)

// Credits used, from the Runs tab (Contacts runs record their credits).
// The dashboard passes the saved copy; the job always reads again before it spends.
export async function creditsUsed(read = fresh) {
  const runs = await read('Runs')
  const today = todayIST()
  const d = istNow()
  const weekStart = addDays(today, -((d.dow + 6) % 7)) // Monday
  let day = 0
  let week = 0
  for (const r of runs) {
    if (r.Type !== 'Contacts') continue
    const n = Number(r['Apollo credits']) || 0
    const on = String(r.Started || '').slice(0, 10)
    if (on === today) day += n
    if (on >= weekStart) week += n
  }
  return { day, week }
}

class Budget {
  constructor(used, st) { this.day = used.day; this.week = used.week; this.st = st; this.spent = 0 }
  canSpend() { return this.day + 1 <= this.st.apolloCreditsPerDay && this.week + 1 <= this.st.apolloCreditsPerWeek }
  spend() { this.day++; this.week++; this.spent++ }
}

async function reveal(candidate, orgDomain, budget) {
  if (!budget.canSpend()) return { capped: true }
  budget.spend()
  const r = await run('apollo', 'Find_People_by_Identifiers', 'v2', { details: { id: String(candidate.id) }, reveal_personal_emails: false })
  const p = matchOf(r)
  if (!p) return { none: true }
  const email = String(p.email || '').toLowerCase()
  const status = String(p.email_status || '').toLowerCase()
  const current = (p.employment_history || []).find((e) => e.current)
  const pDomain = domainOf(p.organization?.primary_domain || p.organization?.website_url || '')
  const left = current && pDomain && orgDomain && pDomain !== orgDomain && !pDomain.endsWith('.' + orgDomain) && !orgDomain.endsWith('.' + pDomain)
  return {
    name: personName(p) || personName(candidate),
    title: p.title || candidate.title || '',
    linkedin: p.linkedin_url || '',
    email: !email || /not_unlocked|domain\.com$/.test(email) || PERSONAL.test(email) ? '' : email,
    otherCompany: !!email && !sameCompany(email, orgDomain, p),
    status: left ? 'left' : status === 'verified' ? 'verified' : /accept|catch/.test(status) ? 'catch-all' : status ? 'unverified' : '',
    based: personLoc(p)
  }
}

// Finds To + Cc for one lead. Returns rows for the Contacts tab and a note.
async function contactsForLead(master, budget) {
  const orgId = master['Org ID']
  const place = countryOf(orgId)
  const domain = domainOf(master.Website)
  const out = []
  const notes = []
  let candidates = []
  if (domain) {
    candidates = (await searchPeople(place, domain))
      .map((p) => ({ ...p, score: scoreTitle(p.title, personLoc(p), place) }))
      .filter((p) => p.id && p.score > 0)
      .sort((a, b) => b.score - a.score)
  } else notes.push('no website domain')

  const later = [] // emails at another domain: never the To, a Cc only when nobody else fits
  for (const c of candidates) {
    if (out.length >= MAIL1_MAX || out.length + later.length >= MAIL1_MAX + 2) break
    const got = await reveal(c, domain, budget)
    if (got.capped) { notes.push('credit cap reached'); break }
    if (got.none || !got.email) continue
    if (got.status === 'left') { notes.push(`${got.name} has left`); continue }
    if (got.status === 'unverified') { notes.push(`${got.name}: email not verified, not used`); continue }
    if (out.some((o) => o.Email === got.email) || later.some((o) => o.Email === got.email)) continue
    ;(got.otherCompany ? later : out).push({
      'Org ID': orgId, Name: got.name, Title: got.title + (got.based && !inCountry(got.based, place) ? ` (based in ${got.based})` : ''),
      Email: got.email, Role: 'Cc', LinkedIn: got.linkedin, Source: 'Apollo',
      'Email status': got.status, 'Found on': todayIST(), 'Apollo credits used': 1
    })
    if (got.otherCompany) notes.push(`${got.name}: email at another domain, kept as a last resort`)
  }
  for (const l of later) if (out.length && out.length < MAIL1_MAX) out.push(l)
  if (!out.length && later.length) out.push(...later.slice(0, MAIL1_MAX))
  out.forEach((o, i) => { o.Role = i === 0 ? 'To' : 'Cc' })

  if (!out.length) {
    const pub = firstEmail(master['Public email / contact form'])
    if (pub && !PERSONAL.test(pub)) {
      out.push({ 'Org ID': orgId, Name: '', Title: 'Public inbox', Email: pub, Role: 'To', LinkedIn: '', Source: 'Public', 'Email status': '', 'Found on': todayIST(), 'Apollo credits used': 0 })
      notes.push(`public email only, Hunter check: ${domain || 'no domain'}`)
    } else notes.push(`no contact found, Hunter check: ${domain || 'no domain'}`)
  }
  return { rows: out, notes }
}

// Senior Cc for Mail 4 ("Hi [First Name] and [Organisation] team"): one senior person not on the thread yet.
async function seniorFor(master, have, budget) {
  const place = countryOf(master['Org ID'])
  const domain = domainOf(master.Website)
  if (!domain) return { notes: ['no domain for senior Cc'] }
  const seniors = await searchPeople(place, domain, { person_filters: { person_seniorities: ['owner', 'founder', 'c_suite', 'partner', 'vp', 'head', 'director'] } }, 50)
  const haveNames = new Set(have.map((c) => c.Name.toLowerCase().split(' ')[0]))
  const notOnThread = (p) => p.id && !haveNames.has(String(p.first_name || '').toLowerCase())
  let pick = seniors.filter((p) => notOnThread(p) && SENIOR.test(p.title || ''))
  if (!pick.length) {
    // No senior person left (for example the CXO is already on the thread): the most appropriate person not on it yet.
    pick = (await searchPeople(place, domain)).filter(notOnThread).map((p) => ({ ...p, score: scoreTitle(p.title, personLoc(p), place) })).filter((p) => p.score > 0).sort((a, b) => b.score - a.score)
  }
  for (const c of pick.slice(0, 2)) {
    const got = await reveal(c, domain, budget)
    if (got.capped) return { notes: ['credit cap reached'] }
    if (!got.email || got.status === 'left' || got.status === 'unverified' || have.some((h) => h.Email === got.email)) continue
    return {
      row: { 'Org ID': master['Org ID'], Name: got.name, Title: got.title, Email: got.email, Role: 'Senior Cc', LinkedIn: got.linkedin, Source: 'Apollo', 'Email status': got.status, 'Found on': todayIST(), 'Apollo credits used': 1 },
      notes: []
    }
  }
  return { notes: ['no suitable senior or other person; thread kept as it is'] }
}

const emailCell = (cs) => cs.filter((c) => c.Email).map((c) => `${c.Email} (${[c.Name, c.Title].filter(Boolean).join(', ') || c.Role})`).join('\n')

// The job. deadline keeps it inside Embarko's 5-minute call limit.
export async function findContacts({ deadline = Date.now() + 4 * 60_000 } = {}) {
  const st = getState().settings
  const [outreach, masterRows, contacts] = await Promise.all([fresh('Outreach'), fresh('Partner Master'), fresh('Contacts')])
  const master = Object.fromEntries(masterRows.map((m) => [m['Org ID'], m]))
  const contactsOf = groupBy(contacts, (c) => c['Org ID'])
  const byOrg = (id) => contactsOf.get(id) || []
  const budget = new Budget(await creditsUsed(), st)
  let leads = 0
  const notes = []

  const live = outreach.filter((o) => !isTrue(o['Do not contact']) && !STOPPED.includes(o['Org Stage']))
  // 1. New leads with no contacts yet.
  // A lead already searched with no result ("Hunter check" in its Stage Note) is not searched again: a person takes over.
  for (const o of live.filter((x) => x['Org Stage'] === 'New' && !byOrg(x['Org ID']).length && !/Hunter check/i.test(x['Stage Note'] || ''))) {
    if (Date.now() > deadline) { notes.push('time limit: the rest next run'); break }
    const m = master[o['Org ID']]
    if (!m) continue
    const { rows, notes: n } = await contactsForLead(m, budget)
    if (rows.length) await addRows('Contacts', rows)
    await updateRow('Outreach', o._rowNumber, {
      "Email Id's": emailCell(rows), LinkedIn: rows.find((r) => r.LinkedIn)?.LinkedIn,
      'Stage Note': n.join('; ') || `Contacts found: ${rows.length}`
    })
    if (n.some((x) => /Hunter check/.test(x))) {
      await raiseAlert({ id: `C-${o['Org ID']}`, orgId: o['Org ID'], type: 'Failure', summary: `${m.Organisation}: ${n.join('; ')}` })
    }
    leads++
    if (n.includes('credit cap reached')) { notes.push('Apollo credit cap reached'); break }
  }
  // 2. Senior Cc for leads whose next mail is Mail 4.
  for (const o of live.filter((x) => x['Next mail'] === 'Mail 4')) {
    if (Date.now() > deadline || !budget.canSpend()) break
    const have = byOrg(o['Org ID'])
    if (have.some((c) => c.Role === 'Senior Cc') || /senior Cc/i.test(o['Stage Note'] || '')) continue
    const m = master[o['Org ID']]
    if (!m) continue
    const { row, notes: n } = await seniorFor(m, have, budget)
    if (row) await addRows('Contacts', [row])
    await updateRow('Outreach', o._rowNumber, { 'Stage Note': row ? `Senior Cc added: ${row.Name}` : `No senior Cc: ${n.join('; ')}` })
    leads++
  }

  return { count: leads, credits: budget.spent, summary: `${leads} leads checked, ${budget.spent} Apollo credits`, note: notes.join('; ') }
}
