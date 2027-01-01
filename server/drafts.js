// Slice 5: drafts. Templates are filled in code (no AI), unchanged except for the [placeholders].
// A draft with any placeholder left unfilled is saved with an error and cannot be approved until edited.
import { renderEmail, agentRules } from '../mail-templates/msg91_outreach_templates.js'
import { fresh, addRows } from './sheet.js'
import { raiseAlert } from './alerts.js'
import { getState, OWNERS } from './store.js'
import { channelOf } from './gmail.js'
import { helloSigner } from './hello.js'
import { todayIST, nextWorkingDay, orgName, firstName, isTrue, istStamp, indexBy, groupBy } from './util.js'
import { countryOf, windowOver } from './countries.js'

// Only Mail 1 needs a person's approval, and only up to settings.mail1ApprovalUntil (the first live week).
// Follow-ups, and Mail 1 after that date, are approved by the agent and go out in the next send window.
export const approvalOn = (st = getState().settings, today = todayIST()) => !!st.mail1ApprovalUntil && today <= st.mail1ApprovalUntil
export const needsApproval = (step, st, today) => step === 1 && approvalOn(st, today)

export const STEP_TEMPLATE = Object.fromEntries(agentRules.sequence.map((k, i) => [i + 1, k])) // 1 initial ... 5 finalFollowUp4
const STOPPED = ['In conversation', 'Won', 'Lost', 'Rejected']
export const ownerByShort = (s) => OWNERS.find((o) => o.short === s)

// Puts another name in the sign-off, when it still is one of the three owners' names.
export function signBody(body, name) {
  if (!name) return body
  const text = String(body).trimEnd()
  const old = OWNERS.map((o) => `Best regards,\n${o.name}\nPartnerships, MSG91`).find((x) => text.endsWith(x))
  return old ? text.slice(0, -old.length) + `Best regards,\n${name}\nPartnerships, MSG91` : body
}

// [text] not followed by "(" is a placeholder; [text](url) is a link.
export const unfilled = (text) => [...String(text).matchAll(/\[([^\]\n]+)\](?!\()/g)].map((m) => m[0])

const usable = (c) => c.Email && !['bounced', 'left'].includes(c['Email status'])

// The name Mail 1 greeted this person by. A person may have corrected it, or greeted a public inbox as a team, so follow-ups use the same.
const greetedAs = (mail1, to) => String(mail1?.To || '').trim().toLowerCase() === to.Email.trim().toLowerCase()
  ? String(mail1.Body || '').match(/^\s*(?:Hi|Hello|Dear) ([^\n\[\]]+?),?[ \t]*\r?\n/)?.[1] : ''

export function buildDraft({ step, outreach, master, contacts, mail1Subject, mail1 }) {
  const owner = ownerByShort(outreach.Owner)
  const to = contacts.find((c) => c.Role === 'To' && usable(c))
  if (!to) return { error: 'no usable To contact' }
  const cc = contacts.filter((c) => usable(c) && c.Email !== to.Email && (c.Role === 'Cc' || (c.Role === 'Senior Cc' && step >= 4)))
  const values = {
    Organisation: orgName(master.Organisation),
    'target audience': String(master['Target audience'] || '').trim(),
    'one specific, relevant detail about their programme': String(master['Programme detail'] || '').trim().replace(/\.$/, ''),
    'SENDER NAME': owner?.name || '',
    // followUp3 asks for this; the wording matches the other templates.
    'relevant partnerships or founder benefits': 'startup partnerships or founder benefits'
  }
  const fn = (step > 1 && greetedAs(mail1, to)) || firstName(to.Name)
  if (fn) values['First Name'] = fn
  if (step > 1 && mail1Subject) values['Original subject'] = mail1Subject
  for (const k of Object.keys(values)) if (!values[k]) delete values[k]
  const { subject, body: text } = renderEmail(STEP_TEMPLATE[step], values)
  // Mails 4 and 5 greet "[First Name] and [Organisation] team": a public inbox already greeted as a team is not named twice.
  const body = / team$/i.test(fn) ? text.replace(`Hi ${fn} and ${values.Organisation} team,`, () => `Hi ${fn},`) : text
  const gaps = [...new Set([...unfilled(subject), ...unfilled(body)])]
  return { to: to.Email, cc: [...new Set(cc.map((c) => c.Email.toLowerCase()))].join(', '), subject, body, gaps }
}

// mode: 'mail1' (same morning, due today) or 'followups' (16:00, due next working day).
export async function makeDrafts({ mode }) {
  const st = getState().settings
  const today = todayIST()
  const limit = mode === 'mail1' ? today : nextWorkingDay(today, st.holidays)
  const [outreach, masterRows, contacts, mails] = await Promise.all([fresh('Outreach'), fresh('Partner Master'), fresh('Contacts'), fresh('Mails')])
  const master = Object.fromEntries(masterRows.map((m) => [m['Org ID'], m]))
  const have = new Set(mails.map((m) => m['Mail ID']))
  const mailById = indexBy(mails, 'Mail ID')
  const contactsOf = groupBy(contacts, (c) => c['Org ID'])
  const rows = []
  const blocked = []

  for (const o of outreach) {
    if (isTrue(o['Do not contact']) || STOPPED.includes(o['Org Stage'])) continue
    const step = Number((String(o['Next mail'] || '').match(/^Mail ([1-5])$/) || [])[1])
    if (!step || (mode === 'mail1') !== (step === 1)) continue
    const due = [o['Next mail date'], o['Hold until']].filter(Boolean).sort().pop() || today
    if (due > limit) continue
    // Leads that came in after today's sending window get their first mail on the next working day.
    const goes = step === 1 && windowOver(countryOf(o['Org ID'])) ? nextWorkingDay(today, st.holidays) : due < today ? today : due
    const id = `${o['Org ID']}-M${step}`
    if (have.has(id) || !master[o['Org ID']]) continue
    have.add(id)
    // Not searched yet (it arrived a moment ago): the next run drafts it, no alert needed.
    if (step === 1 && !contactsOf.has(o['Org ID']) && !/Hunter check/i.test(o['Stage Note'] || '')) continue
    const mail1 = mailById.get(`${o['Org ID']}-M1`)
    const d = buildDraft({ step, outreach: o, master: master[o['Org ID']], contacts: contactsOf.get(o['Org ID']) || [], mail1Subject: o['Mail 1 subject'] || mail1?.Subject, mail1 })
    if (d.error) { blocked.push(`${o['Org ID']} (${d.error})`); continue }
    if (d.gaps.length) blocked.push(`${id} needs ${d.gaps.join(', ')}`)
    const auto = !d.gaps.length && !needsApproval(step, st, today)
    // Same choice as when sending: Mail 1 uses the current channel, a follow-up the channel of its thread.
    const viaHello = step === 1 ? channelOf(st) === 'hello' : !o['Gmail thread ID']
    rows.push({
      'Mail ID': id, 'Org ID': o['Org ID'], Step: `Mail ${step}`, Sender: o.Owner, To: d.to, Cc: d.cc,
      Subject: d.subject, Body: viaHello ? signBody(d.body, helloSigner()) : d.body, Status: auto ? 'Approved' : 'Draft', 'Due date': goes,
      ...(auto ? { 'Approved by': 'Agent (auto)', 'Approved at': istStamp() } : {}),
      'Test mode': st.testMode ? 'Yes' : 'No', Error: d.gaps.length ? `Fill before approving: ${d.gaps.join(', ')}` : ''
    })
  }
  if (rows.length) await addRows('Mails', rows)
  if (blocked.length) {
    await raiseAlert({ id: `D-${mode}-${today}`, type: 'Failure', summary: `Drafts that need a person (fix them on the Approvals page): ${blocked.join('; ')}` })
  }
  const autoN = rows.filter((r) => r.Status === 'Approved').length
  return { count: rows.length, summary: `${rows.length} ${mode === 'mail1' ? 'Mail 1' : 'follow-up'} drafts (${autoN} approved automatically)`, note: blocked.join('; ') }
}
