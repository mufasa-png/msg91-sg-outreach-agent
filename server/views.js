export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const NAV = [
  ['/', 'Dashboard'],
  ['/leads', 'Leads'],
  ['/approvals', 'Approvals'],
  ['/alerts', 'Alerts'],
  ['/connections', 'Connections'],
  ['/settings', 'Settings'],
  ['/runlog', 'Run log']
]

export function layout(title, body, { nav = true } = {}) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · MSG91 SG Outreach</title>
<link rel="stylesheet" href="/static/app.css"></head>
<body>
${nav ? `<header><div class="brand">MSG91 · Singapore Outreach</div><nav>${NAV.map(([h, l]) => `<a href="${h}">${l}</a>`).join('')}<a href="/logout" class="muted">Log out</a></nav></header>` : ''}
<main>${body}</main>
</body></html>`
}
