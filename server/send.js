// Slice 6a: send approved mails through MSG91 Hello, then assign Mail 1's ticket to the owner.
// Test mode: To becomes the owner's test inbox, Cc is dropped, and a top line says where it would have gone.
import { fresh, updateRow, run } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { getState } from './store.js'
import { ownerByShort } from './drafts.js'
import { todayIST, istStamp, nextWorkingDay, followUpDate, isWorkingDay, isTrue, sleep } from './util.js'

const STOPPED = ['In conversation', 'Won', 'Lost', 'Rejected']
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Plain text with [text](url) links -> simple HTML. Paragraphs on blank lines, <br> on single ones.
export function toHtml(text) {
  return String(text).split(/\n{2,}/).map((p) =>
    '<p>' + esc(p).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>').replace(/\n/g, '<br>') + '</p>'
  ).join('')
}
export const toText = (text) => String(text).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')

export function outgoing(mail, st) {
  const owner = ownerByShort(mail.Sender)
  let body = mail.Body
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

// Sends up to `max` due mails, `gapMs` apart. `force` skips the time-window check (the "Send now" button).
export async function sendDue({ max = 2, gapMs = 150_000, force = false } = {}) {
  const s = getState()
  const st = s.settings
  const p = s.picks.msg91
  const today = todayIST()
  if (st.pauseAllSending) return { count: 0, summary: 'Sending is paused' }
  if (!force && !isWorkingDay(today, st.holidays)) return { count: 0, summary: 'Not a working day' }
  if (!p.inboxId) return { count: 0, summary: 'Hello inbox not picked yet', skip: true }

  const [mails, outreach] = await Promise.all([fresh('Mails'), fresh('Outreach')])
  const sentToday = mails.filter((m) => m.Status === 'Sent' && String(m['Sent at']).startsWith(today)).length
  const due = mails.filter((m) => m.Status === 'Approved' && m['Due date'] <= today)
    .sort((a, b) => a['Due date'].localeCompare(b['Due date']) || a.Step.localeCompare(b.Step))
  let sent = 0
  const notes = []

  for (const m of due) {
    if (sent >= max) break
    if (sentToday + sent >= st.dailySendCap) { notes.push(`daily cap of ${st.dailySendCap} reached`); break }
    const o = outreach.find((x) => x['Org ID'] === m['Org ID'])
    const step = Number(String(m.Step).replace(/\D/g, ''))
    if (!o || isTrue(o['Do not contact']) || STOPPED.includes(o['Org Stage'])) {
      await updateRow('Mails', m._rowNumber, { Status: 'Skipped', Error: 'Lead stopped before sending' })
      continue
    }
    if (o['Hold until'] && o['Hold until'] > today) continue
    const out = outgoing(m, st)
    const assignee = p.assignees[out.owner?.key]
    if (!out.owner || !out.to) { await fail(m, 'No sender or recipient'); continue }
    if (step === 1 && !assignee) { notes.push(`${out.owner.short}'s Hello agent not picked`); continue }
    if (step > 1 && !(o['Hello chat ID'] && o['Last message ID'])) { await fail(m, 'No Hello thread saved from Mail 1'); continue }

    if (sent > 0) await sleep(gapMs)
    try {
      const input = step === 1
        ? { email_mode: { is_reply: false }, email_config: { inbox_id: p.inboxId, to: out.to }, email_content: { subject: m.Subject, content: out.content }, ...(out.cc ? { recipients_extra: { cc: out.cc } } : {}) }
        : { email_mode: { is_reply: true }, email_config: { inbox_id: p.inboxId }, reply_config: { chat_id: String(o['Hello chat ID']), message_id: String(o['Last message ID']) }, email_content: { subjectThread: m.Subject, content: out.content }, ...(out.cc ? { recipients_extra: { cc: out.cc } } : {}) }
      const r = await run('msg91', 'Send_Mail_via_Hello', 'v6', input)
      if (r?.success === false) throw new Error(r.message || 'Hello did not send')
      const ids = idsOf(r)
      const at = istStamp()
      await updateRow('Mails', m._rowNumber, { Status: 'Sent', 'Sent at': at, 'Sent to': out.to + (out.cc ? ` (Cc ${out.cc})` : ''), 'Test mode': st.testMode ? 'Yes' : 'No', Error: ' ' })
      const nextStep = step + 1
      await updateRow('Outreach', o._rowNumber, {
        'Org Stage': 'In outreach',
        'Follow-ups sent': step === 1 ? 'First email sent' : `Follow-up ${step - 1}`,
        'Next mail': nextStep <= 5 ? `Mail ${nextStep}` : 'None',
        'Next mail date': nextStep <= 5 ? followUpDate(today, st.followUpGapDays, st.holidays) : ' ',
        'Hello chat ID': ids.chatId ?? o['Hello chat ID'],
        'Last message ID': ids.messageId ?? o['Last message ID'],
        'Mail 1 subject': step === 1 ? m.Subject : undefined,
        'Stage Note': nextStep > 5 ? 'Sequence finished; no response yet' : undefined,
        'Last update': at
      })
      if (step === 1 && ids.chatId) {
        try {
          await run('msg91', 'Assign_or_Unassign_Ticket', 'v4', { inbox_id: p.inboxId, chat_id: String(ids.chatId), operation: 'assign', assignee_type: 'agent', assignee_id: String(assignee.id), type: 'mail' })
        } catch (e) {
          await raiseAlert({ id: `A-${m['Mail ID']}`, orgId: m['Org ID'], type: 'Failure', summary: `Sent, but assigning the ticket to ${out.owner.short} failed: ${e.message}` })
        }
      }
      sent++
    } catch (e) {
      await fail(m, e.message)
    }
  }
  return { count: sent, summary: `${sent} sent${st.testMode ? ' to test inboxes' : ''}`, note: notes.join('; ') }
}

async function fail(m, why) {
  await updateRow('Mails', m._rowNumber, { Status: 'Failed', Error: String(why).slice(0, 500) })
  await raiseAlert({ id: `S-${m['Mail ID']}`, orgId: m['Org ID'], type: 'Failure', summary: `${m['Mail ID']} not sent: ${why}` })
}

// After the send window: drafts still not approved move to the next working day.
export async function rollUnapproved() {
  const st = getState().settings
  const today = todayIST()
  const next = nextWorkingDay(today, st.holidays)
  const late = (await fresh('Mails')).filter((m) => m.Status === 'Draft' && m['Due date'] <= today)
  for (const m of late) await updateRow('Mails', m._rowNumber, { 'Due date': next })
  return { count: late.length, summary: `${late.length} unapproved drafts moved to ${next}` }
}
