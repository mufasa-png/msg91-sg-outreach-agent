// One-time: creates "MSG91 Partner Pipeline" with the approved tabs and columns
// through viaSocket's Google Sheets actions. Run: node --env-file=.env scripts/setup-sheet.js
// Refuses to run when SPREADSHEET_ID is already set, so it never makes a second sheet.
import fs from 'node:fs'
import { viasocket } from '../server/viasocket.js'
import { getState } from '../server/store.js'
import { TABS, LISTS, LEGEND } from '../server/sheet-schema.js'

if (process.env.SPREADSHEET_ID) {
  console.error('SPREADSHEET_ID is already set; not creating another sheet.')
  process.exit(1)
}
const conn = getState().connections['google-sheets']
if (!conn) throw new Error('Google Sheets is not connected.')
const run = (key, version, input) => viasocket.runAction(conn.scriptId, key, input, { version })
const log = (m) => console.log('✓', m)

const created = await run('Create_a_Spreadsheet', 'v6', { spreadsheet_title: 'MSG91 Partner Pipeline' })
const id = created.spreadsheetId || created.spreadsheet_id || created.id || created.data?.spreadsheetId
if (!id) throw new Error('No spreadsheet id in: ' + JSON.stringify(Object.keys(created)))
fs.appendFileSync('.env', `SPREADSHEET_ID=${id}\n`)
log('spreadsheet created and its id saved to .env')

const write = (tab, range, rows) =>
  run('Batch_Update_Cell_Values', 'v6', {
    spreadSheet_id: id,
    sheet_id: tab,
    value_input_option: 'USER_ENTERED',
    updates: { range: `'${tab}'!${range}`, values: JSON.stringify(rows), major_dimension: 'ROWS' }
  })

// The first tab exists already: rename it to Partner Master and write its headers.
const [first, ...rest] = TABS
await run('Update_Sheet_Name', 'v3', { spreadsheet_id: id, sheet_id: '0', new_sheet_name: first.name })
await write(first.name, 'A1', [first.columns])
log(first.name)

for (const tab of rest) {
  await run('Create_Subsheet', 'v6', { spreadsheet_Id: id, sheet_title: tab.name })
  await write(tab.name, 'A1', [tab.columns])
  log(tab.name)
}

await run('Create_Subsheet', 'v6', { spreadsheet_Id: id, sheet_title: 'Lists' })
const names = Object.keys(LISTS)
const depth = Math.max(...names.map((n) => LISTS[n].length))
const listRows = [names, ...Array.from({ length: depth }, (_, i) => names.map((n) => LISTS[n][i] ?? ''))]
await write('Lists', 'A1', listRows)
log('Lists')

await run('Create_Subsheet', 'v6', { spreadsheet_Id: id, sheet_title: 'Legend' })
await write('Legend', 'A1', LEGEND.map((line) => [line]))
log('Legend')

const tabs = await run('List_Spreadsheet_Tabs', 'v5', { spreadSheet_id: id })
console.log('Tabs now:', (tabs.sheets || []).map((s) => s.properties?.title).join(', '))
console.log('URL: https://docs.google.com/spreadsheets/d/' + id)
