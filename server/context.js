// What the current page request is about: which country it is in, and who is using the app.
import { AsyncLocalStorage } from 'node:async_hooks'
import { COUNTRIES, countryByKey } from './countries.js'

export const WHO = ['Shristi', 'Divyansh', 'Aditi', 'Manager']
const WHO_COOKIE = 'pb_who'
const store = new AsyncLocalStorage()

export const country = () => store.getStore()?.country || null
export const who = () => store.getStore()?.who || ''
// A path inside the current country: at('/leads') -> /sg/leads
export const at = (path) => (country() ? `/${country().key}${path === '/' ? '' : path}` : path)

export function setWho(res, name) {
  if (WHO.includes(name)) res.cookie(WHO_COOKIE, name, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 180 * 864e5 })
}

// The pages that belong to one country. Their old addresses (/leads) still work and open Singapore.
const COUNTRY_PAGES = /^\/(leads|approvals|meetings|alerts)(\/|$)/
const PREFIX = new RegExp(`^/(${COUNTRIES.map((c) => c.key).join('|')})(?=/|\\?|$)`)

export function requestContext(req, res, next) {
  const saved = WHO.includes(req.cookies?.[WHO_COOKIE]) ? req.cookies[WHO_COOKIE] : ''
  // Every button used to send a name. Now the saved name is used, unless the page asked for one.
  if (req.method === 'POST' && req.body && !Array.isArray(req.body)) {
    if (!WHO.includes(req.body.who)) req.body.who = saved
    else if (!saved) setWho(res, req.body.who)
  }
  if (COUNTRY_PAGES.test(req.path)) return res.redirect(307, `/${COUNTRIES[0].key}${req.url}`)
  const found = req.url.match(PREFIX)
  const current = found ? countryByKey(found[1]) : null
  if (current) {
    const rest = req.url.slice(found[0].length)
    req.url = rest.startsWith('/') ? rest : '/' + rest
    // Only the country pages live under a country; /sg/settings is not a page.
    if (req.path !== '/' && !COUNTRY_PAGES.test(req.path)) return res.redirect(`/${current.key}`)
  }
  store.run({ country: current, who: saved }, next)
}

// Same-site path of the page the request came from.
export function cameFrom(req, fallback = '/') {
  try { const u = new URL(req.get('referer')); return '/' + (u.pathname + u.search).replace(/^\/+/, '') } catch { return fallback }
}
