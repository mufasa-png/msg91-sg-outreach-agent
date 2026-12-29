// Another team's outreach sheet: we never mail an organisation it already mails. It is only read, never written.
// Set OTHER_OUTREACH_SHEET_ID to its spreadsheet id (first tab: Organisation, Org Website, Email). Empty = no check.
import { readRows, fresh, updateRow } from './sheet.js'
import { groupBy, indexBy, isTrue, istStamp } from './util.js'

export const otherOutreachOn = () => !!process.env.OTHER_OUTREACH_SHEET_ID
export const TAKEN = 'Already contacted by the other team'

const words = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
const site = (u) => {
  try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}
// Same name, or one name inside the other as whole words ("The FinLab" in "UOB The FinLab"). Short names must be equal.
const sameName = (a, b) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 8 && (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `))))

export function matcher(rows) {
  const list = rows.filter((r) => words(r.Organisation)).map((r) => ({ name: r.Organisation, website: r['Org Website'] || '', words: words(r.Organisation), site: site(r['Org Website']), email: String(r.Email || '').trim().toLowerCase() }))
  return {
    list,
    find({ name, website, emails = [] }) {
      const [n, w] = [words(name), site(website)]
      return list.find((x) => (w.includes('.') && w === x.site) || sameName(n, x.words) || (x.email && emails.includes(x.email)))
    }
  }
}

let saved = null
export async function otherOutreach(maxAgeMs = 5 * 60_000) {
  if (!otherOutreachOn()) return null
  if (saved && Date.now() - saved.at < maxAgeMs) return saved.m
  const rows = await readRows('', { id: process.env.OTHER_OUTREACH_SHEET_ID, tab: process.env.OTHER_OUTREACH_TAB_ID || '0' })
  if (!rows.length || !('Organisation' in rows[0])) throw new Error('the list is empty or has no Organisation column')
  saved = { at: Date.now(), m: matcher(rows) }
  return saved.m
}

// Leads not mailed yet that the other team already contacted: ticked "Do not contact", and their unsent mails are skipped.
// To undo it, untick the box and set the mail back to Draft: a lead with the note is not held a second time. Returns how many leads were held.
export async function holdTaken({ deadline = Date.now() + 2 * 60_000 } = {}) {
  const other = await otherOutreach()
  if (!other) return 0
  const [outreach, master, contacts, mails] = await Promise.all([fresh('Outreach'), fresh('Partner Master'), fresh('Contacts'), fresh('Mails')])
  const masterById = indexBy(master, 'Org ID')
  const contactsOf = groupBy(contacts, (c) => c['Org ID'])
  const mailsOf = groupBy(mails, (m) => m['Org ID'])
  let n = 0
  for (const o of outreach) {
    if (o['Org Stage'] !== 'New' || isTrue(o['Do not contact']) || String(o['Stage Note'] || '').startsWith(TAKEN)) continue
    const emails = (contactsOf.get(o['Org ID']) || []).filter((c) => c.Role !== 'Not used').map((c) => String(c.Email).toLowerCase())
    const hit = other.find({ name: o.Organisation, website: masterById.get(o['Org ID'])?.Website, emails })
    if (!hit) continue
    if (Date.now() > deadline) throw new Error('not enough time to hold every organisation of the other team; the next run goes on')
    for (const m of mailsOf.get(o['Org ID']) || []) if (['Draft', 'Approved'].includes(m.Status)) await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: TAKEN })
    await updateRow('Outreach', o._rowNumber, { 'Stage Note': `${TAKEN}: ${hit.name}`, 'Last update': istStamp() })
    await updateRow('Outreach', o._rowNumber, { 'Do not contact': 'TRUE' }, { raw: false })
    n++
  }
  return n
}
