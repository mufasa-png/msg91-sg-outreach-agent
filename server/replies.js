// Slice 6b: replies, every 15 minutes, from both channels.
// Gmail: open the threads this app started, then search for replies sent as a separate new mail (inbox.js). Hello: read unreplied open tickets in the inbox and match them to Singapore leads (chat ID first, then sender email or domain), sort them by rules, and act.
// No AI: anything the rules can't place is treated as a real reply, which stops the sequence and alerts the owner.
import { fresh, updateRow, run, scriptFor, NotConnected } from './sheet.js'
import { readThread, newText, gmailAddress, threadLink } from './gmail.js'
import { searchLeads, HELLO } from './inbox.js'
import { helloDirect, ensureCompany, readTicket } from './hello.js'
import { raiseAlert } from './alerts.js'
import { getState, update, addAudit } from './store.js'
import { todayIST, istStamp, addDays, domainOf, EMAIL_RE, shortHash } from './util.js'

const strip = (h) => String(h || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const textOf = (m) => strip(typeof m === 'string' ? m : m?.text || m?.content || m?.message || m?.body || (m ? JSON.stringify(m) : ''))
const ticketsOf = (r) => r?.tickets || r?.data?.tickets || (Array.isArray(r?.data) ? r.data : [])

export function classify({ from, subject, text }) {
  const all = `${subject} ${text}`
  if (/mailer-daemon|postmaster|mail delivery (sub)?system/i.test(from) || /undeliver|delivery status notification|delivery has failed|address not found|could not be delivered|mailbox unavailable/i.test(all)) return 'Bounce'
  if (/out of (the )?office|\booo\b|automatic reply|auto-?(reply|response)|on (annual |parental |maternity |paternity |medical |sick )?leave\b|on (a )?(vacation|holiday)\b|\b(away|travell?ing|unavailable) (until|till)\b|away from (the )?office|limited access to (my )?email/i.test(all)) return 'Out of office'
  if (/unsubscribe|remove me|stop (emailing|contacting)|do not contact|don't contact|not interested|no longer interested|please don't email/i.test(all)) return 'Unsubscribe'
  if (/(reach out to|contact|speak (to|with)|cc'?d|copying|looping in|loop in|right person|better person|handles this)/i.test(all) && EMAIL_RE.test(text)) return 'Referral'
  return 'Reply'
}

// "back on 5 January", "ooo till 4th Jan", "from Dec 23 to Jan 4": the latest date named is taken as the last day away,
// and mails continue the day after. 7 days when no date is found.
export function returnDate(text, today = todayIST()) {
  const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
  const M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
  const D = '(\\d{1,2})(?:st|nd|rd|th)?\\b'
  const t = String(text).toLowerCase()
  const found = [
    ...[...t.matchAll(new RegExp(D + '\\s+(?:of\\s+)?' + M + ',?\\s*(\\d{4})?', 'g'))].map((m) => [m[1], m[2], m[3]]),
    ...[...t.matchAll(new RegExp('\\b' + M + '\\s+' + D + '(?:,?\\s*(\\d{4}))?', 'g'))].map((m) => [m[2], m[1], m[3]])
  ].map(([day, mon, year]) => {
    const tail = '-' + String(months.indexOf(mon) + 1).padStart(2, '0') + '-' + day.padStart(2, '0')
    const d = (year || today.slice(0, 4)) + tail
    return !year && d < today ? Number(today.slice(0, 4)) + 1 + tail : d
  }).filter((d) => !Number.isNaN(Date.parse(d)) && d >= today && d <= addDays(today, 60)).sort()
  return found.length ? addDays(found.pop(), 1) : addDays(today, 7)
}

// One message from a lead, from either channel: sort it, update the lead, raise the alert. Returns its type.
export async function applyReply({ o, id, from, subject, text, link = '' }, { contacts, byEmail, today }) {
  const type = classify({ from, subject, text })
  const summary = `${subject ? subject + ': ' : ''}${text.slice(0, 600)}`
  const now = istStamp()

  if (type === 'Out of office') {
    await updateRow('Outreach', o._rowNumber, { 'Hold until': returnDate(text, today), 'Stage Note': o['Org Stage'] === 'In conversation' ? undefined : `Out of office until about ${returnDate(text, today)}`, 'Last update': now })
    await raiseAlert({ id, orgId: o['Org ID'], type, from, summary, helloLink: link }) // recorded, not urgent
  } else if (type === 'Bounce') {
    const bad = [...text.matchAll(new RegExp(EMAIL_RE, 'g'))].map((x) => x[0].toLowerCase()).filter((e) => byEmail.has(e))
    for (const c of contacts.filter((c) => bad.includes(c.Email.toLowerCase()))) await updateRow('Contacts', c._rowNumber, { 'Email status': 'bounced' })
    await updateRow('Outreach', o._rowNumber, { 'Next mail': 'None', 'Stage Note': `Bounced${bad.length ? ': ' + bad.join(', ') : ''}. Needs a new contact.`, 'Last update': now })
    await raiseAlert({ id, orgId: o['Org ID'], type, from, summary, helloLink: link })
    const bouncesToday = (await fresh('Alerts')).filter((a) => a.Type === 'Bounce' && String(a['Received at']).startsWith(today)).length
    if (bouncesToday >= 3 && !getState().settings.pauseAllSending) {
      update((st) => { st.settings.pauseAllSending = true })
      addAudit('agent', 'Paused all sending: 3 or more bounces today')
      await raiseAlert({ id: `PAUSE-${today}`, type: 'Failure', summary: 'All sending paused automatically: 3 or more bounces today. Resume in Settings.' })
    }
  } else if (type === 'Unsubscribe') {
    await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'Lost', 'Next mail': 'None', 'Stage Note': 'Asked not to be contacted', 'Last update': now })
    await updateRow('Outreach', o._rowNumber, { 'Do not contact': 'TRUE' }, { raw: false })
    await raiseAlert({ id, orgId: o['Org ID'], type, from, summary, helloLink: link })
  } else if (o['Org Stage'] === 'Lost') {
    await raiseAlert({ id, orgId: o['Org ID'], type, from, summary, helloLink: link }) // already asked not to be contacted
  } else {
    // Reply or Referral: the sequence stops and a person takes over.
    await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'In conversation', 'Next mail': 'None', 'Stage Note': type === 'Referral' ? 'Pointed to someone else' : 'Replied', 'Last update': now })
    await raiseAlert({ id, orgId: o['Org ID'], type, from, summary, helloLink: link })
  }
  // Keep the row in memory in step, for the next message of the same thread.
  if (type === 'Unsubscribe') o['Org Stage'] = 'Lost'
  else if ((type === 'Reply' || type === 'Referral') && o['Org Stage'] !== 'Lost') o['Org Stage'] = 'In conversation'
  return type
}

export async function checkReplies() {
  const parts = []
  let error
  for (const fn of [checkGmailReplies, checkHelloReplies]) {
    try { parts.push(await fn()) } catch (e) {
      if (!(e instanceof NotConnected)) error ??= e // the other channel is still checked
      else parts.push({ count: 0, summary: e.message, skip: true })
    }
  }
  if (error) throw error
  const active = parts.filter((p) => !p.skip)
  return { count: parts.reduce((n, p) => n + p.count, 0), summary: (active.length ? active : parts).map((p) => p.summary).join('; '), skip: !active.length }
}

// ---------- Gmail ----------
export const context = async () => {
  const contacts = await fresh('Contacts')
  return { contacts, byEmail: new Map(contacts.filter((c) => c.Email).map((c) => [c.Email.toLowerCase(), c['Org ID']])), today: todayIST() }
}

// Handles what is new in one lead's thread and returns the types found. Also called right before each follow-up.
export async function checkGmailThread(o, seen, ctx) {
  const types = []
  for (const m of await readThread(o['Gmail thread ID'])) {
    const id = `G-${m.messageId}`
    if (seen.has(id)) continue
    const bounce = /mailer-daemon|postmaster/i.test(m.email)
    if (bounce && /\(delay\)|delivery incomplete/i.test(m.subject || '')) continue // Gmail is still trying
    const text = bounce ? strip(m.plainBody || m.htmlBody) : newText(m)
    ctx ??= await context()
    types.push(await applyReply({ o, id, from: m.email, subject: String(m.subject || ''), text, link: threadLink(o['Gmail thread ID']) }, ctx))
    seen.add(id)
  }
  return types
}
export const seenAlerts = async () => new Set((await fresh('Alerts')).map((a) => a['Alert ID']))

export async function checkGmailReplies() {
  await scriptFor('gmail')
  const since = addDays(todayIST(), -45)
  const watch = (await fresh('Outreach')).filter((o) => o['Gmail thread ID'] && o['Org Stage'] === 'In outreach' && String(o['Last update']) >= since)
  if (!watch.length) return { count: 0, summary: 'No Gmail threads to check' }
  const [seen, ctx] = [await seenAlerts(), await context()]
  await gmailAddress()
  let handled = 0
  const failed = []
  const queue = [...watch]
  // Four threads at a time, so a long list still finishes within the 15 minutes.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      try { const types = await checkGmailThread(o, seen, ctx); handled += types.length } catch (e) {
        console.error('Gmail thread of', o['Org ID'], e.message)
        failed.push(`${o['Org ID']}: ${e.message}`)
      }
    }
  }))
  if (failed.length === watch.length) throw new Error(`No Gmail thread could be read (${failed[0]})`)
  // Then replies that came as a separate new mail, for the leads still waiting for one.
  const apart = await searchLeads(watch.filter((o) => o['Org Stage'] === 'In outreach'), seen, ctx)
  const real = apart.filter((x) => x.type !== 'Possible reply').length
  const maybe = apart.length - real
  return { count: handled + apart.length, summary: `${handled + real} Gmail replies handled${maybe ? `, ${maybe} possible replies to confirm in Alerts` : ''}${failed.length ? `, ${failed.length} threads could not be read` : ''}` }
}

// ---------- MSG91 Hello ----------
// Direct sign-in: what is new in one lead's ticket. A mail Hello could not deliver counts as a bounce.
export async function checkHelloThread(o, seen, ctx) {
  const types = []
  const { incoming, undelivered } = await readTicket(o['Hello chat ID'])
  const list = [
    ...undelivered.map((m) => ({ id: `HF-${m.messageId}`, from: 'mailer-daemon@hello', subject: 'Undeliverable', text: `Hello could not deliver this mail to ${[].concat(m.to || []).join(', ')}` })),
    ...incoming.map((m) => ({ id: `H-${m.messageId}`, from: m.email, subject: m.subject, text: /mailer-daemon|postmaster/i.test(m.email) ? strip(m.htmlBody) : newText(m) }))
  ]
  for (const m of list) {
    if (seen.has(m.id)) continue
    if (/mailer-daemon|postmaster/i.test(m.from) && /\(delay\)|delivery incomplete/i.test(m.subject)) continue // still trying
    ctx ??= await context()
    types.push(await applyReply({ o, ...m }, ctx))
    seen.add(m.id)
  }
  return types
}

async function checkHelloDirect() {
  const since = addDays(todayIST(), -45)
  const watch = (await fresh('Outreach')).filter((o) => o['Hello chat ID'] && o['Org Stage'] === 'In outreach' && String(o['Last update']) >= since)
  if (!watch.length) return { count: 0, summary: 'No Hello tickets to check' }
  await ensureCompany()
  const [seen, ctx] = [await seenAlerts(), await context()]
  let handled = 0
  const failed = []
  const queue = [...watch]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      try { const types = await checkHelloThread(o, seen, ctx); handled += types.length } catch (e) {
        if (e instanceof NotConnected) throw e
        console.error('Hello ticket of', o['Org ID'], e.message)
        failed.push(`${o['Org ID']}: ${e.message}`)
      }
    }
  }))
  if (failed.length === watch.length) throw new Error(`No Hello ticket could be read (${failed[0]})`)
  const apart = await searchLeads(watch.filter((o) => o['Org Stage'] === 'In outreach'), seen, ctx, HELLO)
  const maybe = apart.filter((x) => x.type === 'Possible reply').length
  return { count: handled + apart.length, summary: `${handled + apart.length - maybe} Hello replies handled${maybe ? `, ${maybe} possible replies to confirm in Alerts` : ''}${failed.length ? `, ${failed.length} tickets could not be read` : ''}` }
}

export async function checkHelloReplies() {
  if (helloDirect()) return checkHelloDirect()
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
    await applyReply({ o, id, from, subject, text }, { contacts, byEmail, today })
    handled++
  }
  return { count: handled, summary: `${handled} replies handled` }
}

