// The daily research chain on this computer: start times, rounds against a pretend app, late leads and Google's reading limit.
// No network outside this computer, no real sheet, no sends. Run: node scripts/researchtest.js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { decide } from './research-start.js'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'researchtest-'))
Object.assign(process.env, { DATA_DIR: dir, SPREADSHEET_ID: 'pretend', RETRY_SCALE: '0', VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x' })
let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }

await ok('start times: waits until 05:45, runs when late, never on the wrong day', () => {
  const ist = (s) => decide(Date.parse(s + ':00+05:30'))
  assert.ok(ist('2026-12-27T22:00').stop) // Sunday evening, on time: a later start takes over
  assert.ok(ist('2026-12-28T02:00').stop)
  assert.equal(ist('2026-12-28T04:00').wait, 105)
  assert.equal(ist('2026-12-28T05:45').wait, 0)
  assert.equal(ist('2026-12-28T12:46').wait, 0) // Monday, late
  assert.ok(ist('2026-12-28T19:00').stop)
  assert.equal(ist('2026-12-30T06:00').wait, 0) // Wednesday
  assert.ok(ist('2026-12-31T05:00').stop) // Thursday
})

// GitHub compares loosely: an empty value counts as equal to '0'. On 29 Dec 2026 that made every round of a run skip itself.
await ok('workflow: round 1 starts while nothing is set yet, and every step stops on SKIP or NEED=0', () => {
  const steps = [...fs.readFileSync('.github/workflows/research.yml', 'utf8').matchAll(/- name: "(Round \d: [^"]+)"\r?\n\s+if: ([^#\r\n]+)/g)].map((m) => ({ name: m[1], rule: m[2].trim() }))
  assert.equal(steps.length, 9)
  const runs = (rule, env) => rule.split(' && ').every((part) => {
    const [, key, value] = part.match(/^env\.(\w+) != '(\d)'$/)
    return Number(env[key] ?? 0) !== Number(value)
  })
  assert.ok(runs(steps[0].rule, {}), 'round 1 must start')
  for (const s of steps) { assert.ok(runs(s.rule, { NEED: '20' }), s.name); assert.ok(!runs(s.rule, { SKIP: '1' }), s.name) }
  for (const s of steps.slice(1)) assert.ok(!runs(s.rule, { NEED: '0' }), s.name)
})

// ---------- rounds: the real scripts, in a copy of the folder, against a pretend app ----------
async function daily({ rounds, want = 20, foundToday = 0, on = true, env = {} }) {
  const cwd = fs.mkdtempSync(path.join(dir, 'gh-'))
  fs.mkdirSync(path.join(cwd, 'research')); fs.copyFileSync('research/PROMPT.md', path.join(cwd, 'research/PROMPT.md'))
  const names = []
  const srv = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c
    assert.equal(req.headers.authorization, 'Bearer t')
    if (req.url.endsWith('/known')) return res.end(JSON.stringify({ count: names.length, on, want, foundToday, orgs: names }))
    const accepted = [], rejected = []
    for (const l of JSON.parse(b).leads) names.includes(l.organisation) ? rejected.push({ organisation: l.organisation, why: ['already in the sheet'] }) : (names.push(l.organisation), accepted.push({ id: 'S1', organisation: l.organisation, tier: l.fitTier }))
    res.end(JSON.stringify({ accepted, rejected }))
  })
  await new Promise((r) => srv.listen(0, r))
  const envFile = path.join(cwd, 'env'); fs.writeFileSync(envFile, '')
  const run = (script, ...a) => new Promise((r) => {
    const p = spawn(process.execPath, [path.resolve('scripts', script), ...a], { cwd, env: { ...process.env, APP_URL: `http://127.0.0.1:${srv.address().port}`, RESEARCH_TOKEN: 't', GITHUB_ENV: envFile, DAILY: 'true', ...env } })
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => r({ code, out }))
  })
  const needs = []
  let last
  for (let i = 1; i <= 3; i++) {
    last = await run('research-prompt.js', String(i)); assert.equal(last.code, 0, last.out)
    const need = Number([...fs.readFileSync(envFile, 'utf8').matchAll(/NEED=(\d+)/g)].pop()[1])
    needs.push(need)
    if (!need) break
    const prompt = fs.readFileSync(path.join(cwd, 'research/out/prompt.md'), 'utf8')
    assert.ok(prompt.includes(`Find **${need} new organisations**`) && !prompt.includes('{{'))
    assert.equal(prompt.includes(`This is round ${i}`), i > 1)
    if (rounds[i - 1]) fs.writeFileSync(path.join(cwd, 'research/out/batch.json'), JSON.stringify({ leads: rounds[i - 1].map((o) => ({ organisation: o, fitTier: o.startsWith('drop') ? 'Drop' : 'High', type: 'VC' })), notes: `notes ${i}` }))
    const post = await run('research-post.js'); assert.equal(post.code, 0, post.out)
  }
  await new Promise((r) => srv.close(r))
  return { needs, saved: names.filter((x) => !x.startsWith('drop')).length, out: last.out }
}
const list = (p, k) => Array.from({ length: k }, (_, i) => p + i)
await ok('today\'s case: 6 found, so it goes again until 20', async () => {
  const r = await daily({ rounds: [[...list('a', 6), 'drop1', 'drop2'], list('b', 9), list('c', 5)] })
  assert.deepEqual([r.needs, r.saved], [[20, 14, 5], 20])
})
await ok('20 at once: one round', async () => assert.deepEqual((await daily({ rounds: [list('a', 20)] })).needs, [20, 0]))
await ok('only repeats, or no file: it stops, and the saved leads stay', async () => {
  assert.deepEqual((await daily({ rounds: [list('a', 6), list('a', 6)] })).needs, [20, 14, 0])
  const r = await daily({ rounds: [list('a', 6), null] }); assert.deepEqual([r.needs, r.saved], [[20, 14, 0], 6])
})
await ok('it does not run twice a day, nor when research is off', async () => {
  assert.deepEqual((await daily({ rounds: [], foundToday: 6 })).needs, [0])
  assert.deepEqual((await daily({ rounds: [], on: false })).needs, [0])
  assert.deepEqual((await daily({ rounds: [list('a', 3)], foundToday: 6, env: { DAILY: 'false', COUNT: '3' } })).needs, [3, 0]) // by hand it does
})

// ---------- the app ----------
const { viasocket } = await import('../server/viasocket.js')
const { update, getState } = await import('../server/store.js')
const { TAB_IDS } = await import('../server/sheet.js')
const { ingestBatch, startResearch } = await import('../server/research.js')
const { rollUnapproved } = await import('../server/send.js')
const { makeDrafts } = await import('../server/drafts.js')
const { afterResearch } = await import('../server/jobs.js')
const { pacer, nextWorkingDay } = await import('../server/util.js')
const realFetch = globalThis.fetch
const RealDate = Date
const clock = (s) => { const t = RealDate.parse(s + ':00+05:30'); globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [t])) } static now() { return t } } }
const realTime = () => { globalThis.Date = RealDate }
const sheet = {}
let limitHits = 0
viasocket.runAction = async (_s, action, input) => {
  if (action === 'List_Rows_in_Sheet') return structuredClone(sheet[input.sheet_id] || [])
  if (action === 'Add_Multiple_Rows') { const t = (sheet[input.sheet_id] ??= []); for (const r of JSON.parse(input.rows_json)) t.push({ ...r, _rowNumber: t.length + 2 }); return {} }
  if (action === 'Update_Spreadsheet_Row') {
    if (limitHits-- > 0) throw Object.assign(new Error("Quota exceeded for quota metric 'Read requests'"), { status: 400 })
    const r = sheet[input.grid_Id].find((x) => x._rowNumber === input.record)
    for (const [k, v] of Object.entries(input.column_name)) r[Object.keys(r).find((c) => c.replace(/[ ']/g, '_') === k) || k.replace(/_/g, ' ')] = v
    return {}
  }
  if (action === 'Search_People_by_Filters') return { data: [{ id: 'p1', title: 'Head of Partnerships', first_name: 'Sam' }] }
  if (action === 'Find_People_by_Identifiers') return { person: { first_name: 'Sam', last_name: 'Lee', title: 'Head of Partnerships', email: 'sam@one.sg', email_status: 'verified', organization: { primary_domain: 'one.sg' } } }
  throw new Error('Not allowed: ' + action)
}
update((s) => { for (const a of ['google-sheets', 'apollo']) s.connections[a] = { authId: '1', scriptId: 'pretend' }; Object.assign(s.settings, { autoRun: true, researchOn: true }) })

await ok('leads that arrive at 12:50 get contacts and a draft at once, due today', async () => {
  clock('2026-12-28T12:50')
  await ingestBatch({ leads: [{ organisation: 'One', type: 'VC', fitTier: 'High', fitReason: 'x', website: 'https://one.sg', sources: ['https://a.example/x'], targetAudience: 'founders', programmeDetail: 'its cohort', detailSourceUrl: 'https://a.example/y' }] })
  assert.equal((await makeDrafts({ mode: 'mail1' })).count, 0) // no contacts yet: quietly waits
  assert.equal((sheet[TAB_IDS.Alerts] || []).length, 0)
  await afterResearch()
  assert.deepEqual(sheet[TAB_IDS.Mails].map((m) => [m['Mail ID'], m['Due date'], m.To]), [['S001-M1', '2026-12-28', 'sam@one.sg']])
})
await ok('after the sending window the first mail is due the next working day', async () => {
  clock('2026-12-28T14:30'); sheet[TAB_IDS.Mails] = []
  await afterResearch()
  assert.equal(sheet[TAB_IDS.Mails][0]['Due date'], '2026-12-29')
})
await ok('Google\'s limit in the middle of moving drafts: it waits, tries again and finishes', async () => {
  sheet[TAB_IDS.Mails] = list('S', 33).map((id, i) => ({ 'Mail ID': id, 'Org ID': 'S001', Status: 'Draft', 'Due date': '2026-12-28', _rowNumber: i + 2 }))
  limitHits = 2
  assert.equal((await rollUnapproved()).count, 33)
  assert.ok(sheet[TAB_IDS.Mails].every((m) => m['Due date'] === nextWorkingDay('2026-12-28')))
})
await ok('the app starts GitHub once a day, only in the morning of a research day and only with a key', async () => {
  sheet[TAB_IDS['Partner Master']] = []
  let calls = 0
  globalThis.fetch = async (url, o) => { calls++; assert.match(url, /mufasa-png\/msg91-sg-outreach-agent\/actions\/workflows\/research\.yml\/dispatches$/); assert.deepEqual(JSON.parse(o.body), { ref: 'main', inputs: { daily: 'true' } }); return { ok: calls !== 2, status: calls === 2 ? 403 : 204 } }
  clock('2026-12-29T06:00'); assert.equal(await startResearch(), false)
  process.env.GITHUB_RUN_TOKEN = 'pretend-key'
  clock('2026-12-31T06:00'); assert.equal(await startResearch(), false) // Thursday
  clock('2026-12-29T06:00'); assert.equal(await startResearch(), true); assert.equal(await startResearch(), false); assert.equal(calls, 1)
  clock('2026-12-30T06:00'); assert.equal(await startResearch(), false) // GitHub refuses: an alert, no key in it
  assert.ok(sheet[TAB_IDS.Alerts].some((a) => a['Alert ID'] === 'RS-2026-12-30')); assert.ok(!JSON.stringify([sheet, getState().audit]).includes('pretend-key'))
  globalThis.fetch = realFetch
})
realTime()
await ok('speed limit: 33 changes and their reads stay under 60 a minute and end within 4 minutes', async () => {
  let t = 0; const log = []
  const take = pacer({ budget: 45, now: () => t, wait: async (ms) => { t += ms } })
  for (let i = 0; i < 33; i++) { await take(4); log.push([t, 4]); t += 700 }
  for (const [at] of log) assert.ok(log.filter(([x]) => x >= at && x < at + 60_000).reduce((s, [, c]) => s + c, 0) <= 45)
  assert.ok(t < 4 * 60_000, `took ${Math.round(t / 1000)} s`)
  const at = t; await take(4, true); assert.equal(t, at) // a page never waits
})
console.log(`\n${n} research checks passed`)
fs.rmSync(dir, { recursive: true, force: true })
process.exit(0)
