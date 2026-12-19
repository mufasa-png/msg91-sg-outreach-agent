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
    'google-sheets': { spreadsheetId: null, spreadsheetLabel: null }
  },
  settings: {
    testMode: true,
    testInboxes: Object.fromEntries(OWNERS.map((o) => [o.key, o.testInbox])),
    researchPerDay: 10,
    researchDays: ['Mon', 'Tue', 'Wed'],
    firstMailDays: ['Mon', 'Tue', 'Wed'],
    followUpGapDays: 2, // every 2nd day; Sat/Sun move to Mon
    sendWindowSGT: '14:00-16:00',
    approvalCutoffIST: '11:15',
    dailySendCap: 50,
    apolloCreditsPerDay: 35, // up to 3 reveals per org for 10 orgs, plus the senior loop-ins
    apolloCreditsPerWeek: 100,
    pauseAllSending: false,
    autoRun: false, // the Embarko schedules do nothing until this is turned on
    researchOn: false, // research is on hold; the 07:30 "no batch" alert only fires when this is on
    mailFormat: 'html', // 'html' turns [text](url) into links; 'text' sends plain text [VERIFY on first test send]
    holidays: [] // YYYY-MM-DD dates with no sending
  },
  audit: [] // { at, who, what }
}

function read() {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    // 2026-12-19: caps raised from 25/70 to 35/100 (Mail 1 now goes to up to 3 people). Saved old defaults move up.
    if (s.settings?.apolloCreditsPerDay === 25 && s.settings?.apolloCreditsPerWeek === 70) Object.assign(s.settings, { apolloCreditsPerDay: 35, apolloCreditsPerWeek: 100 })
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
