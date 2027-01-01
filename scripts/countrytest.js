// Two countries on one pretend sheet: reads, writes, jobs and the page cache. No network, no real sheet, no sends.
// Run: node scripts/countrytest.js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'countrytest-'))
Object.assign(process.env, { DATA_DIR: dir, SPREADSHEET_ID: 'pretend', RETRY_SCALE: '0', VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x' })
const { viasocket } = await import('../server/viasocket.js')
const { update } = await import('../server/store.js')
const { COUNTRIES, countryOf, windowNow, windowIST, shareLeads } = await import('../server/countries.js')
const { TAB_IDS, rows, fresh, addRows, updateRow, invalidate } = await import('../server/sheet.js')
const { TABS } = await import('../server/sheet-schema.js')
const { requestContext } = await import('../server/context.js')
const { ingestBatch, knownOrgs } = await import('../server/research.js')
const { rollUnapproved, sendDue } = await import('../server/send.js')
const { makeDrafts } = await import('../server/drafts.js')
const { scoreTitle } = await import('../server/contacts.js')

const [sg, uk] = COUNTRIES
uk.ready = true
const setOn = (...on) => update((s) => { s.settings.countriesOn = on })
update((s) => { for (const app of ['google-sheets', 'gmail']) s.connections[app] = { authId: '1', scriptId: 'pretend' }; s.picks.gmail.email = 'us@example.com' })
globalThis.fetch = async () => { throw new Error('No network in this test') }

const sheet = {} // tab id -> rows
let reads = 0
let tried = 0
let slow = 0
viasocket.runAction = async (script, action, input) => {
  assert.equal(script, 'pretend')
  if (action === 'List_Rows_in_Sheet') { reads++; const r = structuredClone(sheet[input.sheet_id] || []); if (slow) await new Promise((x) => setTimeout(x, slow)); return r }
  if (action === 'Add_Multiple_Rows') { const t = (sheet[input.sheet_id] ??= []); for (const r of JSON.parse(input.rows_json)) t.push({ ...r, _rowNumber: t.length + 2 }); return { appendedRows: 1 } }
  if (action === 'Update_Spreadsheet_Row') {
    const r = sheet[input.grid_Id].find((x) => x._rowNumber === input.record)
    for (const [k, v] of Object.entries(input.column_name)) r[Object.keys(r).find((c) => c.replace(/[ ']/g, '_') === k) || k.replace(/_/g, ' ')] = v
    return {}
  }
  tried++
  throw new Error('Not allowed in this test: ' + action) // no mail goes out
}
const on = (key, fn) => new Promise((res, rej) => requestContext({ url: `/${key}/leads`, get path() { return this.url }, method: 'GET', cookies: {} }, { redirect() {} }, () => fn().then(res, rej)))
const lead = (name, site) => ({ organisation: name, type: 'Accelerator', fitTier: 'High', fitReason: 'ok', website: site, sources: ['https://a.example/x'], targetAudience: 'early-stage founders', programmeDetail: 'its 2026 cohort', detailSourceUrl: 'https://a.example/y' })

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }

setOn('sg', 'uk')
await ok('both countries share one tab, each with its own name, IDs and equal owners', async () => {
  await ingestBatch({ leads: [lead('Sing One', 'https://one.sg'), lead('Sing Two', 'https://two.sg')] }, sg)
  await ingestBatch({ leads: ['a', 'b', 'c'].map((x) => lead('Brit ' + x, `https://${x}.co.uk`)) }, uk)
  const all = sheet[TAB_IDS['Partner Master']]
  assert.deepEqual(all.map((r) => r['Org ID']), ['S001', 'S002', 'UK001', 'UK002', 'UK003'])
  assert.deepEqual(sheet[TAB_IDS.Outreach].map((r) => r.Country), ['Singapore', 'Singapore', ...Array(3).fill('United Kingdom')])
  assert.deepEqual(all.slice(2).map((r) => [r['Org ID'], r.Country, r.Owner]), [['UK001', 'United Kingdom', 'Shristi'], ['UK002', 'United Kingdom', 'Divyansh'], ['UK003', 'United Kingdom', 'Aditi']])
  assert.equal(all[0].Source, 'https://a.example/y ; https://a.example/x')
  for (const tab of ['Partner Master', 'Outreach']) for (const k of Object.keys(sheet[TAB_IDS[tab]][0])) assert.ok(k === '_rowNumber' || TABS.find((t) => t.name === tab).columns.includes(k), `${tab} has no column ${k}`)
  assert.equal((await knownOrgs(uk)).count, 3)
})
await ok('a page shows one country, a job sees every country that is on', async () => {
  assert.deepEqual((await on('uk', () => fresh('Outreach'))).map((r) => r['Org ID']), ['UK001', 'UK002', 'UK003'])
  assert.deepEqual((await on('sg', () => fresh('Outreach'))).map((r) => r['Org ID']), ['S001', 'S002'])
  assert.equal((await fresh('Outreach')).length, 5)
  setOn('sg'); assert.equal((await fresh('Outreach')).length, 2); setOn('sg', 'uk')
})
await ok('a change goes to the right row', async () => {
  const r = (await fresh('Outreach')).find((x) => x['Org ID'] === 'UK001')
  await updateRow('Outreach', r._rowNumber, { 'Stage Note': 'uk only' })
  assert.equal(sheet[TAB_IDS.Outreach][2]['Stage Note'], 'uk only')
  assert.equal(sheet[TAB_IDS.Outreach][0]['Stage Note'], undefined)
})
await ok('shared tabs are split by Org ID; a problem without one shows under Singapore', async () => {
  await addRows('Contacts', ['S001', 'S002', 'UK001', 'UK002'].map((id) => ({ 'Org ID': id, Name: 'Sam Lee', Email: `sam@${id.toLowerCase()}.example`, Role: 'To', 'Email status': 'verified' })))
  await addRows('Alerts', [{ 'Alert ID': 'x', 'Org ID': '' }, { 'Alert ID': 'y', 'Org ID': 'UK002' }])
  assert.deepEqual((await on('sg', () => fresh('Alerts'))).map((a) => a['Alert ID']), ['x'])
  assert.deepEqual((await on('uk', () => fresh('Alerts'))).map((a) => a['Alert ID']), ['y'])
})
await ok('drafts are made for both, and only for countries that are on', async () => {
  setOn('sg'); assert.equal((await makeDrafts({ mode: 'mail1' })).count, 2)
  setOn('sg', 'uk'); assert.equal((await makeDrafts({ mode: 'mail1' })).count, 2)
  assert.deepEqual(sheet[TAB_IDS.Mails].map((m) => m['Mail ID']), ['S001-M1', 'S002-M1', 'UK001-M1', 'UK002-M1'])
})
await ok('late drafts move on for one country only; a country that is off is left alone', async () => {
  const due = () => sheet[TAB_IDS.Mails].map((m) => m['Due date'])
  sheet[TAB_IDS.Mails].forEach((m) => { m['Due date'] = '2026-01-01' }) // so this does not depend on the time of day
  const before = due()
  await rollUnapproved({ countries: [uk] })
  assert.equal(due()[0], before[0]); assert.notEqual(due()[2], before[2])
  sheet[TAB_IDS.Mails].forEach((m) => { m.Status = 'Approved'; m['Due date'] = '2026-01-01' })
  setOn('sg'); await sendDue({ force: true, gapMs: 0 })
  assert.ok(tried > 0)
  assert.deepEqual(sheet[TAB_IDS.Mails].map((m) => m.Status), ['Failed', 'Failed', 'Approved', 'Approved'])
  setOn('sg', 'uk')
})
await ok('sending windows, in summer and winter', () => {
  const at = (s) => Date.parse(s)
  assert.deepEqual(windowIST(sg, at('2027-01-04T06:00Z')), { from: '11:30', to: '13:30', cutoff: '11:15' })
  assert.deepEqual(windowIST(uk, at('2027-01-04T06:00Z')), { from: '15:00', to: '17:00', cutoff: '14:45' })
  assert.deepEqual(windowIST(uk, at('2027-07-05T06:00Z')), { from: '14:00', to: '16:00', cutoff: '13:45' })
  assert.equal(windowIST(uk, at('2027-01-04T22:00Z')).from, '15:00') // past midnight in India
  // 11:25, 11:30, 13:30, 13:35, 13:55, 14:00 India time
  assert.deepEqual(['05:55', '06:00', '08:00', '08:05', '08:25', '08:30'].map((t) => windowNow(sg, at(`2027-01-04T${t}Z`))), ['', 'open', 'open', 'after', 'after', ''])
  assert.deepEqual(['09:25', '09:30', '11:30', '11:35', '12:00'].map((t) => windowNow(uk, at(`2027-01-04T${t}Z`))), ['', 'open', 'open', 'after', ''])
  assert.deepEqual(shareLeads(20), { sg: 10, uk: 10 })
  assert.deepEqual([countryOf('S012').key, countryOf('UK012').key, countryOf('').key], ['sg', 'uk', 'sg'])
})
await ok('contacts in the lead\'s own country come first', () => {
  assert.ok(scoreTitle('Head of Partnerships, UK', 'London', uk) > scoreTitle('Head of Partnerships, Singapore', 'Singapore', uk))
  assert.ok(scoreTitle('Head of Partnerships, Singapore', 'Singapore', sg) > scoreTitle('Head of Partnerships, UK', 'London', sg))
})
await ok('pages share one read, use the saved copy, and show a change at once', async () => {
  invalidate(); reads = 0
  await Promise.all([1, 2, 3].map(() => on('sg', () => rows('Mails')))); assert.equal(reads, 1)
  const page = () => on('sg', () => rows('Mails', 1)) // 1 ms: already "old", so it refreshes behind the page
  await new Promise((r) => setTimeout(r, 5))
  slow = 80
  let t = performance.now(); const [first] = await page(); assert.ok(performance.now() - t < 40, 'the page waited')
  await updateRow('Mails', first._rowNumber, { Status: 'Rejected' }) // written while the refresh above is still reading the old value
  t = performance.now(); assert.equal((await page())[0].Status, 'Rejected'); assert.ok(performance.now() - t < 40, 'the page waited')
  await new Promise((r) => setTimeout(r, 200))
  assert.equal((await page())[0].Status, 'Rejected')
  t = performance.now(); await on('sg', () => fresh('Mails')); assert.ok(performance.now() - t > 5, 'a job must read again')
  slow = 0
})
await ok('a country that is not ready needs no reads at all', async () => {
  await new Promise((r) => setTimeout(r, 100)); invalidate(); uk.ready = false; reads = 0
  for (const t of ['Partner Master', 'Outreach', 'Mails', 'Alerts', 'Meetings', 'Contacts']) assert.deepEqual(await on('uk', () => rows(t)), [])
  assert.equal(reads, 0)
  await assert.rejects(ingestBatch({ leads: [] }, uk), /off/)
})
console.log(`\n${n} country checks passed`)
fs.rmSync(dir, { recursive: true, force: true })
