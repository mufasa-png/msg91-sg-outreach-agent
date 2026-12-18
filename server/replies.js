// Slice 6b: replies. Every 15 minutes, read unreplied open tickets in the Hello inbox,
// match them to Singapore leads (chat ID first, then sender email or domain), sort them by rules, and act.
// No AI: anything the rules can't place is treated as a real reply, which stops the sequence and alerts the owner.
import { fresh, updateRow, run } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { getState, update, addAudit } from './store.js'
import { todayIST, addDays, domainOf, EMAIL_RE, shortHash } from './util.js'

const strip = (h) => String(h || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const textOf = (m) => strip(typeof m === 'string' ? m : m?.text || m?.content || m?.message || m?.body || (m ? JSON.stringify(m) : ''))
const ticketsOf = (r) => r?.tickets || r?.data?.tickets || (Array.isArray(r?.data) ? r.data : [])

export function classify({ from, subject, text }) {
  const all = `${subject} ${text}`
  if (/mailer-daemon|postmaster|mail delivery (sub)?system/i.test(from) || /undeliver|delivery status notification|delivery has failed|address not found|could not be delivered|mailbox unavailable/i.test(all)) return 'Bounce'
  if (/out of (the )?office|automatic reply|auto-?reply|autoreply|on (annual |parental |maternity )?leave|away from (the )?office|limited access to (my )?email/i.test(all)) return 'Out of office'
  if (/unsubscribe|remove me|stop (emailing|contacting)|do not contact|don't contact|not interested|no longer interested|please don't email/i.test(all)) return 'Unsubscribe'
  if (/(reach out to|contact|speak (to|with)|cc'?d|copying|looping in|loop in|right person|better person|handles this)/i.test(all) && EMAIL_RE.test(text)) return 'Referral'
  return 'Reply'
}

// "back on 5 January" / "until 12/01/2027": a best guess at the return date; 7 days when none is found.
export function returnDate(text, today = todayIST()) {
  const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
  const m = String(text).toLowerCase().match(/(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{4})?/)
  if (m) {
    const y = Number(m[3]) || Number(today.slice(0, 4))
    let d = `${y}-${String(months.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`
    if (d < today) d = `${y + 1}${d.slice(4)}`
    if (d <= addDays(today, 60)) return addDays(d, 1)
  }
  return addDays(today, 7)
}

export async function checkReplies() {
  const s = getState()
  const inbox = s.picks.msg91.inboxId
  if (!inbox) return { count: 0, summary: 'Hello inbox not picked yet', skip: true }
  const r = await run('msg91', 'Search_Tickets', 'v4', {
    inbox_id: inbox, type: ['open'], unreplied_only: true, search_by: 'none',
    select_response_fields: ['id', 'customer_name', 'customer_mail', 'ticket_id', 'last_message', 'last_message_by', 'subject', 'created_at']
  })
  const tickets = ticketsOf(r)
  if (!tickets.length) return { count: 0, summary: 'No new replies' }

  const [outreach, contacts, master, alerts] = await Promise.all([fresh('Outreach'), fresh('Contacts'), fresh('Partner Master'), fresh('Alerts')])
  const byChat = new Map(outreach.filter((o) => o['Hello chat ID']).map((o) => [String(o['Hello chat ID']), o]))
  const byEmail = new Map(contacts.filter((c) => c.Email).map((c) => [c.Email.toLowerCase(), c['Org ID']]))
  const byDomain = new Map(master.map((m) => [domainOf(m.Website), m['Org ID']]).filter(([d]) => d))
  const seen = new Set(alerts.map((a) => a['Alert ID']))
  const today = todayIST()
  let handled = 0
  let bouncesToday = alerts.filter((a) => a.Type === 'Bounce' && String(a['Received at']).startsWith(today)).length

  for (const t of tickets) {
    const chatId = String(t.id ?? t.chat_id ?? '')
    const from = String(t.customer_mail || '').toLowerCase()
    const subject = String(t.subject || '')
    const text = textOf(t.last_message)
    let o = byChat.get(chatId)
    if (!o) {
      const orgId = byEmail.get(from) || byDomain.get(from.split('@')[1] || '') ||
        [...text.matchAll(new RegExp(EMAIL_RE, 'g'))].map((x) => byEmail.get(x[0].toLowerCase())).find(Boolean)
      o = orgId && outreach.find((x) => x['Org ID'] === orgId)
    }
    if (!o) continue // not a Singapore lead: UAE and other mail are left alone
    const id = `R-${chatId}-${shortHash(text.slice(0, 500))}`
    if (seen.has(id)) continue
    seen.add(id)
    const type = classify({ from, subject, text })
    const summary = `${subject ? subject + ': ' : ''}${text.slice(0, 600)}`
    const now = new Date().toISOString().replace('T', ' ').slice(0, 16)

    if (type === 'Out of office') {
      await updateRow('Outreach', o._rowNumber, { 'Hold until': returnDate(text, today), 'Stage Note': `Out of office until about ${returnDate(text, today)}`, 'Last update': now })
      await raiseAlert({ id, orgId: o['Org ID'], type, from, summary }) // recorded, not urgent
    } else if (type === 'Bounce') {
      const bad = [...text.matchAll(new RegExp(EMAIL_RE, 'g'))].map((x) => x[0].toLowerCase()).filter((e) => byEmail.has(e))
      for (const c of contacts.filter((c) => bad.includes(c.Email.toLowerCase()))) await updateRow('Contacts', c._rowNumber, { 'Email status': 'bounced' })
      await updateRow('Outreach', o._rowNumber, { 'Next mail': 'None', 'Stage Note': `Bounced${bad.length ? ': ' + bad.join(', ') : ''}. Needs a new contact.`, 'Last update': now })
      await raiseAlert({ id, orgId: o['Org ID'], type, from, summary })
      if (++bouncesToday >= 3 && !getState().settings.pauseAllSending) {
        update((st) => { st.settings.pauseAllSending = true })
        addAudit('agent', 'Paused all sending: 3 or more bounces today')
        await raiseAlert({ id: `PAUSE-${today}`, type: 'Failure', summary: 'All sending paused automatically: 3 or more bounces today. Resume in Settings.' })
      }
    } else if (type === 'Unsubscribe') {
      await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'Lost', 'Next mail': 'None', 'Stage Note': 'Asked not to be contacted', 'Last update': now })
      await updateRow('Outreach', o._rowNumber, { 'Do not contact': 'TRUE' }, { raw: false })
      await raiseAlert({ id, orgId: o['Org ID'], type, from, summary })
    } else {
      // Reply or Referral: the sequence stops and the owner takes over in Hello.
      await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'In conversation', 'Next mail': 'None', 'Stage Note': type === 'Referral' ? 'Pointed to someone else' : 'Replied', 'Last update': now })
      await raiseAlert({ id, orgId: o['Org ID'], type, from, summary })
    }
    handled++
  }
  return { count: handled, summary: `${handled} replies handled` }
}

