// Replies that arrive as a separate new mail instead of in our thread.
// Certain (sender is someone we mailed): handled like any reply. Likely (a colleague at the same company, or our own
// subject line from an unknown sender): the lead is paused by an open "Possible reply" alert until a person answers it.
import { fresh, updateRow } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { gmailAddress, searchMail, newText, threadLink } from './gmail.js'
import { INBOX, searchTickets } from './hello.js'
import { getState, update } from './store.js'
import { applyReply, classify, context } from './replies.js'
import { EMAIL_RE, companyDomain, istStamp } from './util.js'

export const POSSIBLE = 'Possible reply'
const isOpen = (a) => !String(a['Handled by'] || '').trim()
export const pausedLeads = (alerts) => new Set(alerts.filter((a) => a.Type === POSSIBLE && isOpen(a)).map((a) => a['Org ID']))

const emailsIn = (s) => [...String(s || '').matchAll(new RegExp(EMAIL_RE, 'g'))].map((x) => x[0].toLowerCase())
// "Re: Fwd: Hello" and "Hello" are the same subject.
export const bareSubject = (s) => String(s || '').replace(/^(?:\s*(?:re|fwd?|aw|sv|antw)\s*(?:\[\d+\])?\s*:)+/i, '').replace(/\s+/g, ' ').trim().toLowerCase()
const isDaemon = (e) => /^(?:mailer-daemon|postmaster)@/i.test(e)
const isRobot = (e) => /^(?:no-?_?reply|do-?not-?reply|newsletters?|notifications?|calendar-notification|mailer|bounces?)\b/i.test(e)
const isCalendar = (s) => /^\s*(?:(?:updated )?invitation|accepted|declined|tentative(?:ly accepted)?|cancell?ed(?: event)?)\s*:/i.test(s)
const isBulk = (m) => /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*unsubscribe/i.test(m.htmlBody) || /unsubscribe[^\n]{0,80}https?:|https?:\S*unsubscribe/i.test(m.plainBody)

// What to look for, for one lead: who really received our mails, from when, and under which subject.
// A test lead's mails went to a teammate's inbox, so there both the sender and the subject must match.
export function profile(o, mails) {
  const sent = mails.filter((m) => m['Org ID'] === o['Org ID'] && m.Status === 'Sent')
  const first = sent.find((m) => m['Mail ID'] === `${o['Org ID']}-M1`)
  const at = Date.parse(`${String(first?.['Sent at'] || '').replace(' ', 'T')}:00+05:30`)
  if (!first || Number.isNaN(at)) return null
  const people = [...new Set(sent.flatMap((m) => emailsIn(m['Sent to'])))]
  return {
    o, at, people, test: first['Test mode'] === 'Yes', subject: bareSubject(first.Subject),
    domains: [...new Set(people.map(companyDomain).filter(Boolean))]
  }
}

export function queryFor(list) {
  const terms = new Set()
  for (const p of list) {
    const subject = `subject:"${p.subject.replace(/["\\{}()]/g, ' ').replace(/\s+/g, ' ').trim()}"`
    if (p.test) for (const e of p.people) terms.add(`(from:${e} ${subject})`)
    else {
      for (const x of [...p.people, ...p.domains]) terms.add(`from:${x}`)
      if (p.subject) terms.add(subject)
    }
  }
  return `{${[...terms].join(' ')}} after:${Math.floor(Math.min(...list.map((p) => p.at)) / 1000)} in:anywhere -in:sent -in:drafts`
}

// Which leads a message belongs to, and how sure that is.
export function matchMail(m, list, own) {
  if (!m.email || m.email === own) return { sure: false, leads: [] }
  const subject = bareSubject(m.subject)
  const sameSubject = (p) => p.subject && subject === p.subject
  const exact = list.filter((p) => p.people.includes(m.email) && (!p.test || sameSubject(p)))
  if (exact.length) return { sure: exact.length === 1, leads: exact }
  const live = list.filter((p) => !p.test)
  const domain = m.email.split('@')[1] || ''
  const company = live.filter((p) => p.domains.some((d) => domain === d || domain.endsWith('.' + d)))
  if (company.length) return { sure: false, leads: company }
  const ownDomain = own.split('@')[1]
  if (!companyDomain(`x@${domain}`) && /(?:msg91|walkover|viasocket)\./i.test(domain)) return { sure: false, leads: [] }
  if (ownDomain && companyDomain(own) && domain === ownDomain) return { sure: false, leads: [] } // a teammate forwarding our mail
  return { sure: false, leads: live.filter(sameSubject) }
}

// How each channel finds separate mails. `wanted` are the leads to look for, `all` every active lead of the channel.
export const GMAIL = {
  key: 'Gmail thread ID', id: 'G', link: threadLink, own: gmailAddress,
  async * search(wanted) { for (let i = 0; i < wanted.length; i += 10) yield await searchMail(queryFor(wanted.slice(i, i + 10))) }
}
// Hello has no such search: tickets changed since the last complete check are looked at, with an hour of overlap.
export const HELLO = {
  key: 'Hello chat ID', id: 'H', link: () => '', own: async () => INBOX,
  async * search(wanted, all, ourThreads) {
    const startedAt = Date.now()
    const last = getState().helloCheckedAt
    const oldest = Math.min(...all.map((p) => p.at))
    const since = last ? Math.max(oldest, last - 3600_000) : oldest
    const found = await searchTickets(since, (m) => isDaemon(m.email) || matchMail(m, all, INBOX).leads.length, ourThreads)
    // A ticket can hold mails from before our Mail 1: those are not replies to it.
    yield found.filter((m) => m.at >= Math.min(...(isDaemon(m.email) ? all : matchMail(m, all, INBOX).leads).map((p) => p.at)))
    update((s) => { s.helloCheckedAt = startedAt }) // reached only after every mail found was handled
  }
}

// Searches for the given leads (Outreach rows) and acts on what is new. Returns [{ orgId, type }].
export async function searchLeads(leads, seen, ctx, ch = GMAIL) {
  const [mails, outreach] = await Promise.all([fresh('Mails'), fresh('Outreach')])
  const wanted = leads.map((o) => profile(o, mails)).filter((p) => p?.people.length).sort((a, b) => a.at - b.at)
  if (!wanted.length) return []
  const own = await ch.own()
  // Every active lead is compared, not only the ones searched for, so a mail that fits two leads is never taken as certain.
  const rowOf = new Map(leads.map((o) => [o['Org ID'], o]))
  const all = outreach.filter((o) => o[ch.key] && (o['Org Stage'] === 'In outreach' || rowOf.has(o['Org ID'])))
    .map((o) => profile(rowOf.get(o['Org ID']) || o, mails)).filter(Boolean)
  const ourThreads = new Set(outreach.map((o) => String(o[ch.key] || '')).filter(Boolean)) // read by the thread check
  const done = []
  const handled = new Set()

  for await (const mails of ch.search(wanted, all, ourThreads)) {
    for (const m of mails) {
      if (!m.messageId || ourThreads.has(m.threadId) || handled.has(m.messageId)) continue
      handled.add(m.messageId)
      const link = ch.link(m.threadId)

      if (isDaemon(m.email)) { // only a bounce that names one of our people counts
        if (/\(delay\)|delivery incomplete/i.test(m.subject)) continue
        const text = (m.plainBody || m.htmlBody.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')
        const named = emailsIn(text)
        const p = all.find((x) => x.people.some((e) => named.includes(e)))
        const id = `${ch.id}-${m.messageId}`
        if (!p || seen.has(id)) continue
        seen.add(id)
        ctx ??= await context()
        done.push({ orgId: p.o['Org ID'], type: await applyReply({ o: p.o, id, from: m.email, subject: m.subject, text, link }, ctx) })
        continue
      }

      const { sure, leads: hits } = matchMail(m, all, own)
      if (!hits.length) continue
      const exact = hits.some((p) => p.people.includes(m.email))
      const text = newText(m)
      const automatic = isRobot(m.email) || isCalendar(m.subject) || isBulk(m)
      const away = classify({ from: m.email, subject: m.subject, text }) === 'Out of office'
      if (!exact && (automatic || away)) continue
      if (sure && !automatic) {
        const id = `${ch.id}-${m.messageId}`
        if (seen.has(id)) continue
        seen.add(id)
        ctx ??= await context()
        done.push({ orgId: hits[0].o['Org ID'], type: await applyReply({ o: hits[0].o, id, from: m.email, subject: m.subject, text, link }, ctx) })
        continue
      }
      if (away) continue
      // One question per conversation and lead: after "Not a reply" the same conversation is not asked about again.
      for (const p of hits) {
        const orgId = p.o['Org ID']
        const id = `P-${m.threadId || m.messageId}-${orgId}`
        if (seen.has(id) || p.o['Org Stage'] !== 'In outreach') continue
        const why = automatic ? 'From a person we mailed, but it looks automatic (a newsletter or calendar notice)'
          : exact ? 'From a person we mailed for more than one lead'
          : p.domains.some((d) => m.email.endsWith('@' + d) || m.email.endsWith('.' + d)) ? 'From the same company as the people we mailed'
          : 'Unknown sender, but the subject is ours'
        await raiseAlert({ id, orgId, type: POSSIBLE, from: m.email, summary: `${why}. Subject: ${m.subject || '(none)'}. ${text.slice(0, 200)}`, helloLink: link })
        seen.add(id)
        done.push({ orgId, type: POSSIBLE })
      }
    }
  }
  return done
}

// A person says the lead replied: the follow-ups stop, and any open question about this lead becomes a normal reply.
export async function markReplied(orgId, who) {
  const o = (await fresh('Outreach')).find((x) => x['Org ID'] === orgId)
  if (!o) throw new Error('This lead is not in Outreach.')
  if (o['Org Stage'] === 'In outreach') await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'In conversation', 'Next mail': 'None', 'Stage Note': `Marked as replied by ${who}`, 'Last update': istStamp() })
  for (const a of (await fresh('Alerts')).filter((x) => x['Org ID'] === orgId && x.Type === POSSIBLE && isOpen(x))) await updateRow('Alerts', a._rowNumber, { Type: 'Reply' })
}
