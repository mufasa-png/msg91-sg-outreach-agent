// Connect buttons (viaSocket popup) and the "picked once" dropdowns.
const msg = document.getElementById('msg')
const showError = (t) => { msg.textContent = t || '' }

const slugs = [...document.querySelectorAll('[data-connect]')].map((b) => b.dataset.connect)
// Load the token on page load, not in the click: browsers block popups opened after an await.
const { token, serviceIds, actions, limited = [], error } = await fetch('/api/viasocket/token?apps=' + slugs.join(',')).then((r) => r.json())
if (error) showError(error)

const save = (app, authId) =>
  fetch('/api/viasocket/connected', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app, authId })
  }).then(async (r) => {
    if (!r.ok) return showError((await r.json()).error)
    location.reload()
  })

for (const btn of document.querySelectorAll('[data-connect]')) {
  const app = btn.dataset.connect
  btn.onclick = () =>
    // eslint-disable-next-line no-undef
    openViasocketConnection(token, serviceIds[app], {
      filteredActions: actions[app],
      skipActionSelection: true,
      ...(limited.includes(app) ? { limitToActions: true } : {}), // the connection can run only these actions
      onSuccess: ({ data }) => save(app, data.id),
      onError: ({ error }) => showError(error?.message)
    })
}

// Dropdowns fill from the app's real lists through the server (which adds the saved picks).
for (const sel of document.querySelectorAll('select[data-lazy]')) {
  const field = sel.dataset.lazy
  sel.addEventListener('focus', async function load() {
    sel.removeEventListener('focus', load)
    const first = sel.options[0].text
    sel.options[0].text = 'Loading…'
    const out = await fetch('/api/options?field=' + encodeURIComponent(field)).then((r) => r.json())
    sel.options[0].text = first
    if (out.error) return showError(out.error)
    if (!out.options.length) return showError(out.message || 'The list is empty.')
    for (const o of out.options) sel.add(new Option(o.label, o.value))
  })
  sel.addEventListener('change', async () => {
    if (!sel.value) return
    const body = { field, value: sel.value, label: sel.selectedOptions[0].text, owner: sel.dataset.assignee }
    const r = await fetch('/api/picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) return showError((await r.json()).error)
    location.reload()
  })
}
