// The Google Sheet is the database. Every read and write goes through viaSocket's Google Sheets actions.
import { viasocket, vsUser } from './viasocket.js'
import { getState, update, addAudit } from './store.js'
import { retryRead, tempStatus } from './util.js'

// Numeric tab ids of the Singapore sheet (viaSocket's sheet_id is the tab's sheetId).
export const TAB_IDS = {
  'Partner Master': '0',
  Outreach: '1027173225',
  Mails: '171022266',
  Contacts: '2063318801',
  Alerts: '932642030',
  Runs: '457922973',
  Meetings: '640338121'
}

const spreadsheetId = () => {
  const id = process.env.SPREADSHEET_ID
  if (!id) throw new Error('SPREADSHEET_ID is not set')
  return id
}

const LABELS = { 'google-sheets': 'Google Sheets', msg91: 'MSG91 Hello', gmail: 'Gmail', apollo: 'Apollo', calendly: 'Calendly' }

// The script id for an app. On a fresh server a connection made earlier for this app's viaSocket user is adopted.
// Throws "<App> is not connected" when there is none, which jobs report as a skip.
export async function scriptFor(slug) {
  const saved = getState().connections[slug]
  if (saved?.scriptId) return saved.scriptId
  const sid = await vsUser().serviceIdFor(slug)
  const found = (await vsUser().listConnections()).find((c) => String(c.service_id) === String(sid) && !c.isExpired)
  if (!found) throw new NotConnected(`${LABELS[slug] || slug} is not connected`)
  const scriptId = (await vsUser().findEnabled(slug)) ?? (await vsUser().enable(slug, found.id)).scriptId
  update((st) => { st.connections[slug] = { authId: String(found.id), scriptId, connectedAt: new Date().toISOString() } })
  addAudit('app', `Found existing ${LABELS[slug] || slug} connection`)
  return scriptId
}
export class NotConnected extends Error {}
const sheetsScript = () => scriptFor('google-sheets')

// Runs an action of a connected app with its pinned version.
export async function run(slug, action, version, input) {
  return viasocket.runAction(await scriptFor(slug), action, input, { version })
}

// Google allows a limited number of reads a minute; viaSocket passes that on as status 400 with 429 inside.
const temporary = (e) => e.name === 'TimeoutError' || e.status === null || tempStatus(Number(e.status)) || tempStatus(Number(e.body?.errorMsg?.status))

// All data rows of a tab as objects keyed by header, each with _rowNumber. An empty tab gives [].
export async function readRows(tab) {
  try {
    const script = await sheetsScript()
    const r = await retryRead(() => viasocket.runAction(script, 'List_Rows_in_Sheet',
      { spreadSheet_id: spreadsheetId(), sheet_id: TAB_IDS[tab], column_key: true }, { version: 'v32' }), temporary, [5_000, 20_000, 40_000])
    return Array.isArray(r) ? r : r?.data || []
  } catch (e) {
    if (/Only headers are present/i.test(e.message) || e.body?.data?.length === 0) return []
    throw e
  }
}

// Appends rows (objects keyed by header name) below the last row of a tab.
export async function addRows(tab, rows) {
  if (!rows.length) return 0
  const r = await viasocket.runAction(await sheetsScript(), 'Add_Multiple_Rows',
    { spreadSheet_Id: spreadsheetId(), sheet_id: TAB_IDS[tab], use_json_rows: true, rows_json: JSON.stringify(rows) },
    { version: 'v16' })
  invalidate(tab)
  if (r.success === false) throw new Error(r.message || 'Add_Multiple_Rows failed')
  return r.appendedRows ?? rows.length
}

// Writes some columns of one row (by its _rowNumber). Empty values are skipped by the action, so cells are never cleared.
// raw=false lets Sheets read TRUE/FALSE as checkbox values.
export async function updateRow(tab, rowNumber, fields, { raw = true } = {}) {
  // The action names columns with spaces and apostrophes as underscores ("Approved by" -> "Approved_by", "Email Id's" -> "Email_Id_s").
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k.replace(/[ ']/g, '_'), String(v)]))
  if (!Object.keys(clean).length) return
  await viasocket.runAction(await sheetsScript(), 'Update_Spreadsheet_Row', {
    spreadsheet_Id: spreadsheetId(), grid_Id: TAB_IDS[tab], record: Number(rowNumber), column_key: true,
    valueInputOption: raw ? 'RAW' : 'USER_ENTERED', column_selected: Object.keys(clean), column_name: clean
  }, { version: 'v27' })
  invalidate(tab)
}

// Short-lived cache so pages and jobs do not read the same tab many times a minute.
const cache = new Map()
export async function rows(tab, maxAgeMs = 60_000) {
  const hit = cache.get(tab)
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.rows
  const r = await readRows(tab)
  cache.set(tab, { rows: r, at: Date.now() })
  return r
}
export const fresh = (tab) => rows(tab, 0)
export const invalidate = (...tabs) => (tabs.length ? tabs.forEach((t) => cache.delete(t)) : cache.clear())
