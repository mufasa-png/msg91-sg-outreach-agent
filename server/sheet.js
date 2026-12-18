// The Google Sheet is the database. Every read and write goes through viaSocket's Google Sheets actions.
import { viasocket, vsUser } from './viasocket.js'
import { getState, update, addAudit } from './store.js'

// Numeric tab ids of the Singapore sheet (viaSocket's sheet_id is the tab's sheetId).
export const TAB_IDS = {
  'Partner Master': '0',
  Outreach: '1027173225',
  Mails: '171022266',
  Contacts: '2063318801',
  Alerts: '932642030',
  Runs: '457922973'
}

const spreadsheetId = () => {
  const id = process.env.SPREADSHEET_ID
  if (!id) throw new Error('SPREADSHEET_ID is not set')
  return id
}

// The script id for Google Sheets. On a fresh server the saved connection is adopted from viaSocket.
async function sheetsScript() {
  const saved = getState().connections['google-sheets']
  if (saved?.scriptId) return saved.scriptId
  const sid = await vsUser().serviceIdFor('google-sheets')
  const found = (await vsUser().listConnections()).find((c) => String(c.service_id) === String(sid) && !c.isExpired)
  if (!found) throw new Error('Google Sheets is not connected')
  const scriptId = (await vsUser().findEnabled('google-sheets')) ?? (await vsUser().enable('google-sheets', found.id)).scriptId
  update((st) => { st.connections['google-sheets'] = { authId: String(found.id), scriptId, connectedAt: new Date().toISOString() } })
  addAudit('app', 'Found existing Google Sheets connection')
  return scriptId
}

// All data rows of a tab as objects keyed by header, each with _rowNumber. An empty tab gives [].
export async function readRows(tab) {
  try {
    const r = await viasocket.runAction(await sheetsScript(), 'List_Rows_in_Sheet',
      { spreadSheet_id: spreadsheetId(), sheet_id: TAB_IDS[tab], column_key: true }, { version: 'v32' })
    return r.data || []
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
  if (r.success === false) throw new Error(r.message || 'Add_Multiple_Rows failed')
  return r.appendedRows ?? rows.length
}
