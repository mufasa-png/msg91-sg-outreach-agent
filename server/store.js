// Small server-side store for the app's own settings and viaSocket connection ids.
// It lives in DATA_DIR (gitignored). auth_ids and script_ids are secrets: never send them to the browser.
import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = process.env.DATA_DIR || path.resolve('data')
const FILE = path.join(DATA_DIR, 'state.json')

export const OWNERS = [
  { key: 'shristi', name: 'Shristi Singh Thakur', short: 'Shristi', testInbox: 'shristi@viasocket.com' },
  { key: 'divyansh', name: 'Divyansh Jain', short: 'Divyansh', testInbox: 'mufasa@viasocket.com' },
  { key: 'aditi', name: 'Aditi Sharma', short: 'Aditi', testInbox: 'aditisharma@viasocket.com' }
]

const DEFAULTS = {
  connections: {}, // slug -> { authId, scriptId, connectedAt }
  picks: {
    msg91: { inboxId: null, inboxLabel: null, assignees: {} }, // owner key -> { id, label }
    gmail: { email: null }, // the connected account's address, read after connecting
    'google-sheets': { spreadsheetId: null, spreadsheetLabel: null }
  },
  settings: {
    testMode: true,
    testInboxes: Object.fromEntries(OWNERS.map((o) => [o.key, o.testInbox])),
    countriesOn: ['sg'], // the switches in Settings, Countries
    researchPerDay: 20, // all countries together; each gets an equal share (countries.js)
    researchDays: ['Mon', 'Tue', 'Wed'],
    firstMailDays: ['Mon', 'Tue', 'Wed'],
    followUpGapDays: 2, // every 2nd day; Sat/Sun move to Mon
    sendWindowSGT: '14:00-16:00',
    approvalCutoffIST: '11:15',
    mail1ApprovalUntil: '2027-01-10', // Mail 1 needs a person's approval up to this date (first live week); follow-ups never do
    mailChannel: 'gmail', // 'gmail' or 'hello': where Mail 1 goes out; follow-ups stay on their Mail 1's channel
    gmailSignName: '', // who signs mails sent from Gmail; real sending waits until it is set
    gmailSignTitle: '', // the line under the name; empty = "Partnerships, MSG91"
    gmailDailySendCap: 20, // low at first to protect the mailbox's reputation
    dailySendCap: 80, // 20 new leads a day plus follow-ups
    apolloCreditsPerDay: 70, // up to 3 reveals per org for 20 orgs, plus the senior loop-ins
    apolloCreditsPerWeek: 240,
    pauseAllSending: false,
    autoRun: false, // the Embarko schedules do nothing until this is turned on
    researchOn: false, // research is on hold; the 08:45 "no batch" alert only fires when this is on
    mailFormat: 'html', // 'html' turns [text](url) into links; 'text' sends plain text [VERIFY on first test send]
    holidays: [] // YYYY-MM-DD dates with no sending
  },
  unrecorded: {}, // Mail ID -> a mail that was sent but not yet written to the sheet
  audit: [] // { at, who, what }
}

function read() {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    // 2026-12-19: caps raised from 25/70 to 35/100 (Mail 1 now goes to up to 3 people). Saved old defaults move up.
    // 2026-12-19: 20 leads a day. Saved old defaults (25/70, 35/100) move up to 70/240.
    if ([25, 35].includes(s.settings?.apolloCreditsPerDay) && [70, 100].includes(s.settings?.apolloCreditsPerWeek)) Object.assign(s.settings, { apolloCreditsPerDay: 70, apolloCreditsPerWeek: 240 })
    if (s.settings && !s.settings.mail1ApprovalUntil) s.settings.mail1ApprovalUntil = '2027-01-10'
    if (s.settings?.researchPerDay === 10) s.settings.researchPerDay = 20 // 20 a day since 2026-12-19; the old default was still saved
    return {
      ...DEFAULTS,
      ...s,
      picks: { ...DEFAULTS.picks, ...s.picks },
      settings: { ...DEFAULTS.settings, ...s.settings }
    }
  } catch {
    return structuredClone(DEFAULTS)
  }
}

function write(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const tmp = FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
  fs.renameSync(tmp, FILE)
}

export function getState() {
  return read()
}

export function update(fn) {
  const state = read()
  fn(state)
  write(state)
  return state
}

export function addAudit(who, what) {
  update((s) => {
    s.audit.unshift({ at: new Date().toISOString(), who, what })
    s.audit = s.audit.slice(0, 500)
  })
}
