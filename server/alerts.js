// Alerts tab: one row per thing a person must look at. Alert IDs make repeats harmless.
import { fresh, addRows } from './sheet.js'
import { istStamp } from './util.js'

export async function raiseAlert({ id, orgId = '', type, from = '', summary, helloLink = '' }) {
  const existing = await fresh('Alerts')
  if (existing.some((a) => a['Alert ID'] === id)) return false
  await addRows('Alerts', [{
    'Alert ID': id, 'Org ID': orgId, Type: type, From: from,
    Summary: String(summary).slice(0, 1500), 'Hello link': helloLink, 'Received at': istStamp()
  }])
  return true
}
