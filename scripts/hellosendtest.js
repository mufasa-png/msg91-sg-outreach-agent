// End-to-end check of the Hello route (direct sign-in) against a made-up Hello server and an in-memory sheet.
// No real mail, no network outside this computer. Run: node scripts/hellosendtest.js
import http from 'node:http'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const OURS = 'partners@msg91.com'
let f, db
const srv = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c
  const a = JSON.parse(b).params.arguments
  const u = new URL(a.url); const method = a.method || 'GET'
  f.log.push({ method, path: u.pathname, query: a.query, body: a.body })
  if (f.hiccups > 0 && (method === 'GET' || f.hiccupAll)) { f.hiccups--; res.writeHead(504); return res.end() }
  const reply = (data, status = 200) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ status, ok: status < 400, data }) }] } })) }
  const p = u.pathname
  if (p === '/get-agent-details') return f.signedOut ? reply({}, 401) : reply({ data: { get_agent_setting: { firstName: 'Shristi Singh', lastName: 'Thakur' }, get_all_accounts: [{ id: '1', name: 'Other' }, { id: '2', name: 'Right' }], get_current_account: { id: f.company, name: f.company } } })
  if (p === '/user/switch-account/') { f.company = String(a.body.id); return reply({ success: true }) }
  if (p === '/v2/inbox/') return reply({ data: { inboxes_list: f.company === '2' ? [{ id: 146, name: 'P', email: OURS }] : [] } })
  if (p === '/inboxes/146/participants') return reply({ data: { agent: [{ id: 11, name: 'Aditi Sharma', is_permitted: true }, { id: 12, name: 'Divyansh Jain', is_permitted: false }, { id: 13, name: 'Shristi Singh Thakur', is_permitted: true }] } })
  if (p === '/v2/send/') {
    if (f.company !== '2') return reply({ success: false, message: 'No inbox exists' }, 400)
    if (f.refuse) return reply({ message: 'Invalid email address' }, 400)
    if (f.lostBefore) { res.writeHead(502); return res.end() }
    const id = a.body.chat_id || ++f.seq
    if (a.body.chat_id) { // as the real Hello does
      const t = f.tickets.get(id); t.assignee = 13
      const c = a.body.content; const m = t.messages.find((x) => x.message_id === c.message_id)
      if (a.body.message_type !== 'text-attachment' || !m || c.thread_id !== m.thread_id || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d\d:\d\d$/.test(c.time_zone) || !Array.isArray(c.mentioned_agent_id)) return reply({ message: 'Something went wrong...' }, 500)
    }
    const m = add(id, { from: OURS, to: a.body.to, cc: a.body.content.cc, subject: a.body.content.subject, body: a.body.content.text }, a.body.to)
    if (f.lostAfter) { res.writeHead(502); return res.end() }
    return reply({ success: true, data: { chat_id: id, message_id: m.message_id } })
  }
  const one = p.match(/^\/mail-details\/(\d+)$/)
  if (one) { if (f.readDown) return reply({ message: 'x' }, 500); const t = f.tickets.get(Number(one[1])); return reply({ success: true, data: { data: [...t.messages].reverse() } }) }
  if (p === '/v2/mail-channel/') {
    const l = [...f.tickets.values()].filter((t) => t.state === a.query.type).sort((x, y) => y.messages.at(-1).timetoken - x.messages.at(-1).timetoken)
    return reply({ total_chat_count: l.length, chat_channels: l.slice(a.query.start_from - 1, a.query.start_from - 1 + a.query.page_size).map((t) => ({ id: t.id, customer_mail: t.customer, subject: t.messages[0].subject, last_message: { timetoken: t.messages.at(-1).timetoken } })) })
  }
  if (method === 'PUT' && /^\/v2\/mail-channel\/\d+$/.test(p)) { if (f.assignDown) return reply({ message: 'permission denied' }, 403); f.tickets.get(Number(p.split('/').pop())).assignee = a.body.assignee_id; return reply({ success: true }) }
  reply({ message: 'unexpected ' + p }, 404)
})
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-hello-'))
Object.assign(process.env, { RETRY_SCALE: '0', DATA_DIR: dir, SESSION_SECRET: 't', HELLO_MCP_URL: `http://127.0.0.1:${srv.address().port}/mcp`, VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x', SPREADSHEET_ID: 'fake' })

const { viasocket } = await import('../server/viasocket.js')
const { TAB_IDS } = await import('../server/sheet.js')
const { getState, update } = await import('../server/store.js')
const { seal } = await import('../server/hello-mcp.js')
const { setupHello } = await import('../server/hello.js')
const { sendDue } = await import('../server/send.js')
const { checkReplies } = await import('../server/replies.js')
const { todayIST, istStamp, addDays } = await import('../server/util.js')
const today = todayIST()

function add(id, m, customer) {
  if (!f.tickets.has(id)) f.tickets.set(id, { id, customer, state: 'open', messages: [] })
  const t = f.tickets.get(id)
  const msg = { message_id: ++f.seq + 5000, chat_id: id, thread_id: id + 7000, status: 1, timetoken: Date.now() + f.seq, cc: [], ...m }
  t.messages.push(msg); return msg
}
const tabOf = (id) => Object.keys(TAB_IDS).find((k) => TAB_IDS[k] === String(id))
viasocket.runAction = async (script, action, input) => {
  if (action === 'List_Rows_in_Sheet' && f.quota > 0) { f.quota--; throw Object.assign(new Error('Quota exceeded'), { status: 400, body: { success: false, errorMsg: { status: 429 } } }) }
  if (action === 'List_Rows_in_Sheet') return db[tabOf(input.sheet_id)].map((r, i) => ({ ...r, _rowNumber: i + 2 }))
  if (action === 'Add_Multiple_Rows') { const r = JSON.parse(input.rows_json); db[tabOf(input.sheet_id)].push(...r); return { appendedRows: r.length } }
  if (action === 'Update_Spreadsheet_Row') {
    const row = db[tabOf(input.grid_Id)][input.record - 2]
    for (const [k, v] of Object.entries(input.column_name)) row[Object.keys(row).find((h) => h.replace(/[ ']/g, '_') === k) || k.replace(/_/g, ' ')] = v.trim()
    return {}
  }
  throw new Error('a viaSocket app other than Sheets was used: ' + action)
}
const mail = (step, o = {}) => ({ 'Mail ID': `S001-M${step}`, 'Org ID': 'S001', Step: `Mail ${step}`, Sender: 'Aditi', To: 'alex@acme.sg', Cc: 'bea@acme.sg, cy@acme.sg', Subject: step === 1 ? 'Hello' : 'Re: Hello', Body: 'Hi Alex,\n\nDetails:\nhttps://msg91.com/startups\n\nBest regards,\nAditi Sharma\nPartnerships, MSG91', Status: 'Approved', 'Due date': today, 'Test mode': '', ...o })
async function reset(settings = {}) {
  f = { company: '2', seq: 100, log: [], tickets: new Map() }
  db = { 'Partner Master': [], Outreach: [{ 'Org ID': 'S001', Owner: 'Aditi', 'Org Stage': 'New', 'Next mail': 'Mail 1' }], Mails: [mail(1)], Contacts: [{ 'Org ID': 'S001', Name: 'Alex', Email: 'alex@acme.sg', Role: 'To', 'Email status': 'verified' }], Alerts: [], Runs: [], Meetings: [] }
  update((s) => {
    s.connections = { 'google-sheets': { scriptId: 'sheet' }, gmail: { scriptId: 'gm' } } // no lead has a Gmail thread, so Gmail is never called
    s.helloMcp = { tokens: seal({ access: 'A' }), companyId: '2', companyName: 'Right' }
    s.unrecorded = {}; delete s.helloCheckedAt
    Object.assign(s.settings, { testMode: false, pauseAllSending: false, mailChannel: 'hello', dailySendCap: 80 }, settings)
  })
  await setupHello()
  f.log = []
}
const go = () => sendDue({ gapMs: 0, force: true })
const sends = () => f.log.filter((l) => l.path === '/v2/send/')
const lead = () => db.Outreach[0]
const chat = () => Number(lead()['Hello chat ID'])
// Mail 1 out ten minutes ago, Mail 2 ready.
const start = async (s) => { await reset(s); await go(); db.Mails[0]['Sent at'] = istStamp(Date.now() - 600_000); db.Mails.push(mail(2)); f.log = [] }
let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }

try {
  await ok('partners@ and the owners\' agents are found; an agent without access is not used', async () => {
    await reset()
    assert.deepEqual(getState().picks.msg91, { inboxId: '146', inboxLabel: OURS, assignees: { shristi: { id: '13', label: 'Shristi Singh Thakur' }, aditi: { id: '11', label: 'Aditi Sharma' } } })
  })
  await ok('Mail 1: new ticket, both Cc, clickable link, assigned to the owner, IDs saved', async () => {
    await reset(); assert.equal((await go()).count, 1)
    const b = sends()[0].body
    assert.deepEqual([b.compose, b.inbox_id, b.to, b.content.cc, b.content.subject, b.type, b.message_type], [true, 146, 'alex@acme.sg', ['bea@acme.sg', 'cy@acme.sg'], 'Hello', 'mail', 'text'])
    assert.match(b.content.text, /<a href="https:\/\/msg91\.com\/startups">https:\/\/msg91\.com\/startups<\/a>/)
    assert.equal(f.tickets.get(chat()).assignee, 11); assert.ok(lead()['Last message ID']); assert.equal(lead()['Org Stage'], 'In outreach')
  })
  await ok('the signed-in person signs, the lead\'s owner gets the ticket', async () => {
    await reset(); await go()
    assert.match(sends()[0].body.content.text, /Best regards,<br>Shristi Singh Thakur<br>Partnerships, MSG91<\/p>$/); assert.doesNotMatch(sends()[0].body.content.text, /Aditi/); assert.equal(f.tickets.get(chat()).assignee, 11)
    await reset(); db.Mails[0].Body = 'Hi Alex,\n\nBest regards,\nSomeone Else'; await go(); assert.match(sends()[0].body.content.text, /Someone Else/)
  })
  await ok('test mode: only the owner\'s test inbox, no Cc', async () => {
    await reset({ testMode: true }); await go()
    assert.deepEqual([sends()[0].body.to, sends()[0].body.content.cc], ['aditisharma@viasocket.com', []]); assert.match(sends()[0].body.content.text, /TEST: would go to alex@acme\.sg/)
  })
  await ok('a follow-up answers the last mail in the same ticket', async () => {
    await start(); const last = Number(lead()['Last message ID']); assert.equal((await go()).count, 1)
    const b = sends()[0].body
    assert.deepEqual([b.compose, b.chat_id, b.content.message_id, b.to], [undefined, chat(), last, 'alex@acme.sg']); assert.notEqual(Number(lead()['Last message ID']), last); assert.equal(b.content.subject, 'Hello')
    assert.equal(f.tickets.get(chat()).assignee, 11)
  })
  await ok('a follow-up Hello rejects is not sent twice, and the ticket goes back to its owner', async () => {
    await start(); f.tickets.get(chat()).assignee = 13; f.refuse = true; await go(); await go()
    assert.equal(sends().length, 1); assert.equal(db.Mails[1].Status, 'Failed'); assert.equal(f.tickets.get(chat()).assignee, 11)
  })
  await ok('another company open in Hello: moved back before sending', async () => { await reset(); f.company = '1'; assert.equal((await go()).count, 1); assert.equal(f.company, '2') })
  await ok('signed out: the mail waits, not failed', async () => { await reset(); f.signedOut = true; const r = await go(); assert.equal(r.count, 0); assert.match(r.summary, /new sign-in/); assert.equal(db.Mails[0].Status, 'Approved'); assert.equal(sends().length, 0) })
  await ok('Hello refuses: marked failed, tried once', async () => { await reset(); f.refuse = true; await go(); assert.equal(db.Mails[0].Status, 'Failed'); assert.equal(sends().length, 1) })
  await ok('answer lost after sending: found in Hello, recorded, not sent twice', async () => {
    await reset(); f.lostAfter = true; assert.equal((await go()).count, 1); assert.equal(sends().length, 1); assert.equal(db.Mails[0].Status, 'Sent'); assert.ok(f.tickets.has(chat()))
    await start(); f.lostAfter = true; assert.equal((await go()).count, 1); assert.equal(sends().length, 1); assert.equal(db.Mails[1].Status, 'Sent')
  })
  await ok('answer lost and nothing in Hello: a person is asked to look', async () => { await reset(); f.lostBefore = true; await go(); assert.equal(sends().length, 1); assert.match(db.Mails[0].Error, /Unclear/); await go(); assert.equal(sends().length, 1) })
  await ok('assigning fails: the mail stays sent, with an alert', async () => { await reset(); f.assignDown = true; await go(); assert.equal(db.Mails[0].Status, 'Sent'); assert.match(db.Alerts[0].Summary, /assigning the ticket to Aditi failed/) })
  await ok('a reply in the ticket stops the follow-up', async () => { await start(); add(chat(), { from: 'alex@acme.sg', subject: 'Re: Hello', body: '<div>Sounds good, Tuesday works.</div>' }); assert.equal((await go()).count, 0); assert.equal(sends().length, 0); assert.equal(lead()['Org Stage'], 'In conversation'); assert.equal(db.Alerts[0].Type, 'Reply') })
  await ok('the 15-minute check finds it too, once', async () => { await start(); add(chat(), { from: 'alex@acme.sg', subject: 'Re: Hello', body: 'Yes' }); assert.equal((await checkReplies()).count, 1); await checkReplies(); assert.equal(db.Alerts.length, 1) })
  await ok('out of office: follow-ups held', async () => { await start(); add(chat(), { from: 'alex@acme.sg', subject: 'Automatic reply: Hello', body: 'I am out of office' }); await checkReplies(); assert.equal(lead()['Hold until'], addDays(today, 7)); assert.equal((await go()).count, 0); assert.equal(lead()['Org Stage'], 'In outreach') })
  await ok('a mail Hello could not deliver counts as a bounce', async () => { await start(); f.tickets.get(chat()).messages[0].status = 0; await checkReplies(); assert.equal(db.Alerts[0].Type, 'Bounce'); assert.equal(lead()['Next mail'], 'None'); assert.equal(db.Contacts[0]['Email status'], 'bounced') })
  await ok('a separate new mail from the lead stops the follow-up', async () => { await start(); add(900, { from: 'bea@acme.sg', subject: 'Quick question', body: 'Can we talk?' }, 'bea@acme.sg'); assert.equal((await go()).count, 0); assert.equal(lead()['Org Stage'], 'In conversation') })
  await ok('a separate mail in an already closed ticket is found', async () => { await start(); add(901, { from: 'alex@acme.sg', subject: 'Call?', body: 'Hi' }, 'alex@acme.sg'); f.tickets.get(901).state = 'close'; await checkReplies(); assert.equal(lead()['Org Stage'], 'In conversation') })
  await ok('a colleague\'s mail pauses the lead and asks', async () => { await start(); add(902, { from: 'dan@acme.sg', subject: 'MSG91', body: 'Hi' }, 'dan@acme.sg'); assert.equal((await go()).count, 0); assert.equal(db.Alerts[0].Type, 'Possible reply'); assert.equal(lead()['Org Stage'], 'In outreach') })
  await ok('a mail from before our Mail 1 is not a reply', async () => { await start(); add(903, { from: 'alex@acme.sg', subject: 'Old topic', body: 'Hi', timetoken: Date.now() - 86400_000 }, 'alex@acme.sg'); add(903, { from: OURS, subject: 'Old topic', body: 'Answer' }); assert.equal((await go()).count, 1); assert.equal(db.Alerts.length, 0) })
  await ok('other people\'s tickets in the shared inbox are not opened', async () => {
    await start(); for (let i = 0; i < 120; i++) add(2000 + i, { from: `u${i}@uae.ae`, subject: 'UAE ' + i, body: 'Hi' }, `u${i}@uae.ae`)
    add(3000, { from: 'alex@acme.sg', subject: 'New', body: 'Hi' }, 'alex@acme.sg'); f.tickets.get(3000).messages[0].timetoken = Date.now() - 1000
    await checkReplies(); assert.equal(lead()['Org Stage'], 'In conversation'); assert.ok(!f.log.some((l) => /mail-details\/2\d{3}$/.test(l.path)))
  })
  await ok('Hello cannot be read: the follow-up waits', async () => { await start(); f.readDown = true; assert.equal((await go()).count, 0); assert.equal(sends().length, 0); assert.equal(db.Mails[1].Status, 'Approved') })
  await ok('short Hello and Sheets errors while reading: tried again, one mail goes out', async () => {
    await start(); f.hiccups = 2; f.quota = 2; assert.equal((await go()).count, 1); assert.equal(sends().length, 1); assert.equal(db.Mails[1].Status, 'Sent')
    await start(); f.quota = 99; await assert.rejects(sendDue({ gapMs: 0, force: true }), /Quota/); assert.equal(sends().length, 0)
  })
  await ok('a send with a temporary error is never repeated', async () => {
    const { hello } = await import('../server/hello-mcp.js')
    await reset(); f.hiccups = 1; f.hiccupAll = true; await assert.rejects(hello('POST', '/v2/send/', { body: {} }), /504/); assert.equal(sends().length, 1)
  })
  await ok('a Hello lead stays on Hello after switching to Gmail', async () => { await start({}); update((s) => { s.settings.mailChannel = 'gmail' }); assert.equal((await go()).count, 1); assert.equal(sends()[0].body.chat_id, chat()) })
  console.log(`\n${n} Hello checks passed`)
} finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }) }
