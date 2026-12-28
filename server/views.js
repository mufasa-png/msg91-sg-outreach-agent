import fs from 'node:fs'
import { getState } from './store.js'
import { APP_NAME } from './countries.js'
import { country, who, at, WHO } from './context.js'
import { loginOn } from './auth.js'
import { creature } from './creatures.js'

// The browser keeps the stylesheet until it changes: a new one gets a new address.
const CSS_V = Math.round(fs.statSync(new URL('../public/app.css', import.meta.url)).mtimeMs).toString(36)

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Small line icons (24px grid, stroke = currentColor).
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  leads: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  approvals: '<path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  alerts: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  connections: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  runlog: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  reply: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8"/><path d="M22 21a7 7 0 0 0-4-6.3"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/>',
  home: '<path d="m3 11 9-8 9 8"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'
}
export const icon = (name, cls = '') =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`

const COUNTRY_NAV = [
  ['/', 'Dashboard', 'dashboard'],
  ['/leads', 'Leads', 'leads'],
  ['/approvals', 'Approvals', 'approvals'],
  ['/meetings', 'Meetings', 'calendar'],
  ['/alerts', 'Alerts', 'alerts']
]
const SETUP_NAV = [['/settings', 'Settings', 'settings'], ['/runlog', 'Run log', 'runlog']]

function sidebar(title) {
  const st = getState().settings
  const c = country()
  // Approvals is only in the menu during the first live week; after that the page is reached from alerts about blocked drafts.
  const showApprovals = !st.mail1ApprovalUntil || new Date(Date.now() + 19800000).toISOString().slice(0, 10) <= st.mail1ApprovalUntil
  const link = (href, label, ic, on) => `<a href="${href}" ${on ? 'class="active" aria-current="page"' : ''}>${ic}<span>${label}</span></a>`
  return `
  <aside class="side">
    <a class="logo" href="/"><img src="/static/msg91.svg" alt="MSG91"><span>Partner Bot</span></a>
    <nav>
      ${link('/', 'Home', icon('home'), title === 'Home')}
      ${c ? `<div class="nav-bot">${creature(c, 'tiny')}<span>${esc(c.bot)}</span></div>
        ${COUNTRY_NAV.filter(([href]) => href !== '/approvals' || showApprovals || title === 'Approvals').map(([href, label, ic]) => link(at(href), label, icon(ic), label === title)).join('')}` : ''}
      <div class="nav-group">Setup</div>
      ${SETUP_NAV.map(([href, label, ic]) => link(href, label, icon(ic), label === title)).join('')}
    </nav>
    <div class="side-foot">
      <a href="/settings" class="mode ${st.testMode ? 'test' : 'live'}">${icon(st.testMode ? 'flask' : 'mail')}<span>${st.testMode ? 'Test mode on' : 'Live sending'}</span></a>
      ${st.pauseAllSending ? `<a href="/settings" class="mode paused">${icon('pause')}<span>Sending paused</span></a>` : ''}
      <form method="post" action="/me" class="me"><label>You are <select name="who" onchange="this.form.submit()">${who() ? '' : '<option value="">Choose…</option>'}${WHO.map((n) => `<option ${n === who() ? 'selected' : ''}>${n}</option>`).join('')}</select></label><noscript><button>Save</button></noscript></form>
      ${loginOn() ? `<a href="/logout" class="logout">${icon('logout')}<span>Log out</span></a>` : ''}
    </div>
  </aside>`
}

export function layout(title, body, { nav = true, head = true, subtitle = '', actions = '' } = {}) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} ${country() ? `· ${esc(country().name)} ` : ''}· ${APP_NAME}</title>
<link rel="icon" href="/static/msg91.svg">
<link rel="stylesheet" href="/static/app.css?v=${CSS_V}"></head>
<body class="${nav ? 'with-side' : 'bare'}">
${nav ? `${sidebar(title)}
<div class="page">
  ${head ? `<header class="top">
    <div>${country() ? `<div class="crumb">${esc(country().name)}</div>` : ''}<h1>${esc(title)}</h1>${subtitle ? `<p class="sub">${subtitle}</p>` : ''}</div>
    <div class="top-actions">${actions}</div>
  </header>` : ''}
  <main>${body}</main>
</div>` : `<main class="bare-main">${body}</main>`}
</body></html>`
}

export function empty(ic, title, text, extra = '') {
  return `<div class="card empty">
    <div class="empty-ic">${icon(ic)}</div>
    <h2>${title}</h2>
    <p class="muted">${text}</p>${extra}
  </div>`
}
