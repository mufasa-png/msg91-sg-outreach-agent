// MSG91 Hello as the mail channel, through the direct sign-in (hello-mcp.js): send, assign, read replies.
// If nobody signed in directly, the older route through viaSocket's MSG91 connection (send.js, replies.js) is used instead.
import { hello, helloAccount, helloInboxes, helloStatus, pickCompany, companyOk } from './hello-mcp.js'
import { NotConnected } from './sheet.js'
import { getState, update, addAudit, OWNERS } from './store.js'
import { addressOf } from './gmail.js'

export const INBOX = 'partners@msg91.com'
export const helloDirect = () => helloStatus().saved
// Hello shows the signed-in person as the sender, so that person signs every mail. The ticket still goes to the lead's owner.
export const helloSigner = () => helloStatus().accountName || ''
const inboxId = () => Number(getState().picks.msg91.inboxId)
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

// The sign-in can be moved to another company (for example by someone switching in Hello). Puts it back before any work.
export async function ensureCompany() {
  const h = helloStatus()
  if (!h.companyId) throw new NotConnected('Pick the MSG91 Hello company on the Connections page')
  const { current } = await helloAccount()
  if (companyOk(current)) return
  await pickCompany(h.companyId)
  addAudit('app', `Hello was open in ${current.name}; moved back to ${h.companyName}`)
}

// Finds partners@ and each owner's Hello agent by full name. Run after a company is picked and by "Test connection".
export async function setupHello() {
  const box = (await helloInboxes()).find((i) => same(i.email, INBOX))
  if (!box) throw new Error(`${INBOX} is not in this company`)
  const agents = ((await hello('GET', `/inboxes/${box.id}/participants`))?.data?.agent || []).filter((a) => a.is_permitted)
  const assignees = {}
  for (const o of OWNERS) {
    const hits = agents.filter((a) => same(a.name, o.name))
    if (hits.length === 1) assignees[o.key] = { id: String(hits[0].id), label: hits[0].name }
  }
  update((s) => { s.picks.msg91 = { inboxId: box.id, inboxLabel: box.email, assignees } })
  return { missing: OWNERS.filter((o) => !assignees[o.key]).map((o) => o.short) }
}

// Why Hello cannot send right now; '' when it can.
export async function helloBlocked() {
  if (!helloDirect()) return getState().picks.msg91.inboxId ? '' : 'Hello inbox not picked yet'
  if (!getState().picks.msg91.inboxId) return 'Hello inbox not picked yet'
  try { await ensureCompany(); return '' } catch (e) { return e.message }
}

const listOf = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean)
const messagesOf = (r) => { const d = r?.data?.data ?? r?.data; if (!Array.isArray(d)) throw new Error('Hello ticket could not be read'); return d }
const threadOf = async (chatId) => messagesOf(await hello('GET', `/mail-details/${Number(chatId)}`, { query: { fetch_details: 1 } }))

const zoneStamp = (t = Date.now()) => new Date(t + 330 * 60_000).toISOString().slice(0, 19).replace('T', ' ') + ' +05:30'

// The mail being answered. A reply needs its thread ID, and Hello's own app answers with the mail's own subject.
async function answered(chatId, messageId) {
  let all
  try { all = await threadOf(chatId) } catch (e) { if (e instanceof NotConnected) throw e; throw new NotConnected(`The Hello ticket could not be read (${e.message})`) } // nothing sent: it waits
  const m = all.find((x) => String(x.message_id) === String(messageId))
  if (!m?.thread_id) throw new Error('The mail to answer is not in its Hello ticket')
  return m
}

// Sends Mail 1 as a new ticket, or a follow-up in the same thread. It is never sent again by itself: when Hello gives no
// clear answer, Hello is asked whether the mail is there.
export async function helloSend({ step, chatId, messageId, to, cc, subject, content }) {
  await ensureCompany()
  const last = step > 1 ? await answered(chatId, messageId) : null
  const startedAt = Date.now()
  const text = { subject, text: content, cc: listOf(cc), bcc: [], attachment: [] }
  const body = step === 1
    ? { type: 'mail', message_type: 'text', compose: true, inbox_id: inboxId(), to, content: text }
    // Same fields as Hello's own app: without them Hello answers 500 (seen 24 Dec 2026).
    : { type: 'mail', message_type: 'text-attachment', chat_id: Number(chatId), to, content: { ...text, subject: last.subject || subject, thread_id: last.thread_id, message_id: Number(messageId), time_zone: zoneStamp(), mentioned_agent_id: [] } }
  try {
    const d = (await hello('POST', '/v2/send/', { body }))?.data
    if (!d?.chat_id || !d?.message_id) throw new Error('Hello did not confirm the send')
    return { chatId: d.chat_id, messageId: d.message_id }
  } catch (e) {
    if (e.refused || e instanceof NotConnected) throw e // Hello said no: nothing went out
    const found = await findSent({ step, chatId, to, subject, startedAt }).catch(() => null)
    if (found) return found
    throw new Error(`Unclear whether this mail went out (${e.message}). Look in Hello before sending it again.`)
  }
}

async function findSent({ step, chatId, to, subject, startedAt }) {
  const after = startedAt - 30_000
  if (step > 1) {
    const m = (await threadOf(chatId)).find((x) => same(addressOf(x.from), INBOX) && Number(x.timetoken) >= after)
    return m ? { chatId, messageId: m.message_id } : null
  }
  const t = (await page('open', 1)).find((x) => same(x.customer_mail, to) && same(x.subject, subject) && activity(x) >= after)
  const m = t && (await threadOf(t.id)).find((x) => same(addressOf(x.from), INBOX) && Number(x.timetoken) >= after)
  return m ? { chatId: t.id, messageId: m.message_id } : null
}

export async function helloAssign(chatId, agentId) {
  await hello('PUT', `/v2/mail-channel/${Number(chatId)}`, { body: { assignee_type: 'agent', assignee_id: Number(agentId) } })
}

// ---------- reading ----------
const asMail = (m) => ({ messageId: String(m.message_id || ''), threadId: String(m.chat_id || ''), email: addressOf(m.from), subject: String(m.subject || ''), plainBody: '', htmlBody: String(m.body || ''), at: Number(m.timetoken) || 0, status: m.status, to: m.to })

// One ticket's messages from someone else, and our own mails Hello could not deliver. Oldest first.
export async function readTicket(chatId) {
  const all = (await threadOf(chatId)).map(asMail).filter((m) => m.messageId).sort((a, b) => a.at - b.at)
  return {
    incoming: all.filter((m) => m.email && !same(m.email, INBOX)),
    undelivered: all.filter((m) => same(m.email, INBOX) && m.status === 0)
  }
}

const SIZE = 50
const activity = (t) => Number(t.last_message?.timetoken ?? t.last_message?.message?.timetoken) || Date.parse(String(t.created_at).replace(' ', 'T') + 'Z') || 0
async function page(type, n) {
  const l = await hello('GET', '/v2/mail-channel/', { query: { inbox_id: String(inboxId()), type, start_from: (n - 1) * SIZE + 1, page_size: SIZE } })
  if (!Array.isArray(l?.chat_channels)) throw new Error('Hello tickets could not be read')
  return l.chat_channels
}

// Tickets changed since `since` in the shared inbox. `wanted(sender, subject)` decides which ones are opened; all others are left unread.
export async function searchTickets(since, wanted, skip) {
  const tickets = new Map()
  await Promise.all(['open', 'close', 'snooze'].map(async (type) => {
    for (let n = 1; ; n++) {
      if (n > 40) throw new Error('Too many Hello tickets to check')
      const l = await page(type, n)
      for (const t of l) if (activity(t) >= since) tickets.set(String(t.id), t)
      if (l.length < SIZE || l.every((t) => activity(t) < since)) return // newest first
    }
  }))
  const found = []
  for (const [id, t] of tickets) {
    if (skip.has(id) || !wanted({ email: addressOf(t.customer_mail), subject: String(t.subject || '') })) continue
    found.push(...(await readTicket(id)).incoming.map((m) => ({ ...m, subject: m.subject || String(t.subject || '') })))
  }
  return found.sort((a, b) => a.at - b.at)
}
