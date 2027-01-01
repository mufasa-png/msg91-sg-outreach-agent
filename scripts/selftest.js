// Offline checks of the agent logic. No network, no sheet, no sends.
// Run: VIASOCKET_ORG_ID=0 VIASOCKET_PROJECT_ID=x VIASOCKET_EMBED_SECRET=x node scripts/selftest.js (dummy ids; nothing calls viaSocket)
import assert from "node:assert/strict"
import { followUpDate, nextWorkingDay, orgName, istNow, firstName } from '../server/util.js'
import { scoreTitle, personName } from '../server/contacts.js'
import { buildDraft, unfilled, needsApproval } from '../server/drafts.js'
import { classify, returnDate } from '../server/replies.js'
import { matchBooking, EVENT_NAME } from '../server/meetings.js'
import { toHtml, outgoing } from '../server/send.js'
import { emails } from '../mail-templates/msg91_outreach_templates.js'

let n = 0
const ok = (name, fn) => { fn(); n++; console.log('ok', name) }

ok('every 2nd day, weekend moves to Monday', () => {
  assert.equal(followUpDate('2027-01-04', 2), '2027-01-06') // Mon -> Wed
  assert.equal(followUpDate('2027-01-06', 2), '2027-01-08') // Wed -> Fri
  assert.equal(followUpDate('2027-01-08', 2), '2027-01-11') // Fri -> Sun -> Mon
  assert.equal(followUpDate('2027-01-07', 2), '2027-01-11') // Thu -> Sat -> Mon
  assert.equal(nextWorkingDay('2027-01-08'), '2027-01-11')
  assert.equal(followUpDate('2027-01-04', 2, ['2027-01-06']), '2027-01-07')
})
ok('India time', () => assert.equal(istNow(Date.parse('2026-12-21T00:30:00Z')).hm, '06:00'))
ok('org name drops the short form', () => assert.equal(orgName('Enterprise Singapore (EnterpriseSG)'), 'Enterprise Singapore'))
ok('titles: programme owners beat marketing', () => {
  assert.ok(scoreTitle('Head of Partnerships') > scoreTitle('Programme Manager'))
  assert.ok(scoreTitle('Startup Programme Manager', 'Singapore') > scoreTitle('Startup Programme Manager', 'London'))
  assert.equal(scoreTitle('Marketing Manager'), -1)
  assert.ok(scoreTitle('Partnerships and Marketing Lead') > 0)
})

const master = { Organisation: 'Example Hub (EH)', 'Target audience': 'early-stage deep-tech founders', 'Programme detail': 'its 12-week Launchpad cohort that opened in October 2026.' }
const contacts = [
  { Role: 'To', Name: 'Alex Tan', Email: 'alex@example.sg', 'Email status': 'verified' },
  { Role: 'Cc', Name: 'Bea Lim', Email: 'bea@example.sg', 'Email status': 'verified' },
  { Role: 'Senior Cc', Name: 'Chen Wei', Email: 'chen@example.sg', 'Email status': 'verified' },
  { Role: 'Cc', Name: 'Old', Email: 'old@example.sg', 'Email status': 'bounced' }
]
ok('Mail 1 fills every placeholder and keeps the template', () => {
  const d = buildDraft({ step: 1, outreach: { Owner: 'Aditi' }, master, contacts })
  assert.deepEqual(d.gaps, [])
  assert.equal(d.subject, 'MSG91 Startup Program for Example Hub startups')
  assert.match(d.body, /^Hi Alex,\n\nI came across Example Hub's work supporting early-stage deep-tech founders, particularly its 12-week Launchpad cohort that opened in October 2026\.\n/)
  assert.match(d.body, /Best regards,\nAditi Sharma\nPartnerships, MSG91$/)
  assert.equal(d.to, 'alex@example.sg')
  assert.equal(d.cc, 'bea@example.sg')
})
ok('follow-ups reply in thread; senior Cc joins at Mail 4', () => {
  const d2 = buildDraft({ step: 2, outreach: { Owner: 'Shristi' }, master, contacts, mail1Subject: 'MSG91 Startup Program for Example Hub startups' })
  assert.equal(d2.subject, 'Re: MSG91 Startup Program for Example Hub startups')
  assert.equal(d2.cc, 'bea@example.sg')
  const d4 = buildDraft({ step: 4, outreach: { Owner: 'Divyansh' }, master, contacts, mail1Subject: 'S' })
  assert.deepEqual(d4.gaps, [])
  assert.equal(d4.cc, 'bea@example.sg, chen@example.sg')
  assert.match(d4.body, /^Hi Alex and Example Hub team,/)
  assert.match(d4.body, /handles startup partnerships or founder benefits/)
})
ok('a public inbox with no name leaves [First Name] for a person to fill', () => {
  const d = buildDraft({ step: 1, outreach: { Owner: 'Aditi' }, master, contacts: [{ Role: 'To', Name: '', Email: 'hello@example.sg' }] })
  assert.deepEqual(d.gaps, ['[First Name]'])
})
ok('people are greeted by their whole given name', () => {
  for (const [name, hi] of [['Alex Example', 'Alex'], ['Lala Lala Sample', 'Lala Lala'], ['Testa Demo Sample', 'Testa Demo'], ['Sam Demo Test Example', 'Sam'], ['Demo-Lee Sample', 'Demo-Lee'],
    ['QZ Sample', 'QZ'], ['Testa M', 'Testa'], ['Anna van Dijk', 'Anna'], ['Ali bin Ahmad', 'Ali'], ['Mary J. Tan', 'Mary'], ['  Sam  ', 'Sam'], ['', ''], [undefined, '']]) assert.equal(firstName(name), hi, name)
  // Apollo says which words are the given name.
  for (const [first, last, hi] of [['Lala Lala', 'Sample', 'Lala Lala'], ['Sarah', 'Smith Jones', 'Sarah'], ['Mary J.', 'Tan', 'Mary'], ['Mary Jane', '', 'Mary Jane'], ['Sam', 'Lee', 'Sam']]) assert.equal(firstName(personName({ first_name: first, last_name: last })), hi, first + last)
})
ok('follow-ups greet people as Mail 1 did', () => {
  const draft = (step, to, mail1) => buildDraft({ step, outreach: { Owner: 'Aditi' }, master, contacts: [{ Role: 'To', ...to }], mail1Subject: 'S', mail1 })
  const jo = { Name: 'Josephine Tan', Email: 'jo@example.sg' }
  assert.match(draft(2, jo, { To: 'Jo@example.sg', Body: 'Hi Jo,\n\nText' }).body, /^Hi Jo,\n/)
  assert.match(draft(4, jo, { To: 'jo@example.sg', Body: 'Hi Jo,\n\nText' }).body, /^Hi Jo and Example Hub team,\n/)
  assert.match(draft(2, jo, { To: 'left@example.sg', Body: 'Hi Sam,\n\nText' }).body, /^Hi Josephine,\n/) // another person now
  assert.match(draft(2, jo, { To: 'jo@example.sg', Body: 'Hi [First Name],\n\nText' }).body, /^Hi Josephine,\n/)
  assert.match(draft(2, jo).body, /^Hi Josephine,\n/)
  const inbox = { Name: '', Email: 'hello@example.sg' }
  for (const step of [2, 3, 4, 5]) {
    const d = draft(step, inbox, { To: 'hello@example.sg', Body: 'Hi Example Hub team,\n\nText' })
    assert.deepEqual(d.gaps, []); assert.match(d.body, /^Hi Example Hub team,\n/)
  }
})
ok('mail links are written out in full and clickable', () => {
  for (const [k, m] of Object.entries(emails)) assert.doesNotMatch(m.body, /\]\(https?:/, k)
  assert.equal(toHtml('Pick here:\nhttps://c.com/x\n\nSee https://a.b/?q=1&r=2.'), '<p>Pick here:<br><a href="https://c.com/x">https://c.com/x</a></p><p>See <a href="https://a.b/?q=1&amp;r=2">https://a.b/?q=1&amp;r=2</a>.</p>')
})
ok('out-of-office notes are recognised, with the right return date', () => {
  const t = (text) => classify({ from: 'a@x.sg', subject: 'Hello', text })
  for (const x of ['I am ooo till 4th Jan. In case of urgent inquiries, please email\nbea@x.sg', 'I am on vacation.', 'Away until Monday', 'Auto-response: thanks']) assert.equal(t(x), 'Out of office', x)
  for (const x of ['I am back on Monday, let us talk', 'Sooo keen, call me', 'Tuesday 5 Jan works']) assert.equal(t(x), 'Reply', x)
  const d = (x) => returnDate(x, '2026-12-23')
  assert.equal(d('I am ooo till 4th Jan.'), '2027-01-05')
  assert.equal(d('out from Dec 23 to January 4, 2027'), '2027-01-05')
  assert.equal(d('away 23 Dec to 4 Jan'), '2027-01-05')
  assert.equal(d('on leave'), '2026-12-30')
  assert.equal(d('since 31 Feb'), '2026-12-30')
})
ok('links are not placeholders', () => assert.deepEqual(unfilled('see [here](https://x.y) and [Name]'), ['[Name]']))
ok('reply sorting', () => {
  assert.equal(classify({ from: 'mailer-daemon@googlemail.com', subject: 'Delivery Status Notification (Failure)', text: '' }), 'Bounce')
  assert.equal(classify({ from: 'a@x.sg', subject: 'Automatic reply: MSG91', text: 'I am out of office until 5 January' }), 'Out of office')
  assert.equal(classify({ from: 'a@x.sg', subject: 'Re: MSG91', text: 'Not interested, thanks.' }), 'Unsubscribe')
  assert.equal(classify({ from: 'a@x.sg', subject: 'Re: MSG91', text: 'Please reach out to jo@x.sg who handles this.' }), 'Referral')
  assert.equal(classify({ from: 'a@x.sg', subject: 'Re: MSG91', text: 'Sounds good, Tuesday works.' }), 'Reply')
  assert.equal(returnDate('back on 5 January 2027', '2026-12-28'), '2027-01-06')
  assert.equal(returnDate('away for a bit', '2026-12-28'), '2027-01-04')
})
ok('HTML links and test-mode rewrite', () => {
  assert.equal(toHtml('Hi A,\n\nYou can [pick a time](https://c.com/x).\nThanks'), '<p>Hi A,</p><p>You can <a href="https://c.com/x">pick a time</a>.<br>Thanks</p>')
  const st = { testMode: true, mailFormat: 'html', testInboxes: { aditi: 'aditisharma@viasocket.com' } }
  const o = outgoing({ Sender: 'Aditi', To: 'alex@example.sg', Cc: 'bea@example.sg', Body: 'Hi' }, st)
  assert.equal(o.to, 'aditisharma@viasocket.com')
  assert.equal(o.cc, '')
  assert.match(o.content, /TEST: would go to alex@example.sg, Cc: bea@example.sg/)
})
ok('CXOs fit Mail 1; 3 people means To + 2 Cc', () => {
  for (const title of ['CEO', 'Chief Operating Officer', 'Co-Founder', 'Managing Partner', 'Executive Director']) assert.ok(scoreTitle(title) > 0, title)
  const three = [
    { Role: 'To', Name: 'Alex Tan', Email: 'alex@example.sg', 'Email status': 'verified' },
    { Role: 'Cc', Name: 'Bea Lim', Email: 'bea@example.sg', 'Email status': 'verified' },
    { Role: 'Cc', Name: 'Cara Ng', Email: 'cara@example.sg', 'Email status': 'verified' },
    { Role: 'Senior Cc', Name: 'Dan Ho', Email: 'dan@example.sg', 'Email status': 'verified' }
  ]
  assert.equal(buildDraft({ step: 1, outreach: { Owner: 'Aditi' }, master, contacts: three }).cc, 'bea@example.sg, cara@example.sg')
  assert.equal(buildDraft({ step: 3, outreach: { Owner: 'Aditi' }, master, contacts: three, mail1Subject: 'S' }).cc, 'bea@example.sg, cara@example.sg')
  assert.equal(buildDraft({ step: 5, outreach: { Owner: 'Aditi' }, master, contacts: three, mail1Subject: 'S' }).cc, 'bea@example.sg, cara@example.sg, dan@example.sg')
})
ok('Calendly bookings match Singapore leads', () => {
  const data = {
    contacts: [{ 'Org ID': 'S001', Email: 'alex@acme.sg' }, { 'Org ID': 'S002', Email: 'info@beta.org.sg' }],
    master: [{ 'Org ID': 'S003', Website: 'https://www.gamma.sg/startups', Organisation: 'Gamma Hub (Accelerator)' }],
    alerts: [{ 'Org ID': 'S004', From: 'founder@gmail.com' }]
  }
  assert.deepEqual(matchBooking({ email: 'Alex@acme.sg' }, data), { orgId: 'S001', by: 'Contact email' })
  assert.equal(matchBooking({ email: 'zoe@gamma.sg' }, data).orgId, 'S003')
  assert.equal(matchBooking({ email: 'sam@beta.org.sg' }, data).by, 'Contact domain')
  assert.equal(matchBooking({ email: 'founder@gmail.com' }, data).by, 'Email of an earlier reply')
  assert.equal(matchBooking({ email: 'x@gmail.com', questions_and_answers: [{ answer: 'We are Gamma Hub' }] }, data).orgId, 'S003')
  assert.equal(matchBooking({ email: 'someone@gmail.com' }, data), null)
  assert.ok(EVENT_NAME.test('MSG91 For Startups | Discovery Call'))
  assert.ok(!EVENT_NAME.test('30 Minute Meeting'))
})
ok('Only Mail 1 needs approval, and only until the set date', () => {
  const st = { mail1ApprovalUntil: '2027-01-10' }
  assert.equal(needsApproval(1, st, '2027-01-08'), true)
  assert.equal(needsApproval(1, st, '2027-01-10'), true)
  assert.equal(needsApproval(1, st, '2027-01-11'), false)
  for (const step of [2, 3, 4, 5]) assert.equal(needsApproval(step, st, '2027-01-05'), false)
  assert.equal(needsApproval(1, { mail1ApprovalUntil: '' }, '2027-01-05'), false)
})
console.log(`\n${n} checks passed`)
