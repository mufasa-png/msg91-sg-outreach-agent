// Approvals, Alerts and the "Run a job now" buttons.
import { renderEmail } from '../mail-templates/msg91_outreach_templates.js'
import { rows, fresh, updateRow } from './sheet.js'
import { unfilled, ownerByShort } from './drafts.js'
import { JOBS, runJob } from './jobs.js'
import { getState, OWNERS, addAudit } from './store.js'
import { channelOf } from './gmail.js'
import { POSSIBLE, markReplied } from './inbox.js'
import { layout, esc, icon, empty } from './views.js'
import { WHO, who, at, country } from './context.js'
import { istStamp, orgName, firstName, todayIST, indexBy, groupBy } from './util.js'
import { isOn, windowIST } from './countries.js'

// Asks for a name only when this browser has not given one yet (at login, or at the bottom of the menu).
export const whoSelect = () => who() ? '' : `<select name="who" required><option value="">Your name…</option>${WHO.map((n) => `<option>${n}</option>`).join('')}</select>`
const tierPill = (t) => `<span class="pill ${t === 'High' ? 'on' : t === 'Medium' ? 'warn' : t === 'Drop' ? 'off' : 'blue'}">${esc(t || '?')}</span>`
const fail = (res, msg) => res.status(400).send(layout('Not done', `<div class="banner paused">${icon('alerts')}<span>${esc(msg)}</span><a href="javascript:history.back()">Back</a></div>`))
const firstUrl = (s) => String(s || '').match(/https?:\/\/[^\s;]+/)?.[0]
const GMAIL_LINK = /\s*(https:\/\/mail\.google\.com\/\S+)\s*$/ // a reply alert ends with the address of its mail
const blank = (v) => !String(v ?? '').trim()

export function mountPages(app) {
  // ---------- Approvals ----------
  app.get('/approvals', async (req, res) => {
    let mails = []
    let master = []
    try { [mails, master] = await Promise.all([rows('Mails', 15_000), rows('Partner Master')]) } catch (e) {
      return res.send(layout('Approvals', `<div class="banner paused">${icon('alerts')}<span>Could not read the sheet: ${esc(e.message)}</span></div>`))
    }
    const st = getState().settings
    const byId = Object.fromEntries(master.map((m) => [m['Org ID'], m]))
    const drafts = mails.filter((m) => m.Status === 'Draft').sort((a, b) => String(a['Due date']).localeCompare(String(b['Due date'])))
    const approved = mails.filter((m) => m.Status === 'Approved')
    const card = (m) => {
      const org = byId[m['Org ID']] || {}
      const blocked = !blank(m.Error)
      return `<div class="card mailcard" id="${esc(m['Mail ID'])}">
        <div class="card-head"><div><h2>${esc(org.Organisation || m['Org ID'])} · ${esc(m.Step)}</h2>
          <div class="muted small">${esc(m['Mail ID'])} · due ${esc(m['Due date'])} · owner ${esc(ownerByShort(m.Sender)?.name || m.Sender)}${channelOf(st) === 'gmail' ? ` · sent from Gmail, signed ${st.gmailSignName ? `by ${esc(st.gmailSignName)}` : '(name not set yet)'}` : ''}</div></div>
          <div>${tierPill(org['Fit Tier'])} ${st.testMode ? '<span class="pill warn">Test mode</span>' : ''}</div></div>
        ${m.Step === 'Mail 1' ? `<details class="small"><summary>Research behind this lead</summary>
          <p>${esc(org['Fit Reason'])}</p><p><b>Audience:</b> ${esc(org['Target audience'])}<br><b>Detail:</b> ${esc(org['Programme detail'])}
          ${firstUrl(org.Source) ? ` · <a href="${esc(firstUrl(org.Source))}" target="_blank" rel="noopener">source</a>` : ''}</p></details>` : ''}
        <table class="kv"><tr><td>To</td><td>${esc(m.To)}${st.testMode ? ` <span class="muted small">(test: goes to ${esc(st.testInboxes[ownerByShort(m.Sender)?.key] || '?')})</span>` : ''}</td></tr>
          <tr><td>Cc</td><td>${esc(m.Cc) || '<span class="muted">none</span>'}${st.testMode && m.Cc ? ' <span class="muted small">(dropped in test mode)</span>' : ''}</td></tr></table>
        ${blocked ? `<div class="banner paused">${icon('alerts')}<span>${esc(m.Error)}</span></div>` : ''}
        <form method="post" action="${at('/approvals/act')}">
          <input type="hidden" name="mailId" value="${esc(m['Mail ID'])}">
          <label>Subject <input name="subject" value="${esc(m.Subject)}"></label>
          <label>Body <textarea name="body" rows="16">${esc(m.Body)}</textarea></label>
          <div class="form-row">${whoSelect()}
            <button name="action" value="approve">${icon('check')}${blocked ? 'Save and approve' : 'Approve'}</button>
            <button class="ghost" name="action" value="skip">Skip this mail</button>
            <button class="danger" name="action" value="stop">Reject lead</button></div>
        </form></div>`
    }
    const groups = OWNERS.map((o) => {
      const mine = drafts.filter((m) => m.Sender === o.short)
      if (!mine.length) return ''
      const ready = mine.filter((m) => blank(m.Error)).length
      return `<div class="section-head"><h2>${esc(o.name)} <span class="muted small">${mine.length} waiting</span></h2>
        ${ready ? `<form method="post" action="${at('/approvals/all')}" class="form-row"><input type="hidden" name="owner" value="${o.short}">${whoSelect()}
          <button class="ghost">Approve all ${ready} ready</button></form>` : ''}</div>${mine.map(card).join('')}`
    }).join('')
    const body = (drafts.length ? groups : empty('approvals', 'Nothing to approve', (st.mail1ApprovalUntil && todayIST() <= st.mail1ApprovalUntil ? `Mail 1 drafts arrive at 07:15 India time; approve them by ${windowIST(country()).cutoff}. Approval is needed until ${st.mail1ApprovalUntil}. Follow-ups never need approval: they send automatically.` : 'All mails send automatically now. A draft only shows here when it has a gap to fill, such as a missing first name.')))
      + (approved.length ? `<div class="card" style="margin-top:18px"><h2>Approved, waiting to send</h2><table><tr><th>Mail</th><th>To</th><th>Due</th><th>Approved by</th></tr>
        ${approved.map((m) => `<tr><td>${esc(m['Mail ID'])}</td><td>${esc(m.To)}</td><td>${esc(m['Due date'])}</td><td>${esc(m['Approved by'])}</td></tr>`).join('')}</table></div>` : '')
    res.send(layout('Approvals', body, { subtitle: `${drafts.length} waiting · approve by ${windowIST(country()).cutoff} IST` }))
  })

  app.post('/approvals/act', async (req, res) => {
    const { mailId, action, who } = req.body
    if (!who) return fail(res, 'Pick your name.')
    const mails = await fresh('Mails')
    const m = mails.find((x) => x['Mail ID'] === mailId)
    if (!m || m.Status !== 'Draft') return fail(res, 'This mail is no longer waiting for approval.')
    const stamp = { 'Approved by': who, 'Approved at': istStamp() }
    if (action === 'approve') {
      const subject = String(req.body.subject || '').trim()
      const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim()
      const gaps = [...new Set([...unfilled(subject), ...unfilled(body)])]
      if (!subject || !body) return fail(res, 'Subject and body cannot be empty.')
      if (gaps.length) return fail(res, `Fill these before approving: ${gaps.join(', ')}`)
      await updateRow('Mails', m._rowNumber, { ...(subject !== m.Subject ? { Subject: subject } : {}), ...(body !== m.Body ? { Body: body } : {}), Status: 'Approved', ...stamp, Error: blank(m.Error) ? undefined : ' ' })
    } else if (action === 'skip') {
      await updateRow('Mails', m._rowNumber, { Status: 'Rejected', ...stamp })
    } else if (action === 'stop') {
      await updateRow('Mails', m._rowNumber, { Status: 'Rejected', ...stamp })
      const o = (await fresh('Outreach')).find((x) => x['Org ID'] === m['Org ID'])
      if (o) await updateRow('Outreach', o._rowNumber, { 'Org Stage': 'Rejected', 'Next mail': 'None', 'Stage Note': `Rejected by ${who}`, 'Last update': istStamp() })
    } else return fail(res, 'Unknown action.')
    addAudit(who, `${action === 'approve' ? 'Approved' : action === 'skip' ? 'Skipped' : 'Rejected lead with'} ${mailId}`)
    res.redirect(at('/approvals'))
  })

  app.post('/approvals/all', async (req, res) => {
    const { owner, who } = req.body
    if (!who) return fail(res, 'Pick your name.')
    const ready = (await fresh('Mails')).filter((m) => m.Status === 'Draft' && m.Sender === owner && blank(m.Error) && !unfilled(m.Subject + m.Body).length)
    for (const m of ready) await updateRow('Mails', m._rowNumber, { Status: 'Approved', 'Approved by': who, 'Approved at': istStamp() })
    addAudit(who, `Approved all ${ready.length} ready drafts for ${owner}`)
    res.redirect(at('/approvals'))
  })

  // ---------- Meetings ----------
  app.get('/meetings', async (req, res) => {
    let meetings = []
    try { meetings = await rows('Meetings', 30_000) } catch (e) {
      return res.send(layout('Meetings', `<div class="banner paused">${icon('alerts')}<span>Could not read the sheet: ${esc(e.message)}</span></div>`))
    }
    const connected = !!getState().connections.calendly
    const order = { Upcoming: 0, Done: 1, Cancelled: 2 }
    const list = [...meetings].sort((a, b) => (order[a.Status] ?? 3) - (order[b.Status] ?? 3) ||
      (a.Status === 'Upcoming' ? 1 : -1) * String(a['Meeting time (IST)']).localeCompare(String(b['Meeting time (IST)'])))
    const pill = (s) => `<span class="pill ${s === 'Upcoming' ? 'blue' : s === 'Done' ? 'on' : 'off'}">${esc(s)}</span>`
    const local = (ist) => { const t = Date.parse(String(ist).replace(' ', 'T') + ':00+05:30'); return isNaN(t) ? '' : new Date(t).toLocaleTimeString('en-GB', { timeZone: country().timeZone, hour: '2-digit', minute: '2-digit' }) }
    const body = !list.length
      ? empty('calendar', 'No meetings yet', connected
        ? `Discovery Call bookings on tiger@msg91.com are checked every 15 minutes. A booking shows here when the booker matches a ${country().name} lead by email, company domain, an earlier reply or the organisation name in the form.`
        : `Connect Calendly (tiger@msg91.com) in Settings, Connections. Then Discovery Call bookings that match a ${country().name} lead show here.`)
      : `<div class="card"><table>
          <thead><tr><th>Meeting (IST)</th><th>${country().clock}</th><th>Organisation</th><th>Booked by</th><th>Owner</th><th>Status</th><th>Matched by</th><th></th></tr></thead>
          <tbody>${list.map((m) => `<tr>
            <td>${esc(m['Meeting time (IST)'])}</td><td class="muted">${local(m['Meeting time (IST)'])}</td>
            <td><b>${esc(m.Organisation)}</b> <span class="muted small">${esc(m['Org ID'])}</span></td>
            <td>${esc(m['Booked by'])}<div class="muted small">${esc(m['Booked email'])}</div></td>
            <td>${esc(m.Owner)}</td><td>${pill(m.Status)}</td><td class="muted small">${esc(m['Matched by'])}</td>
            <td>${m['Join link'] && m.Status === 'Upcoming' ? `<a href="${esc(m['Join link'])}" target="_blank" rel="noopener">Join</a>` : ''}</td></tr>`).join('')}</tbody>
        </table></div>`
    res.send(layout('Meetings', body, {
      subtitle: `${list.filter((m) => m.Status === 'Upcoming').length} upcoming · Discovery Calls booked by ${country().name} leads`,
      actions: connected && isOn(country()) ? `<form method="post" action="/jobs/run" class="form-row"><input type="hidden" name="name" value="meetings">${whoSelect()}<button class="ghost">Check Calendly now</button></form>` : ''
    }))
  })

  // ---------- Alerts ----------
  app.get('/alerts', async (req, res) => {
    let alerts = []
    let contacts = []
    let outreach = []
    let master = []
    try { [alerts, contacts, outreach, master] = await Promise.all([rows('Alerts', 15_000), rows('Contacts'), rows('Outreach'), rows('Partner Master')]) } catch (e) {
      return res.send(layout('Alerts', `<div class="banner paused">${icon('alerts')}<span>Could not read the sheet: ${esc(e.message)}</span></div>`))
    }
    const open = alerts.filter((a) => blank(a['Handled by'])).reverse()
    const done = alerts.filter((a) => !blank(a['Handled by'])).reverse().slice(0, 30)
    const pill = (t) => `<span class="pill ${t === 'Reply' || t === 'Referral' ? 'on' : t === 'Failure' || t === 'Bounce' ? 'off' : 'warn'}">${esc(t)}</span>`
    const leadById = indexBy(outreach, 'Org ID')
    const masterById = indexBy(master, 'Org ID')
    const contactsOf = groupBy(contacts, (c) => c['Org ID'])
    const templates = (a) => {
      if (!['Reply', 'Referral'].includes(a.Type)) return ''
      const o = leadById.get(a['Org ID'])
      const m = masterById.get(a['Org ID'])
      const to = contactsOf.get(a['Org ID'])?.find((c) => c.Role === 'To')
      const vals = { 'First Name': firstName(to?.Name) || '[First Name]', Organisation: orgName(m?.Organisation), 'SENDER NAME': (o?.['Gmail thread ID'] && getState().settings.gmailSignName) || ownerByShort(o?.Owner)?.name || '[SENDER NAME]', 'Original subject': o?.['Mail 1 subject'] || '[Original subject]' }
      const keys = a.Type === 'Referral' ? ['internalReferral', 'interested'] : ['interested', 'meetingBooked', 'meetingLater', 'declined', 'internalReferral']
      return `<details class="small"><summary>Reply templates, filled for this lead (copy into ${o?.['Gmail thread ID'] ? 'Gmail' : 'Hello'})</summary>
        ${keys.map((k) => { const r = renderEmail(k, vals); return `<p><b>${k}</b></p><textarea rows="8" readonly>${esc(r.body)}</textarea>` }).join('')}</details>`
    }
    const card = (a, handled) => `<div class="card">
      <div class="card-head"><div>${pill(a.Type)} <b>${esc(a['Org ID'] || 'Agent')}</b>${(() => { const l = leadById.get(a['Org ID']); return l ? ` ${esc(orgName(l.Organisation))} · ${esc(l.Owner)}` : '' })()} <span class="muted small">${esc(a.From)} · ${esc(a['Received at'])}</span></div>
        ${handled ? `<span class="muted small">Handled by ${esc(a['Handled by'])} · ${esc(a['Handled at'])}</span>` : ''}</div>
      <p>${esc(String(a.Summary || '').replace(GMAIL_LINK, ''))}</p>${GMAIL_LINK.test(a.Summary || '') ? `<p class="small"><a href="${esc(a.Summary.match(GMAIL_LINK)[1])}" target="_blank" rel="noopener">Open in Gmail</a> <span class="muted">(works for the connected account)</span></p>` : ''}${handled ? '' : templates(a)}
      ${!handled && a.Type === POSSIBLE ? `<p class="small">Follow-ups to this lead are <b>paused</b> until you answer.</p><form method="post" action="${at('/alerts/possible')}" class="form-row"><input type="hidden" name="id" value="${esc(a['Alert ID'])}">${whoSelect()}<button name="reply" value="yes">Yes, it's a reply</button><button class="ghost" name="reply" value="no">Not a reply</button></form>` : ''}
      ${handled || a.Type === POSSIBLE ? '' : `<form method="post" action="${at('/alerts/handled')}" class="form-row"><input type="hidden" name="id" value="${esc(a['Alert ID'])}">${whoSelect()}<button class="ghost">Mark handled</button></form>`}</div>`
    const body = (open.length ? open.map((a) => card(a, false)).join('') : empty('alerts', 'No open alerts', 'Replies are checked every 15 minutes. A reply stops the follow-ups and shows here with the lead it belongs to. A mail that may be a reply pauses them until you confirm.'))
      + (done.length ? `<h2 style="margin-top:24px">Handled</h2>${done.map((a) => card(a, true)).join('')}` : '')
    res.send(layout('Alerts', body, { subtitle: `${open.length} open · replies, out-of-office notes, bounces and failures` }))
  })

  app.post('/alerts/handled', async (req, res) => {
    const { id, who } = req.body
    if (!who) return fail(res, 'Pick your name.')
    const a = (await fresh('Alerts')).find((x) => x['Alert ID'] === id)
    if (a?.Type === POSSIBLE && blank(a['Handled by'])) return fail(res, 'Say if this is a reply or not.')
    if (a) await updateRow('Alerts', a._rowNumber, { 'Handled by': who, 'Handled at': istStamp() })
    res.redirect(at('/alerts'))
  })

  // A possible reply: "yes" stops the follow-ups and leaves it open as a normal reply; "no" lets them continue.
  app.post('/alerts/possible', async (req, res) => {
    const { id, who, reply } = req.body
    if (!who) return fail(res, 'Pick your name.')
    if (!['yes', 'no'].includes(reply)) return fail(res, 'Say if this is a reply or not.')
    const a = (await fresh('Alerts')).find((x) => x['Alert ID'] === id)
    if (!a || a.Type !== POSSIBLE || !blank(a['Handled by'])) return fail(res, 'This alert was already answered.')
    if (reply === 'yes') await markReplied(a['Org ID'], who)
    else await updateRow('Alerts', a._rowNumber, { 'Handled by': who, 'Handled at': istStamp() })
    addAudit(who, a['Org ID'] + (reply === 'yes' ? ': confirmed a reply, follow-ups stopped' : ': not a reply, follow-ups continue'))
    res.redirect(at('/alerts'))
  })

  app.post('/leads/replied', async (req, res) => {
    const { orgId, who } = req.body
    if (!who) return fail(res, 'Pick your name.')
    try { await markReplied(orgId, who) } catch (e) { return fail(res, e.message) }
    addAudit(who, orgId + ': marked as replied, follow-ups stopped')
    res.redirect(at('/leads'))
  })

  // ---------- Run a job now ----------
  app.post('/jobs/run', async (req, res) => {
    const { name, who, confirm } = req.body
    if (!who) return fail(res, 'Pick your name.')
    if (!JOBS[name] || JOBS[name].hidden) return fail(res, 'Unknown job.')
    if (name === 'send' && !getState().settings.testMode && confirm !== 'yes') return fail(res, 'Test mode is off: tick the box to confirm real sending.')
    const out = await runJob(name, who)
    res.redirect('/runlog?m=' + encodeURIComponent(`${JOBS[name].label}: ${out.summary}`))
  })
}

export function jobButtons() {
  const st = getState().settings
  const hint = {
    contacts: 'Spends Apollo credits (up to 3 per new lead, plus 1 for the Mail 4 loop-in), within the caps.',
    mail1: 'Drafts Mail 1 for leads that have contacts. Nothing is sent.',
    followups: 'Drafts follow-ups due by the next working day. Nothing is sent.',
    send: st.testMode ? 'Sends up to 3 approved mails, to the test inboxes.' : 'Sends up to 3 approved mails to REAL contacts.',
    replies: 'Finds replies in Gmail (our threads, and separate mails from leads), and in the Hello inbox if it is set up. Sends nothing.',
    meetings: 'Reads Discovery Call bookings in Calendly and matches them to leads. Sends nothing.',
    roll: 'Moves drafts that missed today to the next working day.'
  }
  return `<div class="card"><div class="card-head"><h2>Run a job now</h2><span class="muted small">Automatic runs are ${st.autoRun ? 'ON' : 'OFF'}</span></div>
    <table>${Object.entries(JOBS).filter(([, j]) => !j.hidden).map(([k, j]) => `<tr><td><b>${esc(j.label)}</b><div class="muted small">${esc(hint[k])}</div></td>
      <td><form method="post" action="/jobs/run" class="form-row"><input type="hidden" name="name" value="${k}">${whoSelect()}
        ${k === 'send' && !st.testMode ? '<label class="small"><input type="checkbox" name="confirm" value="yes"> real send</label>' : ''}
        <button class="ghost">Run</button></form></td></tr>`).join('')}</table></div>`
}
