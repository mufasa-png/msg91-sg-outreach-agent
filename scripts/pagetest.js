// Page checks for the web app, on a throwaway copy of the settings: first without a login (how it runs), then with LOGIN=on.
// Reads the real sheet, never writes to it and never sends mail. Run: node --env-file=.env scripts/pagetest.js [keep]
// "keep" skips the checks and only leaves a preview running on http://localhost:3311; it cannot change the sheet or send mail.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hashPassword } from '../server/auth.js'

const PASS = 'page-test-only'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagetest-'))
if (fs.existsSync('data/state.json')) {
  const s = JSON.parse(fs.readFileSync('data/state.json', 'utf8'))
  Object.assign(s.settings, { testMode: true, autoRun: false, researchOn: true })
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s))
}
Object.assign(process.env, { DATA_DIR: dir, PORT: process.argv[2] === 'keep' ? '3311' : '3312', PREVIEW_ONLY: process.argv[2] === 'keep' ? '1' : '', APP_PASSWORD_HASH: hashPassword(PASS), SESSION_SECRET: 'page-test-session-secret', RESEARCH_TOKEN: 'page-test-token' })
await import('../server/index.js')
if (process.argv[2] === 'keep') { console.log('Preview only: no changes to the sheet, no mails.'); await new Promise(() => {}) }
const { shareLeads, COUNTRIES } = await import('../server/countries.js')
const { getState } = await import('../server/store.js')
const B = 'http://localhost:3312'
await new Promise((r) => setTimeout(r, 500))

let bad = 0
const ok = (name, pass, extra = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : extra) }
const jar = {}
const call = async (p, body, headers = {}) => {
  const r = await fetch(B + p, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, ...(body ? { body: new URLSearchParams(body) } : {}) })
  for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/); jar[k] = v }
  return { status: r.status, to: r.headers.get('location'), text: await r.text() }
}

ok('equal shares', JSON.stringify([1, 2, 3].map((n) => Object.values(shareLeads(20, [...COUNTRIES, { key: 'x' }].slice(0, n))))) === '[[20],[10,10],[7,7,6]]')
ok('opens without a login', (await call('/')).status === 200 && !(await call('/')).text.includes('Log out'))
ok('old login links go home', (await call('/login')).to === '/' && (await call('/login', { password: 'x' })).to === '/' && (await call('/logout')).to === '/')
ok('kept out of search engines', (await fetch(B + '/')).headers.get('x-robots-tag') === 'noindex, nofollow' && (await call('/robots.txt')).text.includes('Disallow: /'))
ok('research still needs its token', (await call('/api/research/known')).status === 401 && (await call('/api/research/batch', { leads: '' })).status === 401)
ok('schedules still need their token', (await call('/tasks/send')).status === 401)
const locked = await Promise.all([call('/api/viasocket/token?apps=gmail'), call('/api/viasocket/connected', { app: 'gmail', authId: '1' }), call('/api/options?field=msg91:inbox'), call('/api/picks', { field: 'x', value: '1' })])
ok('no viaSocket key without a login', locked.every((r) => r.status === 403 && !/token"/.test(r.text)))
process.env.LOGIN = 'on'
ok('LOGIN=on brings the password back', (await call('/')).to === '/login' && (await call('/sg/leads')).to === '/login')
ok('login page has the new name', (await call('/login')).text.includes('<h1>MSG91 Partner Bot</h1>'))
ok('wrong password', (await call('/login', { password: 'nope', who: 'Aditi' })).to === '/login?e=1')
delete jar.pb_who
ok('login without a name still works', (await call('/login', { password: PASS })).to === '/')
const page = (await call('/settings/connections')).text
ok('with a login, apps can be connected', page.includes('connect.js') && page.includes('data-connect'))
delete process.env.LOGIN
delete jar.sg_session
ok('without a name, buttons ask for it', (await call('/settings')).text.includes('Your name…'))
ok('without a name, changes are refused', (await call('/settings/pause', { to: 'pause' })).status === 400)
ok('name is saved once', (await call('/me', { who: 'Aditi' }, { referer: B + '/settings/limits' })).to === '/settings/limits' && jar.pb_who === 'Aditi')
ok('return address stays on this site', (await call('/me', { who: 'Aditi' }, { referer: 'http://x.test//evil.test' })).to === '/evil.test')

const pages = ['/', '/sg', '/sg/leads', '/sg/approvals', '/sg/meetings', '/sg/alerts', '/uk', '/uk/leads', '/uk/approvals', '/uk/meetings', '/uk/alerts', '/settings', '/settings/countries', '/settings/limits', '/settings/connections', '/runlog']
const got = Object.fromEntries(await Promise.all(pages.map(async (p) => [p, await call(p)])))
for (const p of pages) ok(`page ${p}`, got[p].status === 200 && !/undefined|\[object|NaN|Your name…|Could not read the sheet|Singapore Outreach/.test(got[p].text), `${got[p].status} ${got[p].text.match(/.{0,60}(undefined|\[object|NaN|Your name…|Could not read the sheet|Singapore Outreach).{0,60}/)?.[0]}`)
const [side, main] = [got['/'].text.split('<div class="page">')[0], got['/'].text.split('<div class="page">')[1]]
ok('home shows both bots', main.includes('href="/sg"') && main.includes('href="/uk"') && main.split('class="creature').length === 3)
ok('home shows no numbers', !/Organisations|Waiting for approval|leads a day|Open alerts/.test(got['/'].text))
ok('no countries in the side menu', !/href="\/(sg|uk)"/.test(side) && !/href="\/uk/.test(got['/sg'].text.split('<div class="page">')[0]))
const ukPages = ['/uk', '/uk/leads', '/uk/approvals', '/uk/meetings', '/uk/alerts']
ok('UK shows no Singapore data', !/S0\d\d|mailcard|name="orgId"|class="card"><div class="card-head"><div><span class="pill/.test(ukPages.map((p) => got[p].text).join('')))
ok('UK has the same menu as Singapore', ukPages.every((p) => ['', '/leads', '/approvals', '/meetings', '/alerts'].every((x) => got[p].text.includes(`href="/uk${x}"`))))
ok('UK says it is off', got['/uk'].text.includes('UK Bot is off') && got['/settings/countries'].text.includes('Needs its research guide first'))
ok('UK cannot be turned on without its research guide', (await call('/settings/country', { key: 'uk', to: 'on' })).status === 400)
ok('UK changes are refused', (await call('/uk/approvals/act', { mailId: 'S001-M1', action: 'approve' })).status === 400)
ok('Singapore forms post to Singapore', !/action="\/(approvals|alerts|leads)/.test(got['/sg/approvals'].text + got['/sg/alerts'].text + got['/sg/leads'].text))
ok('old links open Singapore', (await call('/alerts?x=1')).to === '/sg/alerts?x=1' && (await call('/connections')).to === '/settings/connections')
ok('unknown page in a country', (await call('/sg/settings')).to === '/sg')

const set = () => getState().settings
await call('/settings/country', { key: 'sg', to: 'off' }); ok('a country can be turned off', !set().countriesOn.length && (await call('/')).text.split('class="pill off"').length === 3)
await call('/settings/country', { key: 'sg', to: 'on' }); ok('and on again', set().countriesOn.join() === 'sg')
ok('research refuses an unknown country', (await fetch(B + '/api/research/known?country=fr', { headers: { authorization: 'Bearer page-test-token' } })).status === 400)
await call('/settings/pause', { to: 'pause' }); ok('pause sending', set().pauseAllSending === true && getState().audit[0].who === 'Aditi')
await call('/settings/pause', { to: 'resume' }); ok('resume sending', set().pauseAllSending === false)
await call('/settings/auto', { to: 'on' }); ok('automatic runs on', set().autoRun === true)
await call('/settings/auto', { to: 'off' }); ok('automatic runs off', set().autoRun === false)
ok('test mode needs the exact words', (await call('/settings/test-mode', { to: 'off', confirm: 'yes' })).status === 400 && set().testMode === true)
const lim = { followUpGapDays: 3, dailySendCap: 50, gmailDailySendCap: 10, apolloCreditsPerDay: 60, apolloCreditsPerWeek: 200, mailFormat: 'html', mail1ApprovalUntil: '2027-01-10' }
ok('limits save', (await call('/settings/limits', lim)).to === '/settings/limits' && set().followUpGapDays === 3 && set().apolloCreditsPerWeek === 200)
ok('limits refuse bad values', (await call('/settings/limits', { ...lim, dailySendCap: 5000 })).status === 400 && (await call('/settings/limits', { ...lim, apolloCreditsPerDay: '' })).status === 400 && set().dailySendCap === 50)
const known = async () => (await fetch(B + '/api/research/known', { headers: { authorization: 'Bearer page-test-token' } })).json()
const on = await known(); await call('/settings/research', { to: 'off' }); const off = await known()
ok('research switch reaches GitHub', on.on === true && off.on === false && on.count > 0)

console.log(bad ? `${bad} FAILED` : 'All page checks passed')
fs.rmSync(dir, { recursive: true, force: true })
process.exit(bad ? 1 : 0)
