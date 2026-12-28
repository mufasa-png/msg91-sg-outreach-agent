import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import { vsUser } from './viasocket.js'
import { getState, update, addAudit, OWNERS } from './store.js'
import { loginOn, checkPassword, setSession, clearSession, requireLogin } from './auth.js'
import { layout, esc, icon, empty } from './views.js'
import { requireResearchToken, knownOrgs, ingestBatch, logRun } from './research.js'
import { rows, rows as sheetRows, invalidate, warm } from './sheet.js'
import { mountTasks, afterResearch } from './jobs.js'
import { mountPages, jobButtons, whoSelect } from './pages.js'
import { mountSettings } from './settings.js'
import { requestContext, country, at, WHO, who, setWho, cameFrom } from './context.js'
import { APP_NAME, COUNTRIES, countryByKey, isOn, leadsPerDay, windowIST } from './countries.js'
import { creature } from './creatures.js'
import { creditsUsed } from './contacts.js'
import { approvalOn } from './drafts.js'
import { channelOf, gmailAddress } from './gmail.js'
import { pausedLeads } from './inbox.js'
import { startSignIn, finishSignIn, helloStatus, helloAccount, helloInboxes, renew, forget, pickCompany, companyOk } from './hello-mcp.js'
import { setupHello, INBOX } from './hello.js'
import { todayIST } from './util.js'

const REQUIRED_ENV = ['VIASOCKET_ORG_ID', 'VIASOCKET_PROJECT_ID', 'VIASOCKET_EMBED_SECRET', 'SESSION_SECRET', ...(loginOn() ? ['APP_PASSWORD_HASH'] : [])]
const missing = REQUIRED_ENV.filter((k) => !process.env[k])
if (missing.length) {
  console.error('Missing env vars:', missing.join(', '))
  process.exit(1)
}

// Every app the agent uses, with the action and trigger ids the Connect consent asks for (from each app's page).
export const APPS = [
  {
    slug: 'google-sheets',
    label: 'Google Sheets',
    purpose: 'The database: every country\'s leads, contacts and mails.',
    logo: 'https://stuff.thingsofbrand.com/google.com/images/img4_googlesheet.png',
    actions: ['rowlpijbo5k1', 'rowfudy5tu2q', 'row1qvdf0nuc', 'rowpt94c8qh3', 'rowpqyy2f4mq']
  },
  {
    slug: 'gmail',
    label: 'Gmail',
    purpose: 'Send mails and follow-ups, and find replies: in the threads this app started, and as separate mails from the people and companies we wrote to. The connection is limited to these actions.',
    logo: 'https://stuff.thingsofbrand.com/gmail.com/images/imge_idrA5FDGTH_1763454052978.svg',
    limited: true,
    actions: ['rowogelpy0h6', 'rowpco656a3b', 'rowy64fw443v', 'rowuy36wurnn', 'rowr1h03w5cx'] // send, reply to thread, thread replies, own address, search
  },
  {
    slug: 'msg91',
    label: 'MSG91 (Hello)',
    purpose: 'Send mails and follow-ups from partners@, assign tickets to the owner, find replies.',
    logo: 'https://stuff.thingsofbrand.com/msg91.com/images/img69c1735b65_msg91.jpg',
    actions: ['rowdhng62xcn', 'rows1nqks6pc', 'row1qldztm38', 'row2y78w2o0s']
  },
  {
    slug: 'apollo',
    label: 'Apollo',
    purpose: 'Find the right people at each organisation and reveal their work email.',
    logo: 'https://stuff.thingsofbrand.com/apollo.io/images/imgd_Apollo_Symbol_BlackonYellow.png',
    actions: ['row0ld6v3rao', 'rowlblc0m4aj']
  },
  {
    slug: 'calendly',
    label: 'Calendly',
    purpose: 'Read Discovery Call bookings (tiger@msg91.com) and match them to our leads. Read only.',
    logo: 'https://stuff.thingsofbrand.com/calendly.com/images/img666fed0cf4_calendly.jpg',
    actions: ['row3kmyo0lk0', 'rowb9cqnl2a5']
  }
]
const appBySlug = Object.fromEntries(APPS.map((a) => [a.slug, a]))

// The only option lists the browser may ask for. Saved picks fill existingFields on the server.
const OPTION_FIELDS = {
  'msg91:inbox': { app: 'msg91', action: 'Send_Mail_via_Hello', fieldKey: 'email_config.inbox_id', existing: () => ({}) },
  'msg91:assignee': {
    app: 'msg91',
    action: 'Assign_or_Unassign_Ticket',
    fieldKey: 'assignee_id',
    existing: (s) => ({ inbox_id: s.picks.msg91.inboxId, assignee_type: 'agent', operation: 'assign' })
  },
  'google-sheets:spreadsheet': {
    app: 'google-sheets',
    action: 'List_Rows_in_Sheet',
    fieldKey: 'spreadSheet_id',
    existing: () => ({})
  }
}

const app = express()
app.disable('x-powered-by')
app.use(express.urlencoded({ extended: false }))
app.use(express.json())
app.use(cookieParser())

app.use(requestContext)
// Search engines must not list this app: its pages show people's work emails.
app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next() })
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'))

// ---------- login (only with LOGIN=on) ----------
app.all(['/login', '/logout'], (req, res, next) => (loginOn() ? next() : res.redirect(303, '/')))
app.get('/login', (req, res) => {
  res.send(
    layout('Log in', `
      <form method="post" action="/login" class="card login">
        <img src="/static/msg91.svg" alt="MSG91">
        <h1>${APP_NAME}</h1>
        <p class="muted">Startup Program partner pipeline</p>
        ${req.query.e ? '<p class="error">Wrong password.</p>' : ''}
        <label>Password <input type="password" name="password" autofocus required></label>
        <label>Your name <select name="who" required><option value="">Choose…</option>${WHO.map((n) => `<option ${n === who() ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <button type="submit" style="width:100%;justify-content:center">Log in</button>
      </form>`, { nav: false })
  )
})

app.post('/login', (req, res) => {
  if (!checkPassword(req.body.password || '')) return res.redirect('/login?e=1')
  setSession(res)
  setWho(res, req.body.who)
  res.redirect('/')
})

app.get('/logout', (req, res) => {
  clearSession(res)
  res.redirect('/login')
})

app.use('/static', express.static(fileURLToPath(new URL('../public', import.meta.url)), { maxAge: '1h' }))
// ---------- research (GitHub Actions, token auth) ----------
// The country comes as ?country=uk or in the batch; without one it is Singapore. An unknown one is refused.
app.use('/api/research', express.json({ limit: '1mb' }), (req, res, next) => {
  req.place = countryByKey(req.query.country || req.body?.country || 'sg')
  req.place ? next() : res.status(400).json({ error: 'Unknown country' })
})
app.get('/api/research/known', requireResearchToken, async (req, res) => {
  try { res.json(await knownOrgs(req.place)) } catch (e) { console.error('known failed:', e.message); res.status(502).json({ error: e.message }) }
})
app.post('/api/research/batch', requireResearchToken, express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const result = await ingestBatch(req.body || {}, req.place)
    invalidate()
    res.json(result)
    if (result.accepted.some((a) => a.tier !== 'Drop')) afterResearch().catch((e) => console.error('after research:', e.message))
  } catch (e) {
    console.error('batch failed:', e.message)
    await logRun({ type: 'Research', startedAt: req.body?.startedAt || Date.now(), ok: false, error: 'App could not save the batch: ' + e.message }).catch(() => {})
    res.status(502).json({ error: e.message })
  }
})
app.post('/api/research/failed', requireResearchToken, async (req, res) => {
  const why = String(req.body?.error || 'unknown').slice(0, 500)
  addAudit('research', 'Research run failed: ' + why)
  await logRun({ type: 'Research', startedAt: req.body?.startedAt || Date.now(), ok: false, error: why }).catch((e) => console.error(e.message))
  res.json({ ok: true })
})

// Leads joined with their Outreach row (sheet reads are cached for a minute).
async function leadRows() {
  const [master, outreach] = await Promise.all([rows('Partner Master'), rows('Outreach')])
  const out = Object.fromEntries(outreach.map((r) => [r['Org ID'], r]))
  return master.map((m) => ({ ...m, outreach: out[m['Org ID']] || null }))
}

// Embarko's schedules (token auth, before the login check).
mountTasks(app)

app.use(requireLogin)
// The local preview (scripts/pagetest.js) shows real data, so there only the name and its own copy of the settings can be changed.
if (process.env.PREVIEW_ONLY) {
  app.use((req, res, next) => (req.method === 'GET' || req.path === '/me' || req.path.startsWith('/settings/') ? next() : res.status(403).send('This is a preview: nothing is changed in the sheet and no mail is sent.')))
}

// Who is using this browser: shown at the bottom of the menu, and written next to every change.
app.post('/me', (req, res) => { setWho(res, req.body.who); res.redirect(cameFrom(req)) })

// ---------- home: one card per country, no numbers (so it never waits for the sheet) ----------
app.get('/', (req, res, next) => {
  if (country()) return next()
  warm() // the sheet is read while the person picks a bot
  const card = (c) => `<a class="bot-card" href="/${c.key}">
    ${creature(c)}
    <h2>${esc(c.bot)}</h2>
    ${isOn(c) ? '<span class="pill on">On</span>' : '<span class="pill off">Off</span>'}</a>`
  res.send(layout('Home', `<div class="bots"><h1>${who() ? `Hi ${esc(who())}, choose` : 'Choose'} a bot</h1><p class="muted">Each one finds MSG91 Startup Program partners in its own country.</p><div class="bot-row">${COUNTRIES.map(card).join('')}</div></div>`, { head: false }))
})

const modeBanners = (st) => `
  ${isOn(country()) ? '' : `<div class="banner paused">${icon('pause')}<span><b>${esc(country().bot)} is off.</b> Nothing runs for ${country().the || ''}${esc(country().name)}: no research, no contacts, no mails.</span><a href="/settings/countries">Settings</a></div>`}
  ${st.testMode ? `<div class="banner test">${icon('flask')}<span><b>Test mode is on.</b> Every mail goes to the owners' own test inboxes, never to real contacts.</span><a href="/settings">Settings</a></div>` : ''}
  ${st.pauseAllSending ? `<div class="banner paused">${icon('pause')}<span><b>All sending is paused.</b></span><a href="/settings">Resume</a></div>` : ''}`

// The pages of a country that is off can be looked at, but nothing on them can be changed.
app.use((req, res, next) => (req.method === 'GET' || !country() || isOn(country()) ? next() : res.status(400).send(`${country().bot} is off.`)))
mountPages(app)

// ---------- country dashboard ----------
app.get('/', async (req, res) => {
  const s = getState()
  const c = country()
  let leads = []
  let mails = []
  let alerts = []
  let credits = { day: 0, week: 0 }
  let meetings = []
  try {
    ;[leads, mails, alerts, credits, meetings] = await Promise.all([leadRows(), rows('Mails'), rows('Alerts'), creditsUsed(rows), rows('Meetings')])
  } catch (e) { console.error('dashboard read failed:', e.message) }
  const today = todayIST()
  const stages = {}
  for (const l of leads) if (l.outreach) stages[l.outreach['Org Stage'] || 'New'] = (stages[l.outreach['Org Stage'] || 'New'] || 0) + 1
  const real = leads.filter((r) => r['Fit Tier'] !== 'Drop')
  const p = s.picks.msg91
  const stat = (ic, num, lbl) => `<div class="card stat"><div class="stat-ic">${icon(ic)}</div><div><div class="num">${num}</div><div class="lbl">${lbl}</div></div></div>`
  const check = (done, what, note, wait = false) =>
    `<li><span class="tick ${done ? 'done' : wait ? 'wait' : ''}">${icon('check')}</span><span class="what">${what}</span><span class="muted small">${note}</span></li>`
  const viaGmail = channelOf(s.settings) === 'gmail'
  const pickedAgents = OWNERS.filter((o) => p.assignees[o.key]).length
  const w = windowIST(c)
  const sched = [
    ['06:00', `Research finds ${leadsPerDay(c)} new organisations (Mon to Wed)` + (s.settings.researchOn && isOn(c) ? '' : ' · off')],
    ['06:45', 'Contacts found in Apollo'],
    ['07:15', approvalOn(s.settings) ? `Mail 1 drafts ready for approval (until ${s.settings.mail1ApprovalUntil})` : 'Mail 1 drafts made and approved automatically'],
    ...(approvalOn(s.settings) ? [[w.cutoff, 'Mail 1 approval cut-off (first live week only)']] : []),
    [w.from, `Mails go out (${c.window.join(' to ')} ${c.clock})`],
    ['16:00', 'Tomorrow\'s follow-ups made; they send automatically'],
    ['18:30', 'Daily summary']
  ].sort((a, b) => a[0].localeCompare(b[0]))
  const avatars = ['', 'a2', 'a3']
  res.send(
    layout('Dashboard', `
      ${modeBanners(s.settings)}
      <div class="grid g5">
        ${stat('leads', real.length, 'Organisations found')}
        ${stat('approvals', mails.filter((m) => m.Status === 'Draft').length, 'Waiting for approval')}
        ${stat('mail', mails.filter((m) => m.Status === 'Sent').length, `Mails sent (${mails.filter((m) => m.Status === 'Sent' && String(m['Sent at']).startsWith(today)).length} today)`)}
        ${stat('reply', alerts.filter((a) => ['Reply', 'Referral'].includes(a.Type)).length, 'Replies')}
        ${stat('calendar', meetings.filter((m) => m.Status !== 'Cancelled').length, `Meetings booked (${meetings.filter((m) => m.Status === 'Upcoming').length} upcoming)`)}
      </div>
      <div class="grid g2" style="margin-top:18px">
        <div class="card">
          <div class="card-head"><h2>Setup</h2>${isOn(c) ? '<span class="pill blue">Go-live Mon 4 Jan</span>' : '<span class="pill off">Off</span>'}</div>
          <ul class="checks">
            ${check(!!s.connections['google-sheets'], 'Google Sheets connected', '')}
            ${check(!!process.env.SPREADSHEET_ID && !!c.tabs, 'Pipeline sheet created', !c.tabs ? `Its ${c.name} tabs are not made yet` : process.env.SPREADSHEET_ID ? `<a href="https://docs.google.com/spreadsheets/d/${esc(process.env.SPREADSHEET_ID)}" target="_blank" rel="noopener">Open</a>` : '')}
            ${viaGmail ? `${check(!!s.connections.gmail, 'Gmail connected', s.connections.gmail ? esc(s.picks.gmail.email || '') : 'Waiting for your manager', true)}
            ${check(!!s.settings.gmailSignName, 'Gmail signature set', s.settings.gmailSignName ? esc(s.settings.gmailSignName) : 'Settings, after connecting Gmail', true)}`
            : `${check(!!s.connections.msg91 || helloStatus().connected, 'MSG91 Hello connected', helloStatus().needsSignIn ? 'Signed out: connect again' : '', true)}
            ${check(!!p.inboxId && pickedAgents === OWNERS.length, 'Inbox and owners\' Hello agents picked', `${pickedAgents}/${OWNERS.length}`)}`}
            ${check(!!s.connections.apollo, 'Apollo connected', s.connections.apollo ? '' : 'Waiting for your manager', true)}
            ${check(!!s.connections.calendly, 'Calendly connected (tiger@msg91.com)', s.connections.calendly ? '' : 'For meetings booked', true)}
            ${check(s.settings.researchOn && isOn(c), 'Daily research', !isOn(c) ? `Off while ${c.bot} is off` : s.settings.researchOn ? 'On' : 'Off: turn on in Settings', true)}
            ${check(s.settings.autoRun && isOn(c), 'Automatic runs', !isOn(c) ? `Off while ${c.bot} is off` : s.settings.autoRun ? 'On' : 'Off: turn on in Settings', true)}
          </ul>
        </div>
        <div class="card">
          <div class="card-head"><h2>Daily schedule</h2><span class="muted small">India time</span></div>
          <ul class="timeline">${sched.map(([t, d]) => `<li><span class="t">${t}</span><span class="d">${d}</span></li>`).join('')}</ul>
        </div>
      </div>
      <div class="grid g2" style="margin-top:18px">
        <div class="card"><div class="card-head"><h2>Pipeline</h2><span class="muted small">by stage</span></div>
          <table class="kv">${['New', 'In outreach', 'In conversation', 'Won', 'Lost', 'Rejected'].map((k) => `<tr><td>${k}</td><td>${stages[k] || 0}</td></tr>`).join('')}</table></div>
        <div class="card"><div class="card-head"><h2>Today</h2><span class="muted small">${today}</span></div>
          <table class="kv">
            <tr><td>Apollo credits</td><td>${credits.day} of ${s.settings.apolloCreditsPerDay} today · ${credits.week} of ${s.settings.apolloCreditsPerWeek} this week</td></tr>
            <tr><td>Approved, not sent</td><td>${mails.filter((m) => m.Status === 'Approved').length}</td></tr>
            <tr><td>Failed sends</td><td>${mails.filter((m) => m.Status === 'Failed').length}</td></tr>
            <tr><td>Open alerts</td><td>${alerts.filter((a) => !String(a['Handled by'] || '').trim()).length}</td></tr>
          </table></div>
      </div>
      <div class="card" style="margin-top:18px">
        <div class="card-head"><h2>Owners</h2><span class="muted small">Leads go round robin; one sender per organisation</span></div>
        <div class="grid g3">
          ${OWNERS.map((o, i) => `<div class="owner"><span class="avatar ${avatars[i]}">${esc(o.short[0])}</span><div><b>${esc(o.name)}</b><div class="muted small">${real.filter((r) => r.Owner === o.short).length} organisations</div></div></div>`).join('')}
        </div>
      </div>`, { subtitle: `MSG91 Startup Program partner outreach in ${c.the || ''}${c.name}` })
  )
})

// ---------- MSG91 Hello, signed in directly (MCP) ----------
const HELLO_COOKIE = 'sg_hello_state'
const HELLO_BACK = '/connections/hello/callback'
// Hello sends the browser back here after sign-in: only this app's own addresses are used.
function ownAddress(req) {
  if (process.env.NODE_ENV !== 'production' && req.hostname === 'localhost') return `http://localhost:${process.env.PORT || 3300}`
  return process.env.PUBLIC_URL || 'https://msg91-sg-outreach.embarko.app'
}
const helloCookie = (req) => ({ httpOnly: true, sameSite: 'lax', secure: ownAddress(req).startsWith('https'), path: HELLO_BACK })
const helloBack = (res, note) => res.redirect('/settings/connections?hello=' + encodeURIComponent(note) + '#hello')

app.post('/connections/hello/start', async (req, res) => {
  try {
    const { url, state } = await startSignIn(ownAddress(req) + HELLO_BACK)
    res.cookie(HELLO_COOKIE, state, { ...helloCookie(req), maxAge: 10 * 60_000 })
    res.redirect(303, url)
  } catch (e) { console.error('hello start:', e.message); helloBack(res, e.message) }
})
app.get(HELLO_BACK, async (req, res) => {
  const cookieState = req.cookies?.[HELLO_COOKIE]
  res.clearCookie(HELLO_COOKIE, helloCookie(req))
  try {
    if (req.query.error) throw new Error('Hello sign-in was cancelled or refused.')
    await finishSignIn({ code: String(req.query.code || ''), state: String(req.query.state || ''), cookieState })
    addAudit('app', 'Signed in to MSG91 Hello')
    helloBack(res, 'Signed in.')
  } catch (e) { console.error('hello callback:', e.message); helloBack(res, e.message) }
})
// Proves the sign-in can be renewed without a person.
app.post('/connections/hello/check', async (req, res) => {
  try {
    if (helloStatus().canRenew) await renew()
    const { current } = await helloAccount()
    if (!companyOk(current)) throw new Error(`Hello is now open in ${current.name}, not ${helloStatus().companyName}. Pick the company again.`)
    const { missing } = await setupHello()
    helloBack(res, `Working. ${INBOX} found${missing.length ? `, but no Hello agent for ${missing.join(', ')}` : ', all owners matched'}${helloStatus().canRenew ? ', and the sign-in was renewed' : ''}.`)
  } catch (e) { console.error('hello check:', e.message); helloBack(res, e.message) }
})
app.post('/connections/hello/company', async (req, res) => {
  try {
    const c = await pickCompany(req.body.id)
    addAudit('app', `MSG91 Hello company: ${c.name}`)
    const { missing } = await setupHello()
    helloBack(res, `Now using ${c.name}.${missing.length ? ` No Hello agent found for ${missing.join(', ')}.` : ' All owners matched.'}`)
  } catch (e) { console.error('hello company:', e.message); helloBack(res, e.message) }
})
app.post('/connections/hello/forget', (req, res) => { forget(); addAudit('app', 'Removed the MSG91 Hello sign-in'); helloBack(res, 'Removed from this app.') })

async function helloCard(note) {
  const h = helloStatus()
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  let info = ''
  if (h.connected) {
    const [who, list] = await Promise.allSettled([helloAccount(), helloInboxes()])
    const bad = [who, list].find((x) => x.status === 'rejected')
    if (bad) console.error('hello card:', bad.reason.message)
    info = `<table class="kv">
      <tr><td>Signed in as</td><td>${who.status === 'fulfilled' ? esc([who.value.name, who.value.email].filter(Boolean).join(', ') || 'not given') : 'could not be read'}</td></tr>
      ${who.status === 'fulfilled' ? `<tr><td>Company</td><td><form method="post" action="/connections/hello/company" class="form-row" style="margin:0"><select name="id">${who.value.companies.map((c) => `<option value="${esc(c.id)}"${c.id === who.value.current.id ? ' selected' : ''}>${esc(c.name)} (${esc(c.key)})</option>`).join('')}</select><button>Use this company</button></form>${companyOk(who.value.current) ? '' : `<p class="error">Hello moved to ${esc(who.value.current.name)}. Pick ${esc(h.companyName)} again.</p>`}</td></tr>` : ''}
      <tr><td>partners@msg91.com</td><td>${list.status !== 'fulfilled' ? 'could not be checked' : list.value.some((i) => i.email?.toLowerCase() === 'partners@msg91.com') ? '<span class="pill on">Found</span>' : '<span class="pill warn">Not in this company</span>'}</td></tr>
      <tr><td>Mail inboxes</td><td>${list.status === 'fulfilled' ? esc(list.value.map((i) => i.email || i.name).join(', ') || 'none') : 'could not be read'}</td></tr>
      <tr><td>Tickets go to</td><td>${esc(OWNERS.map((o) => `${o.short}: ${getState().picks.msg91.assignees[o.key]?.label || 'not matched'}`).join(' · '))}</td></tr>
      <tr><td>Sign-in</td><td>${h.canRenew ? 'renews by itself' : 'cannot renew by itself'}${h.expiresAt ? `, next by ${when(h.expiresAt)}` : ', no end time given'} (last ${when(h.renewedAt)})</td></tr></table>
      ${bad ? `<p class="error">${esc(bad.reason.message)}</p>` : ''}`
  }
  const now = helloStatus() // the calls above may have found that the sign-in ended
  const pill = !now.saved ? '<span class="pill off">Not connected</span>' : now.needsSignIn ? '<span class="pill warn">Signed out: connect again</span>' : '<span class="pill on">Connected</span>'
  return `<div class="card app-card" id="hello">
    <div class="card-head"><div class="app-title"><img class="app-logo" src="/static/msg91.svg" alt=""><div><h2>MSG91 Hello (direct sign-in)</h2><div class="muted small">Signs in with one person's Hello account, which needs access to partners@msg91.com. Sends mails and follow-ups, assigns each ticket to its owner, and finds replies.</div></div></div>${pill}</div>
    ${note ? `<p><b>${esc(note)}</b></p>` : ''}${info}
    <div class="form-row">
      ${now.connected ? `<form method="post" action="/connections/hello/check"><button>Test connection</button></form>` : ''}
      <form method="post" action="/connections/hello/start"><button>${icon('connections')}${now.connected ? 'Use another account' : now.saved ? 'Connect Hello again' : 'Connect Hello'}</button></form>
      ${now.saved ? '<form method="post" action="/connections/hello/forget"><button class="danger">Remove</button></form>' : ''}
    </div></div>`
}

async function connectionsBody(req) {
  const s = getState()
  if (s.connections.gmail && !s.picks.gmail.email) s.picks.gmail.email = await gmailAddress().catch((e) => { console.error('gmail address:', e.message); return null })
  let live = []
  try {
    live = await vsUser().listConnections()
  } catch (e) {
    console.error('listConnections failed:', e.message)
  }
  // A connection made earlier for this app's one viaSocket user (for example on the local copy) is adopted,
  // so the hosted app does not need a second sign-in. All connections belong to the same company user.
  for (const a of APPS) {
    if (s.connections[a.slug] || !live.length) continue
    try {
      const sid = await vsUser().serviceIdFor(a.slug)
      const found = live.find((c) => String(c.service_id) === String(sid) && !c.isExpired)
      if (!found) continue
      const scriptId = (await vsUser().findEnabled(a.slug)) ?? (await vsUser().enable(a.slug, found.id)).scriptId
      update((st) => { st.connections[a.slug] = { authId: String(found.id), scriptId, connectedAt: new Date().toISOString() } })
      s.connections[a.slug] = { authId: String(found.id), scriptId }
      addAudit('app', `Found existing ${a.label} connection`)
    } catch (e) {
      console.error('adopt failed for', a.slug, e.message)
    }
  }
  const card = (a) => {
    const saved = s.connections[a.slug]
    const liveConn = saved && live.find((c) => String(c.id) === String(saved.authId))
    const expired = liveConn?.isExpired
    const status = !saved ? '<span class="pill off">Not connected</span>'
      : !liveConn ? '<span class="pill warn">Missing in viaSocket: reconnect</span>'
      : expired ? '<span class="pill warn">Expired: reconnect</span>'
      : '<span class="pill on">Connected</span>'
    return `
      <div class="card app-card">
        <div class="card-head"><div class="app-title"><img class="app-logo" src="${a.logo}" alt=""><div><h2>${esc(a.label)}</h2><div class="muted small">${esc(a.purpose)}</div></div></div>${status}</div>
        ${(!saved || !liveConn || expired) && !loginOn() ? '<p class="muted small">To connect this app, the login has to be turned on first (LOGIN=on on the server).</p>' : ''}
        ${(!saved || !liveConn || expired) && loginOn() ? `<div class="form-row"><button data-connect="${a.slug}">${icon('connections')}${saved ? 'Reconnect' : 'Connect'} ${esc(a.label)}</button></div>` : ''}
        ${a.slug === 'gmail' && saved ? `<p>Account: <b>${esc(s.picks.gmail.email || 'not read yet')}</b></p>` : ''}
        ${a.slug === 'msg91' && saved && loginOn() ? msg91Picks(s) : ''}
        ${a.slug === 'google-sheets' && saved ? sheetPick() : ''}
      </div>`
  }
  const old = APPS.find((a) => a.slug === 'msg91')
  return `
      <p class="muted">Apps sign in through viaSocket, or on the Hello sign-in page. This app never sees your passwords.</p>
      ${await helloCard(String(req.query.hello || '').slice(0, 200))}
      ${APPS.filter((a) => a !== old).map(card).join('')}
      <div class="card app-card"><div class="card-head"><div class="app-title"><img class="app-logo" src="https://stuff.thingsofbrand.com/github.com/images/img65d45fd9b8_github.jpg" alt=""><div><h2>GitHub</h2><div class="muted small">Runs the daily lead research, even when laptops are off.</div></div></div><span class="pill on">Repo and token set</span></div></div>
      <details class="advanced"><summary>Advanced: the older Hello route</summary><p class="muted small">Not needed while the direct sign-in above is connected. Kept as a spare.</p>${card(old)}</details>
      <p id="msg" class="error"></p>
      ${loginOn() ? '<script src="https://flow.viasocket.com/connect.js"></script><script type="module" src="/static/connections.js"></script>' : ''}`
}

function msg91Picks(s) {
  const p = s.picks.msg91
  const owners = OWNERS.map((o) => `
    <tr><td>${esc(o.short)}</td>
      <td>${p.assignees[o.key] ? esc(p.assignees[o.key].label) : '<span class="muted">not picked</span>'}</td>
      <td>${p.inboxId ? `<select data-assignee="${o.key}" data-lazy="msg91:assignee"><option value="">Pick agent…</option></select>` : ''}</td></tr>`).join('')
  return `
    <h3>Picked once</h3>
    <p>Inbox: <b>${p.inboxId ? esc(p.inboxLabel) : 'not picked'}</b>
      <select data-pick="msg91:inbox" data-lazy="msg91:inbox"><option value="">Pick inbox…</option></select></p>
    ${p.inboxId ? `<table><tr><th>Owner</th><th>Hello agent</th><th></th></tr>${owners}</table>` : '<p class="muted">Pick the inbox first, then each owner\'s agent.</p>'}`
}

function sheetPick() {
  const id = process.env.SPREADSHEET_ID
  return `<h3>The database</h3>
    <p>${id
      ? `<a href="https://docs.google.com/spreadsheets/d/${esc(id)}" target="_blank" rel="noopener">Open the partner pipeline sheet</a>`
      : '<b>No sheet set yet.</b>'}</p>`
}

mountSettings(app, { connectionsBody })

app.get('/leads', async (req, res) => {
  let rows = []
  let paused = new Set()
  let err = ''
  try { rows = await leadRows(); paused = pausedLeads(await sheetRows('Alerts', 15_000)) } catch (e) { err = e.message }
  const tierPill = (t) => `<span class="pill ${t === 'High' ? 'on' : t === 'Medium' ? 'warn' : t === 'Drop' ? 'off' : 'blue'}">${esc(t)}</span>`
  const body = err
    ? `<div class="banner paused">${icon('alerts')}<span>Could not read the sheet: ${esc(err)}</span></div>`
    : !rows.length
      ? empty('leads', 'No organisations yet', `Research runs at 06:00 India time, Monday to Wednesday, and adds ${leadsPerDay(country())} organisations a day${isOn(country()) ? '' : `, once ${country().bot} is on`}. They appear here and in the Partner Master tab.`)
      : `<div class="card"><table>
          <tr><th>ID</th><th>Organisation</th><th>Type</th><th>Tier</th><th>Owner</th><th>Stage</th><th>Next mail</th><th>Found</th></tr>
          ${rows.slice().reverse().map((r) => `<tr>
            <td>${esc(r['Org ID'])}</td>
            <td><b>${esc(r.Organisation)}</b><div class="muted small">${esc(r['Programme / unit'] || '')}</div>
              <details class="small"><summary>Research</summary>
                <p>${esc(r['Fit Reason'])}</p>
                <p><b>Audience:</b> ${esc(r['Target audience'])}<br><b>Detail for Mail 1:</b> ${esc(r['Programme detail'])}</p>
                <p><b>Contact:</b> ${esc(r['Public email / contact form'])}</p>
                <p>${String(r.Source || '').split(';').map((u) => u.trim()).filter((u) => /^https?:/.test(u)).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\//, '').slice(0, 60))}</a>`).join('<br>')}</p>
              </details></td>
            <td>${esc(r.Type)}</td><td>${tierPill(r['Fit Tier'])}</td><td>${esc(r.Owner || '–')}</td>
            <td>${r.outreach ? esc(r.outreach['Org Stage']) + (r.outreach['Stage Note'] ? `<div class="muted small">${esc(r.outreach['Stage Note'])}</div>` : '') + (paused.has(r['Org ID']) ? `<div class="small"><a href="${at('/alerts')}">Paused: possible reply to confirm</a></div>` : '') + (r.outreach['Org Stage'] === 'In outreach' ? `<details class="small"><summary>Mark as replied</summary><form method="post" action="${at('/leads/replied')}"><input type="hidden" name="orgId" value="${esc(r['Org ID'])}"><p class="muted small">Stops all follow-ups to this lead.</p><div class="form-row">${whoSelect()}<button class="ghost">Mark as replied</button></div></form></details>` : '') : '<span class="muted">Dropped</span>'}</td>
            <td class="small">${r.outreach && r.outreach['Next mail'] && r.outreach['Next mail'] !== 'None' ? esc(r.outreach['Next mail'] + ' · ' + (r.outreach['Next mail date'] || '')) : '–'}</td>
            <td class="muted small">${esc(r['Found on'])}</td></tr>`).join('')}
        </table></div>`
  res.send(layout('Leads', body, { subtitle: `${rows.filter((r) => r['Fit Tier'] !== 'Drop').length} organisations found by the daily research` }))
})

app.get('/runlog', (req, res) => {
  const a = getState().audit
  res.send(layout('Run log', `${req.query.m ? `<div class="banner test">${icon('check')}<span>${esc(req.query.m)}</span></div>` : ''}${jobButtons()}<div class="card" style="margin-top:18px">
    <table><tr><th>When (UTC)</th><th>Who</th><th>What</th></tr>
    ${a.map((x) => `<tr><td>${esc(x.at.replace('T', ' ').slice(0, 19))}</td><td>${esc(x.who)}</td><td>${esc(x.what)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nothing yet.</td></tr>'}
    </table></div>`, { subtitle: 'Every change and every agent run' }))
})

// ---------- viaSocket API ----------
// These hand the browser a viaSocket key for the connected accounts, so they never work while the app is open to everyone.
app.use(['/api/viasocket', '/api/options', '/api/picks'], (req, res, next) => (loginOn() ? next() : res.status(403).json({ error: 'Turn the login on to connect apps.' })))
app.get('/api/viasocket/token', async (req, res) => {
  try {
    const user = vsUser()
    const token = await user.token()
    const slugs = String(req.query.apps || '').split(',').filter((s) => appBySlug[s])
    const serviceIds = Object.fromEntries(await Promise.all(slugs.map(async (s) => [s, await user.serviceIdFor(s)])))
    const actions = Object.fromEntries(slugs.map((s) => [s, appBySlug[s].actions]))
    res.json({ token, serviceIds, actions, limited: slugs.filter((s) => appBySlug[s].limited) })
  } catch (e) {
    console.error('token failed:', e.message)
    res.status(500).json({ error: 'Could not start the connection. Try again.' })
  }
})

app.post('/api/viasocket/connected', async (req, res) => {
  const { app: slug, authId } = req.body || {}
  if (!appBySlug[slug] || !authId) return res.status(400).json({ error: 'Bad request' })
  try {
    const user = vsUser()
    const conns = await user.listConnections()
    if (!conns.find((c) => String(c.id) === String(authId))) return res.status(400).json({ error: 'Unknown connection' })
    const prev = getState().connections[slug]
    let scriptId = prev && String(prev.authId) === String(authId) ? prev.scriptId : null
    if (!scriptId) scriptId = (await user.findEnabled(slug)) ?? (await user.enable(slug, authId)).scriptId
    update((s) => { s.connections[slug] = { authId: String(authId), scriptId, connectedAt: new Date().toISOString() }; if (slug === 'gmail') s.picks.gmail.email = null })
    addAudit('app', `Connected ${appBySlug[slug].label}`)
    res.json({ ok: true })
  } catch (e) {
    console.error('connected failed:', e.message)
    res.status(500).json({ error: 'Saving the connection failed.' })
  }
})

app.get('/api/options', async (req, res) => {
  const spec = OPTION_FIELDS[req.query.field]
  if (!spec) return res.status(400).json({ error: 'Unknown field' })
  const s = getState()
  const conn = s.connections[spec.app]
  if (!conn) return res.status(400).json({ error: 'Connect the app first.' })
  try {
    const out = await vsUser().listOptions(spec.app, spec.action, {
      fieldKey: spec.fieldKey,
      authId: conn.authId,
      existingFields: spec.existing(s)
    })
    const options = (out.options || []).map((o) => ({
      value: String(o.value ?? o.id ?? ''),
      label: String(o.label ?? o.name ?? o.value ?? '')
    }))
    res.json({ options, message: out.message || null })
  } catch (e) {
    console.error('listOptions failed:', e.message)
    res.status(500).json({ error: 'Could not load the list.' })
  }
})

app.post('/api/picks', (req, res) => {
  const { field, value, label, owner } = req.body || {}
  if (!value) return res.status(400).json({ error: 'Pick a value' })
  if (field === 'msg91:inbox') {
    update((s) => { s.picks.msg91 = { inboxId: value, inboxLabel: label, assignees: {} } })
  } else if (field === 'msg91:assignee' && OWNERS.some((o) => o.key === owner)) {
    update((s) => { s.picks.msg91.assignees[owner] = { id: value, label } })
  } else {
    return res.status(400).json({ error: 'Unknown field' })
  }
  addAudit('app', `Picked ${field}${owner ? ' for ' + owner : ''}: ${label}`)
  res.json({ ok: true })
})


const PORT = Number(process.env.PORT || 3300)
app.listen(PORT, '0.0.0.0', () => {
  console.log(`${APP_NAME} on http://localhost:${PORT}`)
  if (process.env.NODE_ENV === 'production') warm()
})
