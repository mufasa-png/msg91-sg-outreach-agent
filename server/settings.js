// Settings, in four tabs: General, Countries, Limits, Connections.
import { getState, update, addAudit, OWNERS } from './store.js'
import { layout, esc, icon } from './views.js'
import { COUNTRIES, countryByKey, isOn, leadsPerDay, shareLeads, windowIST } from './countries.js'
import { whoSelect } from './pages.js'
import { approvalOn } from './drafts.js'
import { channelOf } from './gmail.js'

const TABS = [['/settings', 'General'], ['/settings/countries', 'Countries'], ['/settings/limits', 'Limits'], ['/settings/connections', 'Connections']]
export const settingsPage = (tab, body) => layout('Settings', `
  <nav class="tabs" aria-label="Settings">${TABS.map(([href, label]) => `<a href="${href}" ${label === tab ? 'class="active" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
  ${body}`, { subtitle: 'Shared by every country' })

const save = (label) => `<div class="form-row form-end">${whoSelect()}<button>${label}</button></div>`
// One line: what it is on the left, the box or button on the right.
const row = (title, note, control, id = '') => `<div class="set-row"><div class="set-text">${id ? `<label for="${id}">${title}</label>` : `<b>${title}</b>`}${note ? `<div class="muted small">${note}</div>` : ''}</div><div class="set-ctl">${control}</div></div>`
const onOff = (on, yes = 'On', no = 'Off') => `<span class="pill ${on ? 'on' : 'off'}">${on ? yes : no}</span>`
const toggle = (action, on, { stop = 'Turn off', go = 'Turn on', off = 'off', onValue = 'on', danger = true } = {}) =>
  `<form method="post" action="${action}" class="form-row">${whoSelect()}<button class="${on ? (danger ? 'danger' : 'ghost') : ''}" name="to" value="${on ? off : onValue}">${on ? stop : go}</button></form>`

function general() {
  const st = getState().settings
  return `
    <div class="card"><h2>Switches</h2>
      ${row(`Test mode ${onOff(st.testMode)}`, st.testMode ? 'Every mail goes to the owners\' test inboxes, with no Cc.' : 'Mails go to real contacts.',
        st.testMode
          ? `<details class="inline"><summary class="btn ghost">Turn off…</summary><form method="post" action="/settings/test-mode">
              <p class="small">This starts real sending. Type <code>TURN OFF TEST MODE</code> to confirm.</p>
              <div class="form-row"><input name="confirm" class="w-text" autocomplete="off" aria-label="Type TURN OFF TEST MODE" placeholder="TURN OFF TEST MODE">${whoSelect()}<button class="danger" name="to" value="off">Turn test mode off</button></div></form></details>`
          : toggle('/settings/test-mode', false))}
      ${row(`Sending ${onOff(!st.pauseAllSending, 'Running', 'Paused')}`, 'Emergency stop for mails only. Research, drafts and reply checks carry on.',
        toggle('/settings/pause', !st.pauseAllSending, { stop: 'Pause sending', go: 'Resume sending', off: 'pause', onValue: 'resume' }))}
      ${row(`Automatic runs ${onOff(st.autoRun)}`, 'The daily schedule: contacts, drafts, sending, replies and meetings. When off, nothing runs unless you press a button in the Run log.',
        toggle('/settings/auto', st.autoRun))}
      ${row(`Daily research ${onOff(st.researchOn)}`, 'Finds new leads Monday to Wednesday. It runs on GitHub, which often starts a few hours after the planned 06:00.',
        toggle('/settings/research', st.researchOn))}
    </div>
    <div class="card"><h2>Send from</h2>
      <p class="muted small">Used for Mail 1 to new leads. Follow-ups always stay in the thread their Mail 1 started.</p>
      <form method="post" action="/settings/channel">
        ${row('Send new mails from', '', `<select id="ch" name="mailChannel"><option value="gmail" ${channelOf(st) === 'gmail' ? 'selected' : ''}>Gmail</option><option value="hello" ${channelOf(st) === 'hello' ? 'selected' : ''}>MSG91 Hello</option></select>`, 'ch')}
        ${row('Gmail signature: name', 'Real mails from Gmail wait until this is set.', `<input id="gn" class="w-text" name="gmailSignName" maxlength="80" value="${esc(st.gmailSignName)}" placeholder="Not set">`, 'gn')}
        ${row('Gmail signature: title', '', `<input id="gt" class="w-text" name="gmailSignTitle" maxlength="120" value="${esc(st.gmailSignTitle)}" placeholder="Partnerships, MSG91">`, 'gt')}
        ${save('Save')}
      </form></div>
    <div class="card"><h2>Test inboxes</h2><p class="muted small">Where each owner's mails go while test mode is on.</p>
      ${OWNERS.map((o) => row(esc(o.name), '', `<span>${esc(st.testInboxes[o.key])}</span>`)).join('')}</div>`
}

function countries() {
  const st = getState().settings
  const onSwitch = (c) => !c.ready ? '<span class="muted small">Needs its research guide first</span>'
    : `<form method="post" action="/settings/country" class="form-row" style="margin:0"><input type="hidden" name="key" value="${c.key}">${whoSelect()}<button class="${isOn(c) ? 'danger' : ''}" name="to" value="${isOn(c) ? 'off' : 'on'}">${isOn(c) ? 'Turn off' : 'Turn on'}</button></form>`
  return `<div class="card"><div class="card-head"><h2>Countries</h2><span class="muted small">${st.researchPerDay} leads a day, divided equally between the countries that are on</span></div>
    <div class="scroll"><table><thead><tr><th>Country</th><th>Status</th><th>Leads a day</th><th>Mails go out (India time)</th><th>Local time</th><th>No mails on</th><th></th></tr></thead>
    <tbody>${COUNTRIES.map((c) => { const w = windowIST(c); return `<tr><td><b>${esc(c.name)}</b></td><td>${onOff(isOn(c))}</td>
      <td>${isOn(c) ? leadsPerDay(c) : '–'}</td><td>${w.from} to ${w.to}</td><td>${c.window.join(' to ')}</td><td>${c.weekend}</td><td>${onSwitch(c)}</td></tr>` }).join('')}</tbody></table></div>
    <p class="muted small">When every country is on, they get ${Object.values(shareLeads(st.researchPerDay, COUNTRIES)).join(' and ')} leads a day. Each country's leads are divided equally between ${OWNERS.map((o) => o.short).join(', ')}. While a country is off, nothing runs for it: no research, contacts, drafts, mails or reply checks.</p></div>`
}

function limits() {
  const st = getState().settings
  const num = (k, title, note, lo, hi, unit) => row(title, note, `<input id="${k}" class="w-num" type="number" name="${k}" min="${lo}" max="${hi}" value="${esc(st[k])}" required><span class="muted small unit">${unit}</span>`, k)
  return `<form method="post" action="/settings/limits">
    <div class="card"><h2>Mails</h2>
      ${num('followUpGapDays', 'Follow-up gap', 'Saturday and Sunday are skipped.', 1, 10, 'days')}
      ${num('dailySendCap', 'Most mails a day from Hello', '', 1, 100, 'mails')}
      ${num('gmailDailySendCap', 'Most mails a day from Gmail', 'Kept low to protect the mailbox.', 1, 100, 'mails')}
      ${row('Mail 1 needs approval until', approvalOn(st) ? 'After this date Mail 1 sends by itself too. Follow-ups never need approval.' : 'Approval is off: all mails send by themselves.', `<input id="ap" class="w-date" type="date" name="mail1ApprovalUntil" value="${esc(st.mail1ApprovalUntil || '')}">`, 'ap')}
      ${row('Mail format', '', `<select id="mf" name="mailFormat"><option value="html" ${st.mailFormat === 'html' ? 'selected' : ''}>HTML (links clickable)</option><option value="text" ${st.mailFormat === 'text' ? 'selected' : ''}>Plain text</option></select>`, 'mf')}
    </div>
    <div class="card"><h2>Apollo credits</h2><p class="muted small">Shared by all countries.</p>
      ${num('apolloCreditsPerDay', 'Most credits a day', '', 0, 200, 'credits')}
      ${num('apolloCreditsPerWeek', 'Most credits a week', '', 0, 500, 'credits')}
      ${save('Save limits')}
    </div></form>
    <div class="card"><h2>Fixed schedule</h2>
      ${row('Research', '', `<span>${st.researchPerDay} leads a day, ${st.researchDays.join(', ')}</span>`)}
      ${row('First mails', '', '<span>Same day as the research</span>')}
      ${row('Approval cut-off', '', `<span>${COUNTRIES.map((c) => `${esc(c.name)} ${windowIST(c).cutoff}`).join(', ')} (India time)</span>`)}
    </div>`
}

export function mountSettings(app, { connectionsBody }) {
  app.get('/settings', (req, res) => res.send(settingsPage('General', general())))
  app.get('/settings/countries', (req, res) => res.send(settingsPage('Countries', countries())))
  app.get('/settings/limits', (req, res) => res.send(settingsPage('Limits', limits())))
  app.get('/settings/connections', async (req, res) => res.send(settingsPage('Connections', await connectionsBody(req))))
  app.get('/connections', (req, res) => res.redirect('/settings/connections'))

  const post = (path, fn, back = '/settings') => app.post(path, (req, res) => {
    if (!req.body.who) return res.status(400).send('Pick your name.')
    const bad = fn(req.body, req.body.who)
    if (bad) return res.status(400).send(bad)
    res.redirect(back)
  })
  post('/settings/auto', ({ to }, who) => {
    if (!['on', 'off'].includes(to)) return 'Pick on or off.'
    update((s) => { s.settings.autoRun = to === 'on' })
    addAudit(who, `Automatic runs ${to === 'on' ? 'ON' : 'OFF'}`)
  })
  post('/settings/research', ({ to }, who) => {
    if (!['on', 'off'].includes(to)) return 'Pick on or off.'
    update((s) => { s.settings.researchOn = to === 'on' })
    addAudit(who, `Daily research ${to === 'on' ? 'ON' : 'OFF'}`)
  })
  post('/settings/country', ({ key, to }, who) => {
    const c = countryByKey(key)
    if (!c || !['on', 'off'].includes(to)) return 'Pick a country, and on or off.'
    if (to === 'on' && !c.ready) return `${c.name} needs its research guide before it can be turned on.`
    update((s) => { s.settings.countriesOn = COUNTRIES.map((x) => x.key).filter((k) => (k === key ? to === 'on' : s.settings.countriesOn.includes(k))) })
    addAudit(who, `${c.bot} ${to === 'on' ? 'ON' : 'OFF'}`)
  }, '/settings/countries')
  post('/settings/pause', ({ to }, who) => {
    if (!['pause', 'resume'].includes(to)) return 'Pick pause or resume.'
    update((s) => { s.settings.pauseAllSending = to === 'pause' })
    addAudit(who, to === 'pause' ? 'Paused all sending' : 'Resumed sending')
  })
  post('/settings/test-mode', ({ to, confirm }, who) => {
    if (to === 'off') {
      if (confirm !== 'TURN OFF TEST MODE') return 'Type TURN OFF TEST MODE exactly to turn it off.'
      update((s) => { s.settings.testMode = false })
      addAudit(who, 'Test mode OFF')
    } else {
      update((s) => { s.settings.testMode = true })
      addAudit(who, 'Test mode ON')
    }
  })
  post('/settings/channel', (body, who) => {
    if (!['gmail', 'hello'].includes(body.mailChannel)) return 'Pick Gmail or MSG91 Hello.'
    const line = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n)
    const next = { mailChannel: body.mailChannel, gmailSignName: line(body.gmailSignName, 80), gmailSignTitle: line(body.gmailSignTitle, 120) }
    update((s) => Object.assign(s.settings, next))
    addAudit(who, `Send from ${next.mailChannel === 'gmail' ? 'Gmail' : 'MSG91 Hello'}; signature: ${next.gmailSignName || 'not set'}`)
  })
  post('/settings/limits', (body, who) => {
    const num = (k, lo, hi) => { const n = Math.round(Number(body[k])); return body[k] !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : null }
    const until = body.mail1ApprovalUntil || ''
    const next = {
      followUpGapDays: num('followUpGapDays', 1, 10), dailySendCap: num('dailySendCap', 1, 100), gmailDailySendCap: num('gmailDailySendCap', 1, 100),
      apolloCreditsPerDay: num('apolloCreditsPerDay', 0, 200), apolloCreditsPerWeek: num('apolloCreditsPerWeek', 0, 500),
      mailFormat: ['html', 'text'].includes(body.mailFormat) ? body.mailFormat : null,
      mail1ApprovalUntil: until === '' || /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null
    }
    if (Object.values(next).includes(null)) return 'A value is out of range.'
    update((s) => Object.assign(s.settings, next))
    addAudit(who, 'Limits: ' + Object.entries(next).map(([k, v]) => `${k}=${v}`).join(', '))
  }, '/settings/limits')
}
