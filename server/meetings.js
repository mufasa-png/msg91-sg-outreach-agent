// Meetings booked. Every 15 minutes (with the reply check) the app reads the Discovery Call bookings
// on the tiger@msg91.com Calendly account, matches each booker to a lead, and updates the pipeline.
// The existing viaSocket flow that posts bookings to Slack is not touched; this only reads Calendly.
import { fresh, addRows, updateRow, run } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { istStamp, domainOf, PERSONAL, orgName } from './util.js'

export const EVENT_NAME = /msg91\s*for\s*startups.*discovery\s*call/i
const listOf = (r) => (Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [])
const tail = (uri) => String(uri || '').split('/').filter(Boolean).pop() || ''
const at = (iso) => (iso ? istStamp(Date.parse(iso)) : '')
const low = (s) => String(s || '').trim().toLowerCase()

// Which lead a booking belongs to, or null. Order: contact email, company domain,
// a reply from that address (Alerts), then the organisation name typed in the booking form.
export function matchBooking(b, { contacts, master, alerts }) {
  const email = low(b.email)
  if (!email) return null
  const c = contacts.find((x) => low(x.Email) === email)
  if (c) return { orgId: c['Org ID'], by: 'Contact email' }

  const dom = email.split('@')[1] || ''
  if (dom && !PERSONAL.test(email)) {
    const m = master.find((x) => domainOf(x.Website) === dom)
    if (m) return { orgId: m['Org ID'], by: 'Website domain' }
    const cd = contacts.find((x) => !PERSONAL.test(x.Email || '') && low(x.Email).split('@')[1] === dom)
    if (cd) return { orgId: cd['Org ID'], by: 'Contact domain' }
  }

  const a = alerts.find((x) => x['Org ID'] && x.Type !== 'Possible reply' && low(x.From) === email)
  if (a) return { orgId: a['Org ID'], by: 'Email of an earlier reply' }

  const answers = (b.questions_and_answers || []).map((q) => low(q.answer)).join(' | ')
  if (answers) {
    const m = master.find((x) => { const n = low(orgName(x.Organisation)); return n.length >= 4 && answers.includes(n) })
    if (m) return { orgId: m['Org ID'], by: 'Organisation name in booking form' }
  }
  return null
}

export async function checkMeetings() {
  const now = Date.now()
  const r = await run('calendly', 'List_Scheduled_Events', 'v2', {
    scope: 'personal', status: 'all', sort_order: 'start_time:asc', max_records: 100,
    date_range: { min_start_time: new Date(now - 3 * 864e5).toISOString(), max_start_time: new Date(now + 90 * 864e5).toISOString() }
  })
  const bookings = listOf(r).filter((b) => EVENT_NAME.test(b.event_name || ''))
  if (!bookings.length) return { count: 0, summary: 'No Discovery Call bookings' }

  const [meetings, outreach, contacts, master, alerts] = await Promise.all([fresh('Meetings'), fresh('Outreach'), fresh('Contacts'), fresh('Partner Master'), fresh('Alerts')])
  const byId = new Map(meetings.map((m) => [String(m['Meeting ID']), m]))
  const lead = (orgId) => outreach.find((o) => o['Org ID'] === orgId)
  const stamp = istStamp()
  const notes = { added: 0, rescheduled: 0, cancelled: 0, done: 0, unmatched: 0 }

  // Meeting date on the lead is the day the meeting takes place, not the day it was booked.
  const updateLead = async (o, fields, meetingDate) => {
    if (!o) return
    await updateRow('Outreach', o._rowNumber, { ...fields, 'Last update': stamp })
    if (meetingDate) await updateRow('Outreach', o._rowNumber, { 'Meeting date': meetingDate }, { raw: meetingDate === ' ' })
  }
  const joinUrl = async (b) => {
    try { return (await run('calendly', 'Get_Event_Details', 'v3', { event_id: b.event_id || tail(b.event) }))?.resource?.location?.join_url || '' } catch { return '' }
  }

  for (const b of bookings) {
    const id = String(b.id || tail(b.uri))
    const row = byId.get(id)
    const cancelled = b.status === 'canceled' || b.event_status === 'canceled'

    if (cancelled) {
      // A reschedule cancels the old booking; the new one carries old_invitee and is handled below.
      if (b.rescheduled || b.new_invitee) continue
      if (row && row.Status !== 'Cancelled') {
        await updateRow('Meetings', row._rowNumber, { Status: 'Cancelled', 'Last update': stamp })
        await updateLead(lead(row['Org ID']), { 'Stage Note': `Meeting on ${row['Meeting time (IST)']} cancelled${b.cancellation_reason ? ': ' + b.cancellation_reason : ''}` }, ' ')
        await raiseAlert({ id: `MC-${id}`, orgId: row['Org ID'], type: 'Meeting', from: b.email, summary: `${row.Organisation}: ${b.name || b.email} cancelled the meeting on ${row['Meeting time (IST)']} IST.` })
        notes.cancelled++
      }
      continue
    }

    if (row) {
      if (row.Status === 'Upcoming' && Date.parse(b.end_time) < now) {
        await updateRow('Meetings', row._rowNumber, { Status: 'Done', 'Last update': stamp })
        notes.done++
      }
      continue
    }

    // A new booking, or the new half of a reschedule.
    const old = b.old_invitee && byId.get(tail(b.old_invitee))
    if (old) {
      const when = at(b.start_time)
      await updateRow('Meetings', old._rowNumber, { 'Meeting ID': id, 'Meeting time (IST)': when, Status: 'Upcoming', 'Join link': await joinUrl(b), 'Last update': stamp })
      await updateLead(lead(old['Org ID']), { 'Stage Note': `Meeting moved to ${when} IST` }, when.slice(0, 10))
      await raiseAlert({ id: `MR-${id}`, orgId: old['Org ID'], type: 'Meeting', from: b.email, summary: `${old.Organisation}: ${b.name || b.email} moved the meeting to ${when} IST.` })
      byId.set(id, old)
      notes.rescheduled++
      continue
    }

    const match = matchBooking(b, { contacts, master, alerts })
    if (!match) { notes.unmatched++; continue } // not one of our leads (UAE or other)
    const o = lead(match.orgId)
    const org = master.find((m) => m['Org ID'] === match.orgId) || {}
    const when = at(b.start_time)
    const meeting = {
      'Meeting ID': id, 'Org ID': match.orgId, Organisation: org.Organisation || o?.Organisation || '', Owner: o?.Owner || org.Owner || '',
      'Booked by': b.name || [b.first_name, b.last_name].filter(Boolean).join(' '), 'Booked email': b.email, 'Meeting time (IST)': when,
      Status: Date.parse(b.end_time) < now ? 'Done' : 'Upcoming', 'Join link': await joinUrl(b), 'Matched by': match.by,
      'Last update': stamp
    }
    await addRows('Meetings', [meeting])
    byId.set(id, meeting)
    // The lead moves to In conversation and its follow-ups stop (approved mails are skipped at send time).
    await updateLead(o, { 'Org Stage': 'In conversation', 'Next mail': 'None', 'Stage Note': `Meeting booked for ${when} IST by ${meeting['Booked by'] || b.email}` },
      when.slice(0, 10))
    await raiseAlert({ id: `MB-${id}`, orgId: match.orgId, type: 'Meeting', from: b.email, summary: `${meeting.Organisation}: ${meeting['Booked by'] || b.email} booked a Discovery Call for ${when} IST (matched by ${low(match.by)}).` })
    notes.added++
  }

  const parts = Object.entries(notes).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`)
  return { count: notes.added + notes.rescheduled + notes.cancelled, summary: parts.length ? parts.join(', ') : 'No changes' }
}
