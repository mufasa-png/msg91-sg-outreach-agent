// Gmail as the mail channel, next to MSG91 Hello. Uses five viaSocket Gmail actions: send, reply in thread,
// read one thread, search, and the account's own address. It opens threads this app started, and searches only for
// mail from the people we wrote to, their company domains, or with our own subject line.
import { run, scriptFor, NotConnected } from './sheet.js'
import { getState, update } from './store.js'
import { EMAIL_RE } from './util.js'

export const channelOf = (st) => (st.mailChannel === 'hello' ? 'hello' : 'gmail')
export const threadLink = (id) => (id ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}` : '')
export const addressOf = (s) => (String(s || '').match(/<([^>]+@[^>]+)>/)?.[1] || String(s || '').match(EMAIL_RE)?.[0] || '').toLowerCase()

// The connected account's address, read once after each connect.
export async function gmailAddress() {
  const saved = getState().picks.gmail.email
  if (saved) return saved
  const email = String((await run('gmail', 'Get_Profile', 'v1', {}))?.emailAddress || '').toLowerCase()
  if (email) update((s) => { s.picks.gmail.email = email })
  return email
}

// Why Gmail cannot send right now; '' when it can. Real mails also need the signature name.
export async function gmailBlocked(st) {
  try { await scriptFor('gmail') } catch (e) {
    if (e instanceof NotConnected) return e.message
    throw e
  }
  return !st.testMode && !st.gmailSignName ? 'Gmail signature name is not set (Settings)' : ''
}

const idsOf = (r) => { const d = r?.threadId ? r : r?.data || {}; return { threadId: d.threadId, messageId: d.id } }

// Mail 1: a new email. Follow-ups: a reply in the same thread to exactly the addresses given.
// ("sender" and "all" are not used: they take the recipients from the first message, which in test mode
// or after the Mail 4 loop-in are not the ones we want.)
export async function gmailSend({ step, threadId, to, cc, subject, content, isHtml, fromName }) {
  const name = fromName ? { fromName } : {}
  const r = step === 1
    ? await run('gmail', 'Send_Email', 'v57', { to, ...(cc ? { cc } : {}), subject, messageBody: content, ...name })
    : await run('gmail', 'Reply_To_Thread', 'v19', { threadId, replyMode: 'specific', to, ...(cc ? { cc } : {}), ...(isHtml ? { messageType: 'html', htmlBody: content } : { messageType: 'text', messageBody: content }), ...name })
  const ids = idsOf(r)
  if (r?.success === false || !ids.threadId) throw new Error(r?.message || 'Gmail did not confirm the send')
  return ids
}

// The new part of a reply: everything before the quoted earlier mail.
export function newText(m) {
  let plain = String(m.plainBody || '').replace(/\r\n/g, '\n')
  if (!plain.trim()) {
    plain = String(m.htmlBody || '').replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .split(/<div[^>]*class="[^"]*gmail_quote|<blockquote|<div[^>]*id="[^"]*(?:divRplyFwdMsg|appendonsend)/i)[0]
      .replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  }
  const cut = plain.search(/^\s*(?:On\b[^\n]*(?:\n[^\n]*){0,2}\bwrote:\s*$|-{2,}\s*Original Message|_{10,}\s*$|From:[^\n]*\n(?:Sent|Date|To):|>)/im)
  return (cut >= 0 ? plain.slice(0, cut) : plain).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
}

// Messages in a thread that someone else wrote, oldest first.
export function incoming(thread, ownEmail) {
  const own = new Set([ownEmail, addressOf(thread?.originalMessage?.from)].filter(Boolean))
  return (thread?.replies || []).map((m) => ({ ...m, email: addressOf(m.from) })).filter((m) => m.messageId && m.email && !own.has(m.email))
}

export async function readThread(threadId) {
  const r = await run('gmail', 'Get_Thread_Replies', 'v8', { thread_id: String(threadId) })
  const t = Array.isArray(r?.replies) ? r : r?.data
  if (!Array.isArray(t?.replies)) throw new Error(r?.message || 'Gmail thread could not be read')
  return incoming(t, await gmailAddress())
}

// Runs one Gmail search (normal Gmail search words) and returns every matching message, oldest first.
// "ai" is the mode that takes a finished Gmail query, so one search can cover several people and a start time.
export async function searchMail(query) {
  const found = []
  let pageToken
  for (let page = 0; page < 10; page++) {
    const r = await run('gmail', 'Search_Email_Messages', 'v23', {
      search_mode: 'ai', ai_query: query, includeReplies: true,
      pagination: { maxResults: 50, ...(pageToken ? { pageToken } : {}) },
      select_response_fields: ['id', 'threadId', 'from', 'subject', 'body']
    })
    const d = Array.isArray(r?.emails) ? r : r?.data
    if (!Array.isArray(d?.emails)) {
      // Nothing found comes back as a message instead of a list. Anything else counts as a failed search, so follow-ups wait.
      const msg = String(r?.message || d?.message || '')
      if (r?.success !== false && /\b(no|not|0)\b/i.test(msg) && !/filter|required|invalid|error|fail|permission|denied|expired|unauthor/i.test(msg)) return found.reverse()
      throw new Error(`Gmail search failed${msg ? `: ${msg}` : ''}`)
    }
    for (const m of d.emails) {
      found.push({ messageId: String(m.id || ''), threadId: String(m.threadId || ''), email: addressOf(m.from), subject: String(m.subject || ''), plainBody: m.body?.plain || '', htmlBody: m.body?.html || '' })
    }
    pageToken = d.nextPageToken
    if (!pageToken) return found.reverse()
  }
  throw new Error('Gmail search found too many mails to check')
}
