// The other team's list: matching, research, contacts, sending, and the changed columns for meetings and alerts.
// No network, no real sheet, no sends. Run: node scripts/otherteamtest.js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'otherteamtest-'))
Object.assign(process.env, { DATA_DIR: dir, SPREADSHEET_ID: 'pretend', OTHER_OUTREACH_SHEET_ID: 'other', RETRY_SCALE: '0', VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x' })
const { viasocket } = await import('../server/viasocket.js')
const { update } = await import('../server/store.js')
const { TAB_IDS, invalidate } = await import('../server/sheet.js')
const { TABS } = await import('../server/sheet-schema.js')
const { matcher, holdTaken, otherOutreach, TAKEN } = await import('../server/other-outreach.js')
const { ingestBatch, knownOrgs } = await import('../server/research.js')
const { sendDue } = await import('../server/send.js')
const { checkMeetings } = await import('../server/meetings.js')
const { raiseAlert } = await import('../server/alerts.js')
update((s) => { for (const a of ['google-sheets', 'gmail', 'calendly']) s.connections[a] = { authId: '1', scriptId: 'pretend' }; s.picks.gmail.email = 'us@example.com' })
globalThis.fetch = async () => { throw new Error('No network in this test') }

const sheet = {}
const others = [
  { Organisation: 'Taken Hub (TH)', 'Org Website': 'http://www.taken.example', Email: 'ann@taken.example' },
  { Organisation: 'The FinLab (UOB)', 'Org Website': 'http://www.bank.example', Email: 'li@bank.example' },
  { Organisation: 'Tribe', 'Org Website': 'tribe.example', Email: 'h@tribe.example' }
]
let down = false
let bookings = []
const tried = []
const wrote = []
viasocket.runAction = async (script, action, input) => {
  if (action === 'List_Rows_in_Sheet') {
    if (input.spreadSheet_id === 'other') { if (down) throw new Error('no access'); return structuredClone(others) }
    return structuredClone(sheet[input.sheet_id] || [])
  }
  if (action === 'Add_Multiple_Rows' || action === 'Update_Spreadsheet_Row') assert.equal(input.spreadSheet_Id || input.spreadsheet_Id, 'pretend', 'only our own sheet may be written')
  if (action === 'Add_Multiple_Rows') { const t = (sheet[input.sheet_id] ??= []); for (const r of JSON.parse(input.rows_json)) { wrote.push([input.sheet_id, Object.keys(r)]); t.push({ ...r, _rowNumber: t.length + 2 }) } return {} }
  if (action === 'Update_Spreadsheet_Row') {
    const tab = TABS.find((t) => TAB_IDS[t.name] === input.grid_Id)
    const r = sheet[input.grid_Id].find((x) => x._rowNumber === input.record)
    for (const [k, v] of Object.entries(input.column_name)) { const col = tab.columns.find((c) => c.replace(/[ ']/g, '_') === k); assert.ok(col, `${tab.name} has no column ${k}`); r[col] = v }
    return {}
  }
  if (action === 'List_Scheduled_Events') return bookings
  if (action === 'Get_Event_Details') return { resource: { location: { join_url: 'https://meet.example/1' } } }
  tried.push(action); throw new Error('Not allowed in this test: ' + action)
}
let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }
const lead = (name, site) => ({ organisation: name, type: 'Accelerator', fitTier: 'High', fitReason: 'ok', website: site, sources: ['https://a.example/x'], targetAudience: 'founders', programmeDetail: 'its cohort', detailSourceUrl: 'https://a.example/y' })
const reset = (step = 'Mail 1') => {
  sheet[TAB_IDS['Partner Master']] = [['S001', 'Taken Hub', 'https://taken.example/'], ['S002', 'Free Org', 'https://free.example']].map(([id, o, w], i) => ({ 'Org ID': id, Organisation: o, Website: w, _rowNumber: i + 2 }))
  sheet[TAB_IDS.Outreach] = ['S001', 'S002'].map((id, i) => ({ 'Org ID': id, Organisation: i ? 'Free Org' : 'Taken Hub', Country: 'Singapore', Owner: 'Shristi', 'Org Stage': step === 'Mail 1' ? 'New' : 'In outreach', 'Next mail': step, _rowNumber: i + 2 }))
  sheet[TAB_IDS.Mails] = ['S001', 'S002'].map((id, i) => ({ 'Mail ID': `${id}-M${step.slice(-1)}`, 'Org ID': id, Step: step, Sender: 'Shristi', To: `x@${id}.example`, Cc: '', Subject: 's', Body: 'b', Status: 'Approved', 'Due date': '2026-01-01', _rowNumber: i + 2 }))
  sheet[TAB_IDS.Contacts] = []; sheet[TAB_IDS.Alerts] = []; sheet[TAB_IDS.Meetings] = []; tried.length = 0; invalidate()
}

await ok('matching: web address, name with or without brackets, whole words, a contact; short names only when equal', () => {
  const m = matcher(others)
  const hit = (name, website, emails) => m.find({ name, website, emails })?.name
  assert.equal(hit('Something Else', 'https://taken.example/sg'), 'Taken Hub (TH)')
  assert.equal(hit('UOB The FinLab (UOB)', 'https://thefinlab.example'), 'The FinLab (UOB)')
  assert.equal(hit('Other Name', '', ['li@bank.example']), 'The FinLab (UOB)')
  assert.equal(hit('Tribe', ''), 'Tribe')
  assert.equal(hit('Diatribe Ventures', 'https://d.example'), undefined)
  assert.equal(hit('Tribe Ventures', 'https://d.example'), undefined)
  assert.equal(hit('No Site', 'not confirmed'), undefined)
})
await ok('research is told about them, and a batch cannot add them', async () => {
  reset()
  const k = await knownOrgs(); assert.equal(k.count, 2); assert.equal(k.orgs.filter((o) => o.tier === 'Taken').length, 3)
  assert.ok(!JSON.stringify(k).includes('ann@')) // names and sites only, never people
  const r = await ingestBatch({ leads: [lead('Tribe', 'https://tribe.example'), lead('New One', 'https://new.example')] })
  assert.deepEqual(r.accepted.map((a) => a.organisation), ['New One']); assert.match(r.rejected[0].why.join(), /other team/)
})
await ok('a lead of theirs is held, its mail skipped, and a person can undo it', async () => {
  reset(); assert.equal(await holdTaken(), 1)
  const [a, b] = sheet[TAB_IDS.Outreach]
  assert.equal(a['Do not contact'], 'TRUE'); assert.ok(a['Stage Note'].startsWith(TAKEN)); assert.equal(b['Do not contact'], undefined)
  assert.deepEqual(sheet[TAB_IDS.Mails].map((m) => m.Status), ['Skipped', 'Approved'])
  a['Do not contact'] = 'FALSE'; invalidate(); assert.equal(await holdTaken(), 0)
})
await ok('sending checks once more: theirs is skipped, ours goes on', async () => {
  reset(); await sendDue({ force: true, gapMs: 0 })
  assert.equal(sheet[TAB_IDS.Mails][0].Status, 'Skipped'); assert.equal(sheet[TAB_IDS.Mails][1].Status, 'Failed') // it tried to send; the test allows no mail
  assert.ok(tried.length)
})
await ok('their list cannot be read: first mails wait, follow-ups are not touched', async () => {
  const now = Date.now; Date.now = () => now() + 3600_000 // the saved copy is old
  down = true
  reset(); const r = await sendDue({ force: true, gapMs: 0 })
  assert.match(r.summary, /First mails wait/); assert.equal(tried.length, 0); assert.deepEqual(sheet[TAB_IDS.Mails].map((m) => m.Status), ['Approved', 'Approved'])
  await assert.rejects(otherOutreach(), /no access/)
  reset('Mail 2'); assert.doesNotMatch((await sendDue({ force: true, gapMs: 0 })).summary, /First mails wait/)
  down = false; Date.now = now
})
await ok('booked today for a later day: the lead shows the day of the meeting; a move or cancel changes it', async () => {
  reset(); sheet[TAB_IDS.Contacts] = [{ 'Org ID': 'S002', Name: 'Bo', Email: 'bo@free.example', Role: 'To', _rowNumber: 2 }]
  const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)
  const b = (id, d, more) => ({ id, uri: `https://c/${id}`, event_name: 'MSG91 for Startups Discovery Call', name: 'Bo', email: 'bo@free.example', status: 'active', created_at: new Date().toISOString(), start_time: `${day(d)}T06:00:00Z`, end_time: `${day(d)}T06:30:00Z`, ...more })
  bookings = [b('m1', 7)]; await checkMeetings()
  const o = sheet[TAB_IDS.Outreach][1]
  assert.equal(o['Meeting date'], day(7)); assert.ok(sheet[TAB_IDS.Meetings][0]['Meeting time (IST)'].startsWith(day(7)))
  bookings = [b('m2', 9, { old_invitee: 'https://c/m1' })]; await checkMeetings(); assert.equal(o['Meeting date'], day(9))
  bookings = [b('m2', 9, { status: 'canceled' })]; await checkMeetings(); assert.equal(o['Meeting date'].trim(), '')
})
await ok('alerts keep the address of the mail, and every row written fits the columns', async () => {
  await raiseAlert({ id: 'g1', orgId: 'S002', type: 'Reply', summary: 'Hi', link: 'https://mail.google.com/mail/u/0/#all/1' })
  assert.match(sheet[TAB_IDS.Alerts].at(-1).Summary, /^Hi\nhttps:\/\/mail\.google\.com/)
  for (const [id, keys] of wrote) { const t = TABS.find((x) => TAB_IDS[x.name] === id); for (const k of keys) assert.ok(t.columns.includes(k), `${t.name} has no column ${k}`) }
})
console.log(`\n${n} other-team checks passed`)
fs.rmSync(dir, { recursive: true, force: true })
process.exit(0)
