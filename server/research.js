// Research batches from GitHub Actions: check them, drop duplicates, give IDs and owners, write them to the sheet.
import crypto from 'node:crypto'
import { readRows, addRows } from './sheet.js'
import { addAudit, getState, update, OWNERS } from './store.js'
import { LISTS } from './sheet-schema.js'
import { istNow, todayIST } from './util.js'
import { raiseAlert } from './alerts.js'
import { COUNTRIES, isOn, leadsPerDay, countryOf } from './countries.js'
import { otherOutreach } from './other-outreach.js'

const REPO = 'mufasa-png/msg91-sg-outreach-agent'

// GitHub calls these endpoints with a shared token (RESEARCH_TOKEN), never with the login cookie.
export function requireResearchToken(req, res, next) {
  const want = process.env.RESEARCH_TOKEN
  const got = (req.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const ok = want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))
  if (!ok) return res.status(401).json({ error: 'unauthorized' })
  next()
}

const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '')
const domain = (u) => {
  try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}
const isUrl = (u) => /^https?:\/\/\S+\.\S+/i.test(String(u || '').trim())
const uncertain = (s) => /\[uncertain\]/i.test(String(s || ''))
const today = todayIST

// Asks GitHub to start today's research, once a day from 06:00 India time, Monday to Wednesday. Needs GITHUB_RUN_TOKEN
// (a key for this one repository that may start its workflows). Without it GitHub's own, less exact, timer does the job.
export async function startResearch() {
  const { hm, dow, date } = istNow()
  const st = getState()
  if (!process.env.GITHUB_RUN_TOKEN || !st.settings.researchOn || !isOn(COUNTRIES[0]) || dow < 1 || dow > 3 || hm > '12:00' || st.researchAskedOn === date) return false
  if ((await knownOrgs()).foundToday) return false
  update((s) => { s.researchAskedOn = date })
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/research.yml/dispatches`, {
      method: 'POST', signal: AbortSignal.timeout(20_000),
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GITHUB_RUN_TOKEN}`, 'user-agent': 'partner-bot' },
      body: JSON.stringify({ ref: 'main', inputs: { daily: 'true' } })
    })
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
    addAudit('schedule', 'Asked GitHub to start the daily research')
    return true
  } catch (e) {
    addAudit('schedule', `Could not start the research: ${e.message}`)
    await raiseAlert({ id: `RS-${date}`, type: 'Failure', summary: `The app could not start the research on GitHub (${e.message}). GitHub's own timer will still try.` })
    return false
  }
}

const masterOf = async (c) => (await readRows('Partner Master')).filter((r) => countryOf(r['Org ID']) === c)
// The other team's list, or null when it cannot be read now: contacts and sending check it again, and those wait for it.
const others = () => otherOutreach().catch((e) => { console.error('other outreach list:', e.message); return null })

// What research must avoid: every organisation already in the sheet, dropped ones included, and those another team already mails.
export async function knownOrgs(c = COUNTRIES[0]) {
  const [rows, other] = c.ready ? await Promise.all([masterOf(c), others()]) : [[], null]
  return {
    count: rows.length,
    on: getState().settings.researchOn && isOn(c), // Settings, Daily research: a scheduled run stops itself when this is false
    want: leadsPerDay(c), // new leads a day for this country; GitHub keeps researching until this many are accepted
    // How many organisations today's research already added: GitHub's later starts skip themselves when this is above 0.
    foundToday: rows.filter((r) => String(r['Found on'] || '').slice(0, 10) === today()).length,
    orgs: [...rows.map((r) => ({ id: r['Org ID'], name: r.Organisation, website: r.Website, tier: r['Fit Tier'] })),
      ...(other?.list || []).map((x) => ({ id: '-', name: x.name, website: x.website, tier: 'Taken' }))]
  }
}

function check(lead, seen) {
  const why = []
  const tier = String(lead.fitTier || '').trim()
  if (!String(lead.organisation || '').trim()) why.push('no organisation name')
  if (uncertain(lead.organisation)) why.push('organisation name uncertain')
  if (!LISTS.Type.includes(lead.type)) why.push(`type "${lead.type}" is not on the list`)
  if (!LISTS['Fit Tier'].includes(tier)) why.push(`fit tier "${tier}" is not on the list`)
  const sources = (Array.isArray(lead.sources) ? lead.sources : String(lead.sources || '').split(';')).map((s) => s.trim()).filter(isUrl)
  if (!sources.length) why.push('no source URL')
  if (tier !== 'Drop') {
    for (const [k, label] of [['targetAudience', 'target audience'], ['programmeDetail', 'programme detail']]) {
      if (!String(lead[k] || '').trim()) why.push(`no ${label}`)
      else if (uncertain(lead[k])) why.push(`${label} uncertain`)
    }
    if (!isUrl(lead.detailSourceUrl)) why.push('no detail source URL')
    if (!String(lead.fitReason || '').trim()) why.push('no fit reason')
  }
  const keys = [norm(lead.organisation), domain(lead.website)].filter(Boolean)
  if (keys.some((k) => seen.has(k))) why.push('already in the sheet or twice in this batch')
  return { why, sources, tier, keys }
}

// Checks a batch and writes the good rows. Returns what was accepted and rejected, with reasons.
export async function ingestBatch(body, c = COUNTRIES[0]) {
  if (!isOn(c)) throw new Error(`${c.bot} is off`)
  const startedAt = body.startedAt || new Date().toISOString()
  const leads = Array.isArray(body.leads) ? body.leads : []
  const [master, other] = await Promise.all([masterOf(c), others()])
  const seen = new Set(master.flatMap((r) => [norm(r.Organisation), domain(r.Website)]).filter(Boolean))

  let nextNum = 1 + Math.max(0, ...master.map((r) => Number(String(r['Org ID'] || '').replace(/\D/g, '')) || 0))
  // Owners go round robin over real leads, continuing after the last owner in the sheet.
  const lastOwner = [...master].reverse().find((r) => r.Owner)?.Owner
  let ownerIdx = OWNERS.findIndex((o) => o.short === lastOwner)

  const accepted = []
  const rejected = []
  const ordered = [...leads].sort((a, b) => LISTS['Fit Tier'].indexOf(a.fitTier) - LISTS['Fit Tier'].indexOf(b.fitTier))
  for (const lead of ordered) {
    const { why, sources, tier, keys } = check(lead, seen)
    const taken = other?.find({ name: lead.organisation, website: lead.website })
    if (taken) why.push(`already contacted by the other team (${taken.name})`)
    if (why.length) { rejected.push({ organisation: lead.organisation || '(none)', why }); continue }
    keys.forEach((k) => seen.add(k))
    const id = `${c.idPrefix}${String(nextNum++).padStart(3, '0')}`
    const owner = tier === 'Drop' ? '' : OWNERS[(ownerIdx = (ownerIdx + 1) % OWNERS.length)].short
    accepted.push({ id, owner, tier, lead, sources })
  }

  const day = today()
  await addRows('Partner Master', accepted.map(({ id, owner, tier, lead, sources }) => ({
    'Org ID': id,
    Organisation: lead.organisation,
    'Programme / unit': lead.programme || '',
    Type: lead.type,
    Country: c.name,
    Website: lead.website || 'not confirmed',
    'Fit Tier': tier,
    'Fit Reason': lead.fitReason || '',
    'Public email / contact form': lead.publicContact || 'None found',
    Source: [...new Set([lead.detailSourceUrl, ...sources].filter(isUrl))].join(' ; '), // the page behind the Mail 1 detail comes first
    Owner: owner,
    'Target audience': lead.targetAudience || '',
    'Programme detail': lead.programmeDetail || '',
    'Found on': day
  })))
  const real = accepted.filter((a) => a.tier !== 'Drop')
  await addRows('Outreach', real.map(({ id, owner, lead }) => ({
    'Org ID': id,
    Organisation: lead.organisation,
    Country: c.name,
    Owner: owner,
    'Org Stage': 'New',
    'Follow-ups sent': 'Not sent',
    'Next mail': 'Mail 1',
    'Next mail date': day,
    'Last update': new Date().toISOString().replace('T', ' ').slice(0, 16)
  })))

  const result = {
    accepted: accepted.map((a) => ({ id: a.id, organisation: a.lead.organisation, tier: a.tier, owner: a.owner })),
    rejected
  }
  await logRun({
    type: 'Research', startedAt, ok: true, count: real.length,
    error: rejected.length ? `Rejected ${rejected.length}: ` + rejected.map((r) => `${r.organisation} (${r.why.join(', ')})`).join('; ') : ''
  })
  addAudit('research', `${c.name} batch: ${real.length} new leads, ${accepted.length - real.length} drops, ${rejected.length} rejected (${real.length + master.filter((r) => String(r['Found on'] || '').startsWith(day) && r['Fit Tier'] !== 'Drop').length} of ${leadsPerDay(c)} today)`)
  return result
}

export async function logRun({ type, startedAt, ok, count = 0, credits = '', error = '' }) {
  const fmt = (d) => new Date(d).toISOString().replace('T', ' ').slice(0, 16)
  await addRows('Runs', [{
    'Run ID': `${type.slice(0, 3).toUpperCase()}-${Date.now().toString(36)}`,
    Type: type,
    Started: fmt(startedAt),
    Finished: fmt(Date.now()),
    Result: ok ? 'OK' : 'Failed',
    Count: count,
    'Apollo credits': credits,
    Error: String(error).slice(0, 1000)
  }])
}
