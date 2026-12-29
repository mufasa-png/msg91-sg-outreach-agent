// Slice 6a: send approved mails through Gmail or MSG91 Hello (Settings: "Send from").
// A follow-up always uses the channel its Mail 1 went out on. Hello also assigns the ticket to the owner.
// Test mode: To becomes the owner's test inbox, Cc is dropped, and a top line says where it would have gone.
import { fresh, updateRow, run, NotConnected } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { getState, update } from './store.js'
import { channelOf, gmailBlocked, gmailSend } from './gmail.js'
import { helloDirect, helloBlocked, helloSend, helloAssign, helloSigner } from './hello.js'
import { checkGmailThread, checkHelloThread, seenAlerts } from './replies.js'
import { searchLeads, pausedLeads, GMAIL, HELLO } from './inbox.js'
import { ownerByShort, signBody } from './drafts.js'
import { todayIST, istStamp, nextWorkingDay, followUpDate, isWorkingDay, isTrue, sleep, indexBy } from './util.js'
import { countriesOn, countryOf } from './countries.js'
import { holdTaken, otherOutreachOn } from './other-outreach.js'

const STOPPED = ['In conversation', 'Won', 'Lost', 'Rejected']
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Plain text -> simple HTML. A written-out address stays visible and is clickable; [text](url) still works if someone types it. Paragraphs on blank lines, <br> on single ones.
export function toHtml(text) {
  return String(text).split(/\n{2,}/).map((p) =>
    '<p>' + esc(p).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"]*[^\s<>".,;:!?)]/g, (all, label, url) => '<a href="' + (url || all) + '">' + (label || all) + '</a>').replace(/\n/g, '<br>') + '</p>'
  ).join('')
}
export const toText = (text) => String(text).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')

// In Gmail the sender is the connected account, so its owner signs. Until the name is set the drafted sign-off stays.
export function signAs(body, ownerName, st) {
  if (!st.gmailSignName) return body
  const old = `Best regards,\n${ownerName}\nPartnerships, MSG91`
  return body.trimEnd().endsWith(old) ? body.trimEnd().slice(0, -old.length) + `Best regards,\n${st.gmailSignName}\n${st.gmailSignTitle || 'Partnerships, MSG91'}` : body
}

export function outgoing(mail, st, via = 'hello') {
  const owner = ownerByShort(mail.Sender)
  let body = via === 'gmail' ? signAs(mail.Body, owner?.name, st) : signBody(mail.Body, helloSigner())
  let to = mail.To
  let cc = mail.Cc || ''
  if (st.testMode) {
    body = `TEST: would go to ${mail.To}${cc ? `, Cc: ${cc}` : ''}\n\n${body}`
    to = st.testInboxes[owner.key]
    cc = ''
  }
  return { owner, to, cc, content: st.mailFormat === 'text' ? toText(body) : toHtml(body) }
}

const idsOf = (r) => { const d = r?.data && typeof r.data === 'object' ? r.data : r; return { chatId: d?.chat_id, ticketId: d?.ticket_id, messageId: d?.message_id } }

// Sends up to `max` due mails, `gapMs` apart. `force` skips the working-day check (the "Send now" button).
// `countries`: only leads of these countries (the ones whose sending window is open).
export async function sendDue({ max = 3, gapMs = 90_000, force = false, countries = countriesOn() } = {}) {
  const s = getState()
  const st = s.settings
  const p = s.picks.msg91
  const today = todayIST()
  if (st.pauseAllSending) return { count: 0, summary: 'Sending is paused' }
  if (!force && !isWorkingDay(today, st.holidays)) return { count: 0, summary: 'Not a working day' }
  const main = channelOf(st)
  const cap = main === 'gmail' ? st.gmailDailySendCap : st.dailySendCap
  const blockedBy = {} // channel -> why it cannot send now ('' = ready)
  const blocked = async (via) => (blockedBy[via] ??= via === 'gmail' ? await gmailBlocked(st) : await helloBlocked())
  const why = await blocked(main)

  // Another team may have mailed one of these organisations since: look once more before any first mail. If its list cannot
  // be read, first mails wait and follow-ups still go.
  let firstMailsWait = ''
  let mails = await fresh('Mails')
  if (otherOutreachOn() && mails.some((m) => m.Status === 'Approved' && m.Step === 'Mail 1' && m['Due date'] <= today && countries.includes(countryOf(m['Org ID'])))) {
    try { if (await holdTaken()) mails = await fresh('Mails') } catch (e) { firstMailsWait = `First mails wait: the other team's list could not be read (${e.message})` }
  }
  const [outreach, alerts] = await Promise.all([fresh('Outreach'), fresh('Alerts')])
  const paused = pausedLeads(alerts)
  const sentToday = mails.filter((m) => m.Status === 'Sent' && String(m['Sent at']).startsWith(today)).length
  const leadById = indexBy(outreach, 'Org ID')
  const mailById = indexBy(mails, 'Mail ID')
  const due = mails.filter((m) => m.Status === 'Approved' && m['Due date'] <= today && countries.includes(countryOf(m['Org ID'])))
    .sort((a, b) => a['Due date'].localeCompare(b['Due date']) || a.Step.localeCompare(b.Step))
  let sent = 0
  const notes = []
  const waits = new Set([why, firstMailsWait].filter(Boolean))

  for (const m of due) {
    if (sent >= max) break
    const o = leadById.get(m['Org ID'])
    const step = Number(String(m.Step).replace(/\D/g, ''))
    // Sent earlier but the sheet could not be updated: finish the record, never send twice.
    const unrecorded = getState().unrecorded[m['Mail ID']]
    if (unrecorded && o) { await record(m, o, step, unrecorded, st, today); continue }
    if (step === 1 && firstMailsWait) continue
    if (sentToday + sent >= cap) { notes.push(`daily cap of ${cap} reached`); break }
    if (!o || isTrue(o['Do not contact']) || STOPPED.includes(o['Org Stage'])) {
      await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: 'Lead stopped before sending' })
      continue
    }
    if (step > 1 && o['Next mail'] === 'None') { // for example Mail 1 bounced
      await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: 'Follow-ups were stopped' })
      continue
    }
    if (o['Hold until'] && o['Hold until'] > today) continue
    if (step > 1 && paused.has(m['Org ID'])) continue // shown on Leads and in Alerts
    const via = step === 1 ? main : o['Gmail thread ID'] ? 'gmail' : 'hello'
    const wait = await blocked(via)
    if (wait) { waits.add(wait); continue }
    const out = outgoing(m, st, via)
    const assignee = p.assignees[out.owner?.key]
    if (!out.owner || !out.to) { await fail(m, 'No sender or recipient'); continue }
    if (via === 'hello' && step === 1 && !assignee) { notes.push(`${out.owner.short}'s Hello agent not picked`); continue }
    if (via === 'hello' && step > 1 && !(o['Hello chat ID'] && o['Last message ID'])) { await fail(m, 'No mail thread saved from Mail 1'); continue }
    if (step > 1 && !st.testMode && mailById.get(`${m['Org ID']}-M1`)?.['Test mode'] === 'Yes') { await fail(m, 'Mail 1 was only a test, so there is no real thread to reply in'); continue }

    if (sent > 0) await sleep(gapMs)
    // Look for a reply once more just before a follow-up, in the thread and as a separate mail. If the mailbox cannot be read, the mail waits.
    const direct = via === 'hello' && helloDirect()
    if ((via === 'gmail' || direct) && step > 1) {
      let types
      try {
        const seen = await seenAlerts()
        types = await (direct ? checkHelloThread : checkGmailThread)(o, seen)
        if (!types.length) types = (await searchLeads([o], seen, undefined, direct ? HELLO : GMAIL)).filter((x) => x.orgId === o['Org ID']).map((x) => x.type)
      } catch (e) { notes.push(`${m['Mail ID']} waits: ${e.message}`); continue }
      if (types.some((t) => !['Out of office', 'Possible reply'].includes(t))) { await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: 'The lead replied or the mail bounced' }); continue }
      if (types.length) continue
      // The reply check may have acted on this lead since this run began (or while handling another lead just now).
      const [row, open] = [(await fresh('Outreach')).find((x) => x['Org ID'] === m['Org ID']), pausedLeads(await fresh('Alerts'))]
      if (!row || STOPPED.includes(row['Org Stage']) || row['Next mail'] === 'None') { await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: 'The lead replied or the mail bounced' }); continue }
      if (open.has(m['Org ID']) || (row['Hold until'] && row['Hold until'] > today)) continue
    }
    const done = { via, to: out.to, cc: out.cc }
    // Hello gives a ticket to whoever answers in it, even when the answer fails, so the owner gets it back every time.
    const giveToOwner = async (chatId, what) => {
      if (via !== 'hello' || !chatId || !assignee) return
      try {
        if (direct) await helloAssign(chatId, assignee.id)
        else await run('msg91', 'Assign_or_Unassign_Ticket', 'v4', { inbox_id: p.inboxId, chat_id: String(chatId), operation: 'assign', assignee_type: 'agent', assignee_id: String(assignee.id), type: 'mail' })
      } catch (e) {
        await raiseAlert({ id: `A-${m['Mail ID']}`, orgId: m['Org ID'], type: 'Failure', summary: `${what}, but assigning the ticket to ${out.owner.short} failed: ${e.message}` })
      }
    }
    try {
      if (via === 'gmail') {
        const ids = await gmailSend({ step, threadId: o['Gmail thread ID'], to: out.to, cc: out.cc, subject: m.Subject, content: out.content, isHtml: st.mailFormat !== 'text', fromName: st.gmailSignName })
        Object.assign(done, ids)
      } else if (direct) {
        Object.assign(done, await helloSend({ step, chatId: o['Hello chat ID'], messageId: o['Last message ID'], to: out.to, cc: out.cc, subject: m.Subject, content: out.content }))
      } else {
        const input = step === 1
          ? { email_mode: { is_reply: false }, email_config: { inbox_id: p.inboxId, to: out.to }, email_content: { subject: m.Subject, content: out.content }, ...(out.cc ? { recipients_extra: { cc: out.cc } } : {}) }
          : { email_mode: { is_reply: true }, email_config: { inbox_id: p.inboxId }, reply_config: { chat_id: String(o['Hello chat ID']), message_id: String(o['Last message ID']) }, email_content: { subjectThread: m.Subject, content: out.content }, ...(out.cc ? { recipients_extra: { cc: out.cc } } : {}) }
        const r = await run('msg91', 'Send_Mail_via_Hello', 'v6', input)
        if (r?.success === false) throw new Error(r.message || 'Hello did not send')
        Object.assign(done, idsOf(r))
      }
    } catch (e) {
      if (e instanceof NotConnected) { blockedBy[via] = e.message; waits.add(e.message); continue } // nothing went out: it waits for a new sign-in
      await fail(m, e.message)
      if (step > 1) await giveToOwner(o['Hello chat ID'], 'Not sent')
      continue
    }
    sent++
    done.at = istStamp()
    update((x) => { x.unrecorded[m['Mail ID']] = done })
    await record(m, o, step, done, st, today)
    await giveToOwner(done.chatId || o['Hello chat ID'], 'Sent')
  }
  if (!sent && waits.size) return { count: 0, summary: [...waits].join('; '), note: notes.join('; '), skip: true }
  return { count: sent, summary: `${sent} sent${st.testMode ? ' to test inboxes' : ''}`, note: notes.join('; ') }
}

// Writes a sent mail into the sheet. If this fails, the next run finishes it from the saved copy.
async function record(m, o, step, d, st, today) {
  await updateRow('Mails', m._rowNumber, { Status: 'Sent', 'Sent at': d.at, 'Sent to': d.to + (d.cc ? ` (Cc ${d.cc})` : ''), 'Test mode': st.testMode ? 'Yes' : 'No', Error: ' ' })
  const nextStep = step + 1
  await updateRow('Outreach', o._rowNumber, {
    'Org Stage': 'In outreach',
    'Follow-ups sent': step === 1 ? 'First email sent' : `Follow-up ${step - 1}`,
    'Next mail': nextStep <= 5 ? `Mail ${nextStep}` : 'None',
    'Next mail date': nextStep <= 5 ? followUpDate(today, st.followUpGapDays, st.holidays) : ' ',
    ...(d.via === 'gmail'
      ? { 'Gmail thread ID': step === 1 ? d.threadId : undefined }
      : { 'Hello chat ID': d.chatId ?? o['Hello chat ID'], 'Last message ID': d.messageId ?? o['Last message ID'] }),
    'Mail 1 subject': step === 1 ? m.Subject : undefined,
    'Stage Note': nextStep > 5 ? 'Sequence finished; no response yet' : undefined,
    'Last update': d.at
  })
  update((x) => { delete x.unrecorded[m['Mail ID']] })
}

async function fail(m, why) {
  await updateRow('Mails', m._rowNumber, { Status: 'Failed', Error: String(why).slice(0, 500) })
  await raiseAlert({ id: `S-${m['Mail ID']}`, orgId: m['Org ID'], type: 'Failure', summary: `${m['Mail ID']} not sent: ${why}` })
}

// After the send window: drafts still not approved move to the next working day.
export async function rollUnapproved({ countries = countriesOn(), deadline = Date.now() + 4 * 60_000 } = {}) {
  const st = getState().settings
  const today = todayIST()
  const next = nextWorkingDay(today, st.holidays)
  const late = (await fresh('Mails')).filter((m) => m.Status === 'Draft' && m['Due date'] <= today && countries.includes(countryOf(m['Org ID'])))
  let n = 0
  for (const m of late) {
    if (Date.now() > deadline) break // Embarko ends a call after 5 minutes; the next one, 5 minutes later, moves the rest
    await updateRow('Mails', m._rowNumber, { 'Due date': next })
    n++
  }
  return { count: n, summary: `${n} unapproved drafts moved to ${next}${n < late.length ? `, ${late.length - n} more in the next run` : ''}` }
}
