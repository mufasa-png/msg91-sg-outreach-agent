import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import { vsUser } from './viasocket.js'
import { getState, update, addAudit, OWNERS } from './store.js'
import { checkPassword, setSession, clearSession, requireLogin } from './auth.js'
import { layout, esc } from './views.js'

const REQUIRED_ENV = ['VIASOCKET_ORG_ID', 'VIASOCKET_PROJECT_ID', 'VIASOCKET_EMBED_SECRET', 'APP_PASSWORD_HASH', 'SESSION_SECRET']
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
    purpose: 'The database: the Singapore partner pipeline sheet.',
    actions: ['rowlpijbo5k1', 'rowfudy5tu2q', 'row1qvdf0nuc', 'rowpt94c8qh3', 'rowpqyy2f4mq']
  },
  {
    slug: 'msg91',
    label: 'MSG91 (Hello)',
    purpose: 'Send mails and follow-ups from partners@, assign tickets to the owner, find replies.',
    actions: ['rowdhng62xcn', 'rows1nqks6pc', 'row1qldztm38', 'row2y78w2o0s']
  },
  {
    slug: 'apollo',
    label: 'Apollo',
    purpose: 'Find the right people at each organisation and reveal their work email.',
    actions: ['row0ld6v3rao', 'rowlblc0m4aj']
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

// ---------- login ----------
app.get('/login', (req, res) => {
  res.send(
    layout('Log in', `
      <form method="post" action="/login" class="card narrow">
        <h1>MSG91 Singapore Outreach</h1>
        <p class="muted">Startup Program partner pipeline</p>
        ${req.query.e ? '<p class="error">Wrong password.</p>' : ''}
        <label>Password <input type="password" name="password" autofocus required></label>
        <button type="submit">Log in</button>
      </form>`, { nav: false })
  )
})

app.post('/login', (req, res) => {
  if (!checkPassword(req.body.password || '')) return res.redirect('/login?e=1')
  setSession(res)
  res.redirect('/')
})

app.get('/logout', (req, res) => {
  clearSession(res)
  res.redirect('/login')
})

app.use('/static', express.static(fileURLToPath(new URL('../public', import.meta.url))))
app.use(requireLogin)

// ---------- pages ----------
app.get('/', (req, res) => {
  const s = getState()
  const connected = APPS.filter((a) => s.connections[a.slug]).length
  res.send(
    layout('Dashboard', `
      <h1>Dashboard</h1>
      <div class="banner ${s.settings.testMode ? 'test' : 'live'}">
        ${s.settings.testMode ? 'TEST MODE is ON: every mail goes to the owners\' test inboxes only.' : 'LIVE: mails go to real contacts.'}
      </div>
      ${s.settings.pauseAllSending ? '<div class="banner live">ALL SENDING IS PAUSED.</div>' : ''}
      <div class="grid">
        <div class="card"><div class="big">${connected}/${APPS.length}</div><div class="muted">apps connected</div></div>
        <div class="card"><div class="big">–</div><div class="muted">leads (sheet comes in slice 2)</div></div>
        <div class="card"><div class="big">–</div><div class="muted">waiting for approval</div></div>
        <div class="card"><div class="big">–</div><div class="muted">replies</div></div>
      </div>
      <p class="muted">Pipeline numbers appear here once the sheet, research and sending are built.</p>`)
  )
})

app.get('/connections', async (req, res) => {
  const s = getState()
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
  const rows = APPS.map((a) => {
    const saved = s.connections[a.slug]
    const liveConn = saved && live.find((c) => String(c.id) === String(saved.authId))
    const expired = liveConn?.isExpired
    const status = !saved ? '<span class="pill off">Not connected</span>'
      : !liveConn ? '<span class="pill warn">Missing in viaSocket: reconnect</span>'
      : expired ? '<span class="pill warn">Expired: reconnect</span>'
      : '<span class="pill on">Connected</span>'
    return `
      <div class="card">
        <div class="row"><h2>${esc(a.label)}</h2>${status}</div>
        <p class="muted">${esc(a.purpose)}</p>
        ${!saved || !liveConn || expired ? `<button data-connect="${a.slug}">${saved ? 'Reconnect' : 'Connect'} ${esc(a.label)}</button>` : ''}
        ${a.slug === 'msg91' && saved ? msg91Picks(s) : ''}
        ${a.slug === 'google-sheets' && saved ? sheetPick() : ''}
      </div>`
  }).join('')
  res.send(
    layout('Connections', `
      <h1>Connections</h1>
      <p class="muted">Each app signs in through viaSocket. The app never sees or stores passwords or API keys.</p>
      <div class="card"><div class="row"><h2>GitHub (research)</h2><span class="pill on">Repo + token set</span></div>
        <p class="muted">Lead research runs on GitHub Actions in the private repo. Status appears in the Run log once research is built.</p></div>
      ${rows}
      <p id="msg" class="error"></p>
      <script src="https://flow.viasocket.com/connect.js"></script>
      <script type="module" src="/static/connections.js"></script>`)
  )
})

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
      ? `<a href="https://docs.google.com/spreadsheets/d/${esc(id)}" target="_blank" rel="noopener">MSG91 Singapore Partner Pipeline</a>`
      : '<b>No sheet set yet.</b>'}</p>`
}

app.get('/settings', (req, res) => {
  const st = getState().settings
  const inboxes = OWNERS.map((o) => `<tr><td>${esc(o.short)}</td><td>${esc(st.testInboxes[o.key])}</td></tr>`).join('')
  res.send(
    layout('Settings', `
      <h1>Settings</h1>
      <div class="card">
        <h2>Test mode</h2>
        <p>Test mode is <b>${st.testMode ? 'ON' : 'OFF'}</b>. ${st.testMode ? 'Every mail goes to the owner\'s test inbox, with no Cc.' : 'Mails go to real contacts.'}</p>
        <form method="post" action="/settings/test-mode">
          ${st.testMode
            ? `<p class="muted">Turning it off sends real mail. Type <code>TURN OFF TEST MODE</code> and your name.</p>
               <input name="confirm" placeholder="TURN OFF TEST MODE"> ${whoSelect()}
               <button class="danger" name="to" value="off">Turn test mode OFF</button>`
            : `${whoSelect()}<button name="to" value="on">Turn test mode ON</button>`}
        </form>
        <h3>Test inboxes</h3><table>${inboxes}</table>
      </div>
      <div class="card">
        <h2>Sending</h2>
        <form method="post" action="/settings/pause">
          <p>All sending is <b>${st.pauseAllSending ? 'PAUSED' : 'running'}</b>.</p>
          ${whoSelect()}
          <button class="${st.pauseAllSending ? '' : 'danger'}" name="to" value="${st.pauseAllSending ? 'resume' : 'pause'}">
            ${st.pauseAllSending ? 'Resume sending' : 'Pause all sending'}</button>
        </form>
      </div>
      <div class="card">
        <h2>Schedule and caps</h2>
        <table>
          <tr><td>Research</td><td>${st.researchPerDay} orgs a day, ${st.researchDays.join(', ')}</td></tr>
          <tr><td>First mails</td><td>Same day as research (${st.firstMailDays.join(', ')})</td></tr>
          <tr><td>Follow-ups</td><td>Every ${st.followUpGapDays}nd day; Sat/Sun move to Mon</td></tr>
          <tr><td>Approval cut-off</td><td>${st.approvalCutoffIST} IST</td></tr>
          <tr><td>Send window</td><td>${st.sendWindowSGT} SGT</td></tr>
          <tr><td>Daily send cap</td><td>${st.dailySendCap}</td></tr>
          <tr><td>Apollo credits</td><td>${st.apolloCreditsPerDay} a day, ${st.apolloCreditsPerWeek} a week</td></tr>
        </table>
        <p class="muted">Editing these here comes with the scheduling slice.</p>
      </div>`)
  )
})

function whoSelect() {
  return `<select name="who" required><option value="">Your name…</option>
    ${['Shristi', 'Divyansh', 'Aditi', 'Manager'].map((n) => `<option>${n}</option>`).join('')}</select>`
}

app.post('/settings/test-mode', (req, res) => {
  const { to, confirm, who } = req.body
  if (!who) return res.status(400).send('Pick your name.')
  if (to === 'off') {
    if (confirm !== 'TURN OFF TEST MODE') return res.status(400).send('Type TURN OFF TEST MODE exactly to turn it off.')
    update((s) => { s.settings.testMode = false })
    addAudit(who, 'Test mode OFF')
  } else {
    update((s) => { s.settings.testMode = true })
    addAudit(who, 'Test mode ON')
  }
  res.redirect('/settings')
})

app.post('/settings/pause', (req, res) => {
  const { to, who } = req.body
  if (!who) return res.status(400).send('Pick your name.')
  update((s) => { s.settings.pauseAllSending = to === 'pause' })
  addAudit(who, to === 'pause' ? 'Paused all sending' : 'Resumed sending')
  res.redirect('/settings')
})

for (const [path, title, slice] of [
  ['/leads', 'Leads', 'slice 3 (research)'],
  ['/approvals', 'Approvals', 'slice 5 (drafts)'],
  ['/alerts', 'Alerts', 'slice 6 (replies)']
]) {
  app.get(path, (req, res) => res.send(layout(title, `<h1>${title}</h1><p class="muted">Coming in ${slice}.</p>`)))
}

app.get('/runlog', (req, res) => {
  const a = getState().audit
  res.send(layout('Run log', `<h1>Run log</h1>
    <table><tr><th>When (UTC)</th><th>Who</th><th>What</th></tr>
    ${a.map((x) => `<tr><td>${esc(x.at.replace('T', ' ').slice(0, 19))}</td><td>${esc(x.who)}</td><td>${esc(x.what)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nothing yet.</td></tr>'}
    </table>`))
})

// ---------- viaSocket API ----------
app.get('/api/viasocket/token', async (req, res) => {
  try {
    const user = vsUser()
    const token = await user.token()
    const slugs = String(req.query.apps || '').split(',').filter((s) => appBySlug[s])
    const serviceIds = Object.fromEntries(await Promise.all(slugs.map(async (s) => [s, await user.serviceIdFor(s)])))
    const actions = Object.fromEntries(slugs.map((s) => [s, appBySlug[s].actions]))
    res.json({ token, serviceIds, actions })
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
    update((s) => { s.connections[slug] = { authId: String(authId), scriptId, connectedAt: new Date().toISOString() } })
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
app.listen(PORT, '0.0.0.0', () => console.log(`MSG91 SG outreach app on http://localhost:${PORT}`))
