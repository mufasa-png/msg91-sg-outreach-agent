// The Google Sheet is the database. Every read and write goes through viaSocket's Google Sheets actions.
import { viasocket, vsUser } from './viasocket.js'
import { getState, update, addAudit } from './store.js'
import { retryRead, tempStatus, groupBy, pacer } from './util.js'
import { country } from './context.js'
import { COUNTRIES, countriesOn, countryByKey, countryOf } from './countries.js'

// Numeric tab ids (viaSocket's sheet_id is the tab's sheetId). Partner Master and Outreach are one tab per country
// (countries.js; the first country's are here); every other tab is shared, and the Org ID says whose row it is.
export const TAB_IDS = {
  'Partner Master': '0',
  Outreach: '1027173225',
  Mails: '171022266',
  Contacts: '2063318801',
  Alerts: '932642030',
  Runs: '457922973',
  Meetings: '640338121'
}

export const OWN_TABS = ['Partner Master', 'Outreach']
// A place is one real tab: 'Outreach' for the first country, 'uk:Outreach' for another.
const placeOf = (tab, c) => (c === COUNTRIES[0] || !OWN_TABS.includes(tab) ? tab : `${c.key}:${tab}`)
function tabId(place) {
  const [, key, tab] = place.match(/^(?:(\w+):)?(.+)$/)
  const id = key ? countryByKey(key)?.tabs?.[tab] : TAB_IDS[tab]
  if (!id) throw new Error(`The sheet has no ${tab} tab for ${countryByKey(key)?.name || key} yet`)
  return id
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

// Google allows 60 reads a minute for the whole app. Writing a row makes viaSocket read the sheet a few times too, so a job
// that changed many rows quickly ran into that limit. Jobs now wait for room; pages do not wait, but are counted.
const COST = { read: 1, add: 4, change: 4 }
const take = process.env.RETRY_SCALE === '0' ? async () => {} : pacer({ budget: 45 })
const room = (what) => take(COST[what], !!country())
const quotaHit = (e) => /quota exceeded/i.test(e.message) || Number(e.status) === 429 || Number(e.body?.errorMsg?.status) === 429

// viaSocket passes Google's limit on as status 400 with 429 inside.
const temporary = (e) => e.name === 'TimeoutError' || e.status === null || tempStatus(Number(e.status)) || tempStatus(Number(e.body?.errorMsg?.status))

// All data rows of a tab as objects keyed by header, each with _rowNumber. An empty tab gives [].
// Rows of a second country's own tab get 'uk:12' as _rowNumber, so updateRow writes to the right tab.
export const readRows = (tab, c = COUNTRIES[0]) => readPlace(placeOf(tab, c))
async function readPlace(place) {
  const key = place.includes(':') ? place.split(':')[0] : ''
  try {
    const script = await sheetsScript()
    await room('read')
    const r = await retryRead(() => viasocket.runAction(script, 'List_Rows_in_Sheet',
      { spreadSheet_id: spreadsheetId(), sheet_id: tabId(place), column_key: true }, { version: 'v32' }), temporary, [5_000, 20_000, 40_000])
    const list = Array.isArray(r) ? r : r?.data || []
    return key ? list.map((x) => ({ ...x, _rowNumber: `${key}:${x._rowNumber}` })) : list
  } catch (e) {
    if (/Only headers are present/i.test(e.message) || e.body?.data?.length === 0) return []
    throw e
  }
}

// Appends rows (objects keyed by header name) below the last row of a tab.
export async function addRows(tab, rows) {
  if (!rows.length) return 0
  const places = groupBy(rows, (x) => placeOf(tab, countryOf(x['Org ID'])))
  let n = 0
  for (const [place, list] of places) n += await addTo(place, list)
  return n
}
async function addTo(place, rows) {
  await room('add')
  const r = await viasocket.runAction(await sheetsScript(), 'Add_Multiple_Rows',
    { spreadSheet_Id: spreadsheetId(), sheet_id: tabId(place), use_json_rows: true, rows_json: JSON.stringify(rows) },
    { version: 'v16' })
  invalidate(place)
  if (r.success === false) throw new Error(r.message || 'Add_Multiple_Rows failed')
  return r.appendedRows ?? rows.length
}

// Writes some columns of one row (by its _rowNumber). Empty values are skipped by the action, so cells are never cleared.
// raw=false lets Sheets read TRUE/FALSE as checkbox values.
export async function updateRow(tab, rowNumber, fields, { raw = true } = {}) {
  // The action names columns with spaces and apostrophes as underscores ("Approved by" -> "Approved_by", "Email Id's" -> "Email_Id_s").
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k.replace(/[ ']/g, '_'), String(v)]))
  if (!Object.keys(clean).length) return
  const [, key, number] = String(rowNumber).match(/^(?:(\w+):)?(\d+)$/)
  const place = key ? `${key}:${tab}` : tab
  const script = await sheetsScript()
  await room('change')
  await retryRead(() => viasocket.runAction(script, 'Update_Spreadsheet_Row', {
    spreadsheet_Id: spreadsheetId(), grid_Id: tabId(place), record: Number(number), column_key: true,
    valueInputOption: raw ? 'RAW' : 'USER_ENTERED', column_selected: Object.keys(clean), column_name: clean
  }, { version: 'v27' }), quotaHit, [20_000, 40_000, 60_000], 150_000)
  // The saved copy gets the same change, so the page shows it at once; the next view still reads the sheet again.
  const saved = cache.get(place)
  version.set(place, ver(place) + 1)
  const row = saved?.rows.find((x) => String(x._rowNumber) === String(rowNumber))
  if (row) { Object.assign(row, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== ''))); saved.at = Math.min(saved.at, Date.now() - 60_000) } else cache.delete(place)
}

// ---------- cache ----------
// Pages show the saved copy at once and refresh it in the background, so they do not wait for Google.
// Jobs use fresh(): always a new read, because they act on what they see.
const cache = new Map() // place -> { rows, at }
const reading = new Map() // place -> { v, p }: two readers of the same tab share one read
const version = new Map() // place -> number of writes: a read that began before a write is never saved
const SHOW_OLD_MS = 15 * 60_000 // older than this, a page waits for a new read
const ver = (place) => version.get(place) || 0

function load(place) {
  const v = ver(place)
  const busy = reading.get(place)
  if (busy?.v === v) return busy.p
  const p = readPlace(place).then((r) => {
    if (ver(place) === v) cache.set(place, { rows: r, at: Date.now() })
    return r
  }).finally(() => { if (reading.get(place)?.p === p) reading.delete(place) })
  reading.set(place, { v, p })
  return p
}
async function cached(place, maxAgeMs) {
  const hit = cache.get(place)
  const age = hit ? Date.now() - hit.at : Infinity
  if (maxAgeMs && age < maxAgeMs) return hit.rows
  if (maxAgeMs && age < SHOW_OLD_MS) { load(place).catch((e) => console.error('refresh failed:', place, e.message)); return hit.rows }
  return load(place)
}

// A tab's rows. On a country's page: only that country's. In a job: those of every country that is on.
export async function rows(tab, maxAgeMs = 60_000) {
  const here = country()
  const list = here ? [here] : countriesOn()
  if (OWN_TABS.includes(tab)) return (await Promise.all(list.filter((c) => c.tabs).map((c) => cached(placeOf(tab, c), maxAgeMs)))).flat()
  if (tab === 'Runs') return cached(tab, maxAgeMs) // the log and the Apollo credits are shared
  if (here && !here.tabs) return [] // nothing can be there yet: no read needed
  const all = await cached(tab, maxAgeMs)
  return all.filter((r) => list.includes(countryOf(r['Org ID'])))
}
export const fresh = (tab) => rows(tab, 0)
export const invalidate = (...places) => (places.length ? places : [...new Set([...cache.keys(), ...reading.keys()])]).forEach((p) => { version.set(p, ver(p) + 1); cache.delete(p) })

// Reads the tabs the pages need ahead of time, so opening a bot is instant. Does nothing while the saved copy is recent.
export function warm() {
  const places = [...countriesOn().flatMap((c) => OWN_TABS.map((t) => placeOf(t, c))), 'Mails', 'Alerts', 'Meetings', 'Contacts', 'Runs']
  for (const p of places) cached(p, 5 * 60_000).catch((e) => console.error('warm failed:', p, e.message))
}
