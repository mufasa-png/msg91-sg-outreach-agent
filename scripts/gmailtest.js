// End-to-end check of the Gmail and Hello channels against an in-memory sheet and mailbox. No network, no real sends.
// Run: node scripts/gmailtest.js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-gmail-'))
Object.assign(process.env, { VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x', SPREADSHEET_ID: 'fake' })
const { viasocket } = await import('../server/viasocket.js')
const { TAB_IDS } = await import('../server/sheet.js')
const { getState, update } = await import('../server/store.js')
const { sendDue, signAs } = await import('../server/send.js')
const { checkReplies } = await import('../server/replies.js')
const { markReplied } = await import('../server/inbox.js')
const { newText } = await import('../server/gmail.js')
const { todayIST, addDays } = await import('../server/util.js')

const ME = 'manager@example.com'
const today = todayIST()
let db, calls, threads, seq, breakOutreach, box, searchDown
const tabOf = (id) => Object.keys(TAB_IDS).find((k) => TAB_IDS[k] === String(id))
viasocket.runAction = async (script, action, input) => {
  calls.push({ script, action, input })
  if (action === 'List_Rows_in_Sheet') return db[tabOf(input.sheet_id)].map((r, i) => ({ ...r, _rowNumber: i + 2 }))
  if (action === 'Add_Multiple_Rows') { const r = JSON.parse(input.rows_json); db[tabOf(input.sheet_id)].push(...r); return { appendedRows: r.length } }
  if (action === 'Update_Spreadsheet_Row') {
    const tab = tabOf(input.grid_Id)
    if (breakOutreach && tab === 'Outreach') throw new Error('Sheets is down')
    const row = db[tab][input.record - 2]
    for (const [k, v] of Object.entries(input.column_name)) {
      const key = Object.keys(row).find((h) => h.replace(/[ ']/g, '_') === k) || k.replace(/_/g, ' ')
      row[key] = v.trim()
    }
    return {}
  }
  if (action === 'Get_Profile') return { emailAddress: ME }
  if (action === 'Send_Email') { const id = 't' + ++seq; threads[id] = [{ from: `Manager <${ME}>`, messageId: id }]; return { id, threadId: id } }
  if (action === 'Reply_To_Thread') { const id = 'm' + ++seq; threads[input.threadId].push({ from: ME, messageId: id }); return { id, threadId: input.threadId } }
  if (action === 'Get_Thread_Replies') { const [originalMessage, ...replies] = threads[input.thread_id]; return { originalMessage, replies } }
  if (action === 'Search_Email_Messages') {
    if (searchDown) return { success: false, message: 'Something failed' }
    const q = input.ai_query
    const froms = [...q.matchAll(/from:(\S+?)[)}\s]/g)].map((x) => x[1]); const subs = [...q.matchAll(/subject:"([^"]+)"/g)].map((x) => x[1])
    const hit = box.filter((m) => froms.some((f) => m.from.toLowerCase().includes(f)) || subs.some((s) => m.subject.toLowerCase().includes(s)))
    const start = Number(input.pagination.pageToken || 0); const page = hit.slice().reverse().slice(start, start + 2)
    return page.length ? { emails: page, ...(hit.length > start + 2 ? { nextPageToken: String(start + 2) } : {}) } : { message: 'No emails found' }
  }
  if (action === 'Send_Mail_via_Hello') return { chat_id: 'c1', message_id: 'hm1' }
  if (action === 'Assign_or_Unassign_Ticket') return {}
  if (action === 'Search_Tickets') return { tickets: [] }
  throw new Error('unexpected action ' + action)
}
const body = (extra = '') => `Hi Alex,\n\nSee [details](https://msg91.com/startups).${extra}\n\nBest regards,\nAditi Sharma\nPartnerships, MSG91`
const mail = (step, o = {}) => ({ 'Mail ID': `S001-M${step}`, 'Org ID': 'S001', Step: `Mail ${step}`, Sender: 'Aditi', To: 'alex@acme.sg', Cc: 'bea@acme.sg', Subject: step === 1 ? 'Hello' : 'Re: Hello', Body: body(), Status: 'Approved', 'Due date': today, 'Test mode': '', ...o })
function reset(settings = {}) {
  db = { 'Partner Master': [], Outreach: [{ 'Org ID': 'S001', Owner: 'Aditi', 'Org Stage': 'New', 'Next mail': 'Mail 1' }], Mails: [mail(1)], Contacts: [{ 'Org ID': 'S001', Name: 'Alex', Email: 'alex@acme.sg', Role: 'To', 'Email status': 'verified' }], Alerts: [], Runs: [], Meetings: [] }
  calls = []; threads = {}; seq = 0; breakOutreach = false; box = []; searchDown = false
  update((s) => {
    s.connections = { 'google-sheets': { scriptId: 'sheet' }, gmail: { scriptId: 'gm' }, msg91: { scriptId: 'hello' } }
    s.picks.gmail = { email: null }
    s.picks.msg91 = { inboxId: null, assignees: {} }
    s.unrecorded = {}
    Object.assign(s.settings, { testMode: true, pauseAllSending: false, mailChannel: 'gmail', gmailSignName: '', gmailSignTitle: '', gmailDailySendCap: 20 }, settings)
  })
}
const go = () => sendDue({ gapMs: 0, force: true })
const did = (a) => calls.filter((c) => c.action === a)
const lead = () => db.Outreach[0]
const incoming = (m) => threads.t1.push({ messageId: 'in' + ++seq, from: 'Alex Tan <alex@acme.sg>', subject: 'Re: Hello', ...m })
let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }

await ok('test mode: Mail 1 goes to the owner\'s test inbox only, and the thread is saved', async () => {
  reset()
  assert.equal((await go()).count, 1)
  const i = did('Send_Email')[0].input
  assert.equal(i.to, 'aditisharma@viasocket.com')
  assert.equal(i.cc, undefined)
  assert.match(i.messageBody, /TEST: would go to alex@acme\.sg, Cc: bea@acme\.sg/)
  assert.equal(lead()['Gmail thread ID'], 't1')
  assert.equal(lead()['Next mail'], 'Mail 2')
  assert.equal(db.Mails[0].Status, 'Sent')
  assert.equal((await go()).count, 0) // not sent twice
  assert.equal(did('Send_Mail_via_Hello').length, 0)
})
await ok('follow-up replies in the same thread, to the test inbox', async () => {
  db.Mails.push(mail(2))
  assert.equal((await go()).count, 1)
  const i = did('Reply_To_Thread')[0].input
  assert.deepEqual([i.threadId, i.replyMode, i.to, i.cc, i.messageType], ['t1', 'specific', 'aditisharma@viasocket.com', undefined, 'html'])
  assert.equal(lead()['Next mail'], 'Mail 3')
})
await ok('a reply is found once, stops the follow-ups and alerts; our own messages are ignored', async () => {
  assert.equal((await checkReplies()).count, 0)
  incoming({ plainBody: 'Sounds good, Tuesday works.\n\nOn Wed, 23 Dec 2026 at 11:40, Manager <manager@example.com> wrote:\n> Hi Alex, contact us or unsubscribe' })
  assert.equal((await checkReplies()).count, 1)
  assert.deepEqual([lead()['Org Stage'], lead()['Next mail']], ['In conversation', 'None'])
  assert.deepEqual([db.Alerts[0].Type, db.Alerts[0].From, db.Alerts[0].Summary], ['Reply', 'alex@acme.sg', 'Re: Hello: Sounds good, Tuesday works.\nhttps://mail.google.com/mail/u/0/#all/t1'])
  assert.equal((await checkReplies()).count, 0)
  assert.equal(db.Alerts.length, 1)
})
await ok('a reply that arrives just before a follow-up stops it', async () => {
  reset(); await go(); db.Mails.push(mail(2))
  incoming({ plainBody: 'Happy to talk' })
  assert.equal((await go()).count, 0)
  assert.equal(did('Reply_To_Thread').length, 0)
  assert.equal(db.Mails[1].Status, 'Skipped')
})
await ok('if the thread cannot be read, the follow-up waits', async () => {
  reset(); await go(); db.Mails.push(mail(2)); const keep = threads.t1; delete threads.t1
  assert.equal((await go()).count, 0)
  assert.equal(db.Mails[1].Status, 'Approved')
  threads.t1 = keep
  assert.equal((await go()).count, 1)
})
await ok('out of office holds; not interested ends; bounce stops and marks the contact', async () => {
  reset(); await go(); db.Mails.push(mail(2)); incoming({ subject: 'Automatic reply: Hello', plainBody: 'I am out of office.' })
  assert.equal((await go()).count, 0)
  assert.equal(db.Mails[1].Status, 'Approved'); assert.equal(lead()['Hold until'], addDays(today, 7))
  reset(); await go(); incoming({ plainBody: 'Not interested, thanks.' }); await checkReplies()
  assert.deepEqual([lead()['Org Stage'], lead()['Do not contact']], ['Lost', 'TRUE'])
  reset(); await go(); db.Mails.push(mail(2)); incoming({ from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', subject: 'Delivery Status Notification (Failure)', plainBody: 'Address not found: alex@acme.sg' }); await checkReplies()
  assert.deepEqual([db.Alerts[0].Type, db.Contacts[0]['Email status']], ['Bounce', 'bounced'])
  assert.equal((await go()).count, 0); assert.equal(db.Mails[1].Status, 'Skipped')
})
await ok('real sending waits for the signature, then goes to the real people signed by the Gmail owner', async () => {
  reset({ testMode: false })
  assert.match((await go()).summary, /signature name is not set/)
  assert.equal(did('Send_Email').length, 0); assert.equal(db.Mails[0].Status, 'Approved')
  update((s) => { s.settings.gmailSignName = 'Example Manager' })
  await go()
  const i = did('Send_Email')[0].input
  assert.deepEqual([i.to, i.cc, i.fromName], ['alex@acme.sg', 'bea@acme.sg', 'Example Manager'])
  assert.match(i.messageBody, /Example Manager<br>Partnerships, MSG91/); assert.doesNotMatch(i.messageBody, /Aditi|TEST/)
  assert.ok(signAs(body(), 'Aditi Sharma', { gmailSignName: 'A', gmailSignTitle: 'Head, MSG91' }).endsWith('\n\nBest regards,\nA\nHead, MSG91'))
})
await ok('a real follow-up is refused when Mail 1 was only a test', async () => {
  reset(); await go(); update((s) => Object.assign(s.settings, { testMode: false, gmailSignName: 'A' })); db.Mails.push(mail(2))
  await go(); assert.equal(did('Reply_To_Thread').length, 0); assert.equal(db.Mails[1].Status, 'Failed')
})
await ok('sheet failure after a send never sends the mail twice', async () => {
  reset(); breakOutreach = true
  await assert.rejects(go()); db.Mails[0].Status = 'Approved'; breakOutreach = false
  await go(); assert.equal(did('Send_Email').length, 1); assert.equal(lead()['Gmail thread ID'], 't1'); assert.deepEqual(getState().unrecorded, {})
})
await ok('Gmail daily cap', async () => {
  reset({ gmailDailySendCap: 1 }); await go(); db.Mails.push(mail(2)); assert.equal((await go()).count, 0); assert.equal(db.Mails[1].Status, 'Approved')
})
await ok('Hello still works, and its leads stay on Hello after switching to Gmail', async () => {
  reset({ mailChannel: 'hello' })
  assert.match((await go()).summary, /inbox not picked/)
  update((s) => { s.picks.msg91 = { inboxId: 'i1', assignees: { aditi: { id: '9' } } } })
  await go()
  assert.equal(did('Send_Mail_via_Hello')[0].input.email_mode.is_reply, false); assert.equal(did('Assign_or_Unassign_Ticket').length, 1)
  assert.equal(lead()['Hello chat ID'], 'c1')
  update((s) => { s.settings.mailChannel = 'gmail' }); db.Mails.push(mail(2)); await go()
  assert.deepEqual(did('Send_Mail_via_Hello')[1].input.reply_config, { chat_id: 'c1', message_id: 'hm1' }); assert.equal(did('Reply_To_Thread').length, 0)
})
// ---------- replies sent as a separate new mail ----------
const live = { testMode: false, gmailSignName: 'A' }
const apart = (m) => { const id = 'x' + ++seq; box.push({ id, threadId: 'T' + id, from: 'Alex Tan <alex@acme.sg>', subject: 'Quick question', body: { plain: 'Can we talk on Tuesday?', html: '' }, ...m }) }
const possible = () => db.Alerts.filter((a) => a.Type === 'Possible reply')
const start = async (s = live) => { reset(s); await go(); db.Mails.push(mail(2)); calls = [] }
await ok('separate mail: a person we mailed counts as a reply, once', async () => {
  await start(); apart({}); assert.equal((await checkReplies()).count, 1)
  assert.deepEqual([lead()['Org Stage'], lead()['Next mail'], db.Alerts[0].Type], ['In conversation', 'None', 'Reply'])
  assert.equal((await checkReplies()).count, 0); await go(); assert.equal(did('Reply_To_Thread').length, 0)
  const q = did('Search_Email_Messages')[0].input.ai_query
  assert.match(q, /^\{from:alex@acme\.sg from:bea@acme\.sg from:acme\.sg subject:"hello"\} after:\d{10} in:anywhere -in:sent -in:drafts$/)
})
await ok('separate mail: found just before a follow-up; a failed search makes it wait', async () => {
  await start(); searchDown = true; assert.equal((await go()).count, 0); assert.equal(db.Mails[1].Status, 'Approved')
  searchDown = false; apart({}); await go(); assert.equal(did('Reply_To_Thread').length, 0); assert.equal(db.Mails[1].Status, 'Skipped')
})
await ok('separate mail: a colleague pauses; "not a reply" continues and is not asked again', async () => {
  await start(); apart({ from: 'cat@hq.acme.sg' }); assert.equal((await go()).count, 0)
  assert.equal(db.Mails[1].Status, 'Approved'); assert.equal(lead()['Org Stage'], 'In outreach'); assert.equal(possible().length, 1)
  assert.equal((await go()).count, 0); await checkReplies(); assert.equal(db.Alerts.length, 1)
  db.Alerts[0]['Handled by'] = 'Aditi'
  apart({ from: 'cat@hq.acme.sg', threadId: box[0].threadId }); assert.equal((await go()).count, 1); assert.equal(db.Alerts.length, 1)
})
await ok('separate mail: "yes" stops the follow-ups and leaves a normal reply open', async () => {
  await start(); apart({ from: 'someone@gmail.com', subject: 'RE: Fwd: Hello' }); await checkReplies(); assert.equal(possible().length, 1)
  await markReplied('S001', 'Aditi')
  assert.deepEqual([lead()['Org Stage'], lead()['Next mail'], db.Alerts[0].Type, db.Alerts[0]['Handled by']], ['In conversation', 'None', 'Reply', undefined])
  await go(); assert.equal(db.Mails[1].Status, 'Skipped')
})
await ok('separate mail: unrelated, automatic and own mail is ignored', async () => {
  await start()
  apart({ from: 'x@gmail.com' }); apart({ from: 'x@other.sg', subject: 'Hello world' }); apart({ from: ME, subject: 'Hello' }); apart({ from: 'pal@example.com', subject: 'Fwd: Hello' }); apart({ from: 'pal@msg91.com', subject: 'Fwd: Hello' })
  apart({ from: 'news@acme.sg', body: { plain: '', html: '<p>Events</p><a href="https://a.b">Unsubscribe</a>' } }); apart({ from: 'cat@acme.sg', subject: 'Invitation: Demo day' }); apart({ from: 'cat@acme.sg', subject: 'Automatic reply: Hello' }); apart({ from: 'no-reply@acme.sg' })
  assert.equal((await checkReplies()).count, 0); assert.equal(db.Alerts.length, 0); assert.equal((await go()).count, 1)
})
await ok('separate mail: out of office holds, a bounce stops, a newsletter from our contact only asks', async () => {
  await start(); apart({ subject: 'Automatic reply: Hello', body: { plain: 'I am out of office.' } }); assert.equal((await go()).count, 0); assert.equal(lead()['Hold until'], addDays(today, 7)); assert.equal(db.Mails[1].Status, 'Approved')
  await start(); apart({ from: 'postmaster@acme.sg', subject: 'Undeliverable: Hello', body: { plain: 'Could not be delivered to alex@acme.sg' } }); await checkReplies(); assert.equal(db.Contacts[0]['Email status'], 'bounced'); assert.equal(lead()['Next mail'], 'None')
  await start(); apart({ body: { plain: 'News. Unsubscribe: https://a.b', html: '' } }); await checkReplies(); assert.equal(possible().length, 1); assert.equal(lead()['Org Stage'], 'In outreach')
})
const second = () => { db.Outreach.push({ 'Org ID': 'S002', Owner: 'Aditi', 'Org Stage': 'New', 'Next mail': 'Mail 1' }); db.Mails.push(mail(1, { 'Mail ID': 'S002-M1', 'Org ID': 'S002', To: 'dan@acme.sg', Cc: '', Subject: 'Other' })) }
await ok('separate mail: two leads on one domain are both paused, also inside one send run', async () => {
  reset(live); second(); await go(); db.Mails.push(mail(2), mail(2, { 'Mail ID': 'S002-M2', 'Org ID': 'S002' }))
  apart({ from: 'cat@acme.sg' }); assert.equal((await go()).count, 0); assert.deepEqual(possible().map((a) => a['Org ID']).sort(), ['S001', 'S002'])
})
await ok('separate mail: in another lead\'s thread it does not pause this one; search reads every page', async () => {
  reset(live); second(); await go(); apart({ from: 'dan@acme.sg', threadId: db.Outreach[1]['Gmail thread ID'] }); await checkReplies(); assert.equal(db.Alerts.length, 0)
  for (let i = 0; i < 5; i++) apart({ from: 'cat@acme.sg' }); await checkReplies(); assert.equal(possible().length, 10)
})
await ok('replies in two threads at once are both counted', async () => {
  reset(live); second(); await go()
  for (const o of db.Outreach) threads[o['Gmail thread ID']].push({ messageId: 'r' + ++seq, from: 'dan@acme.sg', subject: 'Re: Hello', plainBody: 'Yes' })
  assert.equal((await checkReplies()).count, 2)
})
await ok('separate mail: test leads match only the test inbox with our subject', async () => {
  await start({}); apart({}); apart({ from: 'aditisharma@viasocket.com', subject: 'Lunch?' }); assert.equal((await checkReplies()).count, 0)
  apart({ from: 'aditisharma@viasocket.com', subject: 'Hello' }); assert.equal((await checkReplies()).count, 1); assert.equal(lead()['Org Stage'], 'In conversation')
})
await ok('quoted text is removed from replies', () => {
  assert.equal(newText({ plainBody: 'Yes please\n\n-----Original Message-----\nFrom: x' }), 'Yes please')
  assert.equal(newText({ plainBody: 'Ok\r\n\r\nOn Wed, 23 Dec 2026, Manager\r\n<manager@example.com> wrote:\r\n> hi' }), 'Ok')
  assert.equal(newText({ plainBody: 'Fine\nFrom: Manager\nSent: Wednesday\nhi' }), 'Fine')
  assert.equal(newText({ htmlBody: '<div>Sure &amp; thanks</div><div class="gmail_quote">On x wrote: unsubscribe</div>' }), 'Sure & thanks')
  assert.equal(newText({ plainBody: 'On Tuesday I am free.' }), 'On Tuesday I am free.')
})
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true })
console.log(`\n${n} channel checks passed`)
