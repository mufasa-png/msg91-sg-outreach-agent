// MSG91 Hello through its own MCP server. The app signs in once (OAuth with PKCE) as a Hello agent and calls the API itself.
// The tokens are stored encrypted in DATA_DIR and never reach the browser, the logs or an error message.
// The MCP can call any Hello endpoint, so ALLOWED below is the full list of what this app may do with it.
import crypto from 'node:crypto'
import { getState, update, addAudit } from './store.js'
import { NotConnected } from './sheet.js'
import { retryRead, tempStatus } from './util.js'

const MCP_URL = process.env.HELLO_MCP_URL || 'https://mcp.docstar.io/connector/hello'
const API = 'https://api.phone91.com'
const PENDING_MS = 10 * 60_000
const EARLY_MS = 2 * 60_000 // renew this long before the end

const ALLOWED = [
  ['GET', /^\/v2\/inbox\/$/], // the inboxes this agent can use
  ['GET', /^\/inboxes\/\d+\/participants$/], // the agents of one inbox
  ['GET', /^\/get-agent-details$/], // whose account is connected, and its companies
  ['GET', /^\/v2\/mail-channel\/(\d+)?$/], // the list of mail tickets, or one ticket
  ['GET', /^\/mail-details\/(\d+)?$/], // the mails of one ticket
  ['POST', /^\/v2\/send\/$/], // send a mail or a reply
  ['PUT', /^\/v2\/mail-channel\/\d+$/], // assign a ticket
  ['POST', /^\/user\/switch-account\/$/] // opens another company of the same account, for this sign-in
]

// ---------- encryption at rest ----------
const key = () => Buffer.from(crypto.hkdfSync('sha256', process.env.SESSION_SECRET, 'sg-outreach', 'hello-mcp-tokens', 32))
export function seal(obj) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.')
}
export function open(text) {
  try {
    const [iv, tag, body] = String(text).split('.').map((x) => Buffer.from(x, 'base64url'))
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv, { authTagLength: 16 })
    d.setAuthTag(tag)
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'))
  } catch { return null } // another SESSION_SECRET: sign in again
}

// ---------- discovery ----------
const getJson = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' })
  if (!r.ok) throw new Error(`Hello sign-in details could not be read (${r.status})`)
  return r.json()
}
let metaCache
async function meta() {
  if (metaCache) return metaCache
  const base = new URL(MCP_URL)
  const prm = await getJson(`${base.origin}/.well-known/oauth-protected-resource${base.pathname}`)
  const as = new URL(prm.authorization_servers[0])
  const m = await getJson(`${as.origin}/.well-known/oauth-authorization-server${as.pathname}`)
  for (const u of [m.authorization_endpoint, m.token_endpoint, m.registration_endpoint]) {
    if (new URL(u).origin !== base.origin) throw new Error('Hello sign-in points to an unexpected site')
  }
  return (metaCache = { ...m, resource: prm.resource })
}

// ---------- sign-in ----------
const sha = (v) => crypto.createHash('sha256').update(v).digest('base64url')
const rnd = () => crypto.randomBytes(32).toString('base64url')

// Registers the app with Hello's sign-in (only when someone clicks Connect) and returns the page to send them to.
export async function startSignIn(redirectUri) {
  const m = await meta()
  const r = await fetch(m.registration_endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000), redirect: 'error',
    body: JSON.stringify({ client_name: 'MSG91 Singapore Outreach', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' })
  })
  const client = await r.json().catch(() => ({}))
  if (!r.ok || !client.client_id) throw new Error(`Hello did not accept this app (${r.status}${client.error ? ', ' + client.error : ''})`)
  const state = rnd()
  const verifier = rnd()
  update((s) => { s.helloPending = seal({ state: sha(state), verifier, redirectUri, clientId: client.client_id, clientSecret: client.client_secret, at: Date.now() }) })
  const url = new URL(m.authorization_endpoint)
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, state, code_challenge: sha(verifier), code_challenge_method: 'S256', resource: m.resource })) url.searchParams.set(k, v)
  return { url: url.href, state }
}

// `state` must match both the started sign-in and the cookie of the browser that started it.
export async function finishSignIn({ code, state, cookieState }) {
  const p = open(getState().helloPending)
  update((s) => { delete s.helloPending })
  if (!p || !code || !state || state !== cookieState || sha(state) !== p.state || Date.now() - p.at > PENDING_MS) throw new Error('This sign-in is no longer valid. Please click Connect again.')
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: p.redirectUri, code_verifier: p.verifier }, p)
  save(t, p, { connectedAt: new Date().toISOString() })
}

async function tokenCall(fields, client) {
  const m = await meta()
  const r = await fetch(m.token_endpoint, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, signal: AbortSignal.timeout(20_000), redirect: 'error',
    body: new URLSearchParams({ ...fields, client_id: client.clientId, ...(client.clientSecret ? { client_secret: client.clientSecret } : {}), resource: m.resource })
  })
  const t = await r.json().catch(() => ({}))
  if (!r.ok || !t.access_token) throw Object.assign(new Error(`Hello sign-in failed (${r.status}${t.error ? ', ' + t.error : ''})`), { refused: ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(t.error) })
  return t
}

function save(t, client, extra = {}) {
  const tokens = seal({ access: t.access_token, refresh: t.refresh_token || client.refresh, clientId: client.clientId, clientSecret: client.clientSecret })
  update((s) => {
    s.helloMcp = {
      ...(extra.connectedAt ? {} : s.helloMcp), ...extra, tokens, needsSignIn: false, canRenew: !!(t.refresh_token || client.refresh),
      renewedAt: new Date().toISOString(), expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null
    }
  })
  return t.access_token
}

function lost(why) {
  if (!getState().helloMcp || getState().helloMcp.needsSignIn) return
  update((s) => { s.helloMcp.needsSignIn = true })
  addAudit('app', `Hello sign-in stopped working: ${why}`)
}

export function helloStatus() {
  const { tokens, ...h } = getState().helloMcp || {}
  return { connected: !!tokens && !h.needsSignIn, saved: !!tokens, ...h }
}
export const forget = () => update((s) => { delete s.helloMcp; delete s.helloPending })

// One renewal at a time: a renewal token can usually be used only once.
let renewing
export function renew() {
  return (renewing ??= (async () => {
    const t = open(getState().helloMcp?.tokens)
    if (!t?.refresh) { lost('it ended and cannot be renewed'); throw new NotConnected('MSG91 Hello needs a new sign-in') }
    try {
      return save(await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh }, t), t)
    } catch (e) {
      if (!e.refused) throw e // a network problem is not a sign-out
      lost('the renewal was refused')
      throw new NotConnected('MSG91 Hello needs a new sign-in')
    }
  })().finally(() => { renewing = null }))
}

async function accessToken() {
  const h = getState().helloMcp
  if (!h?.tokens) throw new NotConnected('MSG91 Hello is not connected')
  if (h.needsSignIn) throw new NotConnected('MSG91 Hello needs a new sign-in')
  const t = open(h.tokens)
  if (!t) { lost('the saved sign-in could not be read'); throw new NotConnected('MSG91 Hello needs a new sign-in') }
  if (h.expiresAt && Date.parse(h.expiresAt) - EARLY_MS < Date.now() && t.refresh) return renew()
  return t.access
}

// ---------- calls ----------
function parseRpc(text) {
  const events = text.split(/\r?\n\r?\n/).map((ev) => ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')).filter(Boolean)
  for (const raw of events.length ? events : [text]) {
    try { const j = JSON.parse(raw); if (j.result || j.error) return j } catch {}
  }
  throw new Error('Hello gave an answer that could not be read')
}

async function callTool(name, args, retried = false) {
  const token = await accessToken()
  const r = await fetch(MCP_URL, {
    method: 'POST', signal: AbortSignal.timeout(45_000), redirect: 'error',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-06-18' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  })
  if (r.status === 401) { // refused before anything ran, so asking again is safe
    if (!retried) { await renew(); return callTool(name, args, true) }
    lost('Hello refused it')
    throw new NotConnected('MSG91 Hello needs a new sign-in')
  }
  if (!r.ok) throw Object.assign(new Error(`Hello answered ${r.status}`), { status: r.status })
  const j = parseRpc(await r.text())
  if (j.error) throw new Error(`Hello: ${j.error.message}`)
  const text = (j.result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')
  let out = j.result.structuredContent
  if (!out) { try { out = JSON.parse(text) } catch { throw new Error(`Hello: ${text.slice(0, 200) || 'empty answer'}`) } }
  if (j.result.isError) throw new Error(`Hello: ${text.slice(0, 200)}`)
  return out
}

const temporary = (e) => !(e instanceof NotConnected) && (e.name === 'TimeoutError' || (e instanceof TypeError && e.message === 'fetch failed') || tempStatus(Number(e.status)))

// Calls one allowed Hello endpoint and returns its data. Anything not on the list is refused here, before it leaves the app.
// Only reading is tried again after a temporary error. Sending is not: the first try may have gone through.
export async function hello(method, path, opts = {}) {
  return method === 'GET' ? retryRead(() => once(method, path, opts), temporary, [2_000, 8_000]) : once(method, path, opts)
}

async function once(method, path, { query, body } = {}) {
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) throw new Error(`This app may not call ${method} ${path} on Hello`)
  const out = method === 'GET'
    ? await callTool('call_any_read_api_of_hello', { url: API + path, headers: { 'HELLO-SESSION': '' }, ...(query ? { query } : {}) })
    : await callTool('call_any_api_of_hello', { method, url: API + path, headers: { 'HELLO-SESSION': '', 'content-type': 'application/json' }, query: query || {}, body: body || {} })
  if (out.status === 401) { lost('Hello says the session has ended'); throw new NotConnected('MSG91 Hello needs a new sign-in') }
  // refused = Hello clearly said no. Any other error (timeout, 5xx, unreadable answer) may have gone through.
  if (out.ok === false || out.data?.success === false) throw Object.assign(new Error(`Hello (${out.status}): ${out.data?.message || 'the request failed'}`), { refused: Number(out.status) < 500, status: Number(out.status) })
  return out.data
}

// One Hello account can belong to several MSG91 companies, and a sign-in is open in one of them at a time.
// The company picked here is saved. Hello may open another one later, so companyOk() is checked before the inboxes are used.
const REQUESTED = 'get_agent_setting,get_all_accounts,get_current_account'
const company = (c) => ({ id: String(c?.id || ''), name: String(c?.name || '').trim(), key: c?.uniqueName || '' })
export const companyOk = (current) => { const want = getState().helloMcp?.companyId; return !want || want === current.id }

export async function pickCompany(id) {
  const { companies } = await helloAccount()
  const c = companies.find((x) => x.id === String(id))
  if (!c) throw new Error('This Hello account does not have that company')
  await hello('POST', '/user/switch-account/', { body: { id: Number(c.id) } })
  const { current } = await helloAccount()
  if (current.id !== c.id) throw new Error(`Hello stayed in ${current.name}`)
  update((s) => { Object.assign(s.helloMcp, { companyId: c.id, companyName: c.name }) })
  return c
}

// Whose Hello account is signed in: { name, email, current, companies }.
export async function helloAccount() {
  const d = (await hello('GET', '/get-agent-details', { query: { requested: REQUESTED } }))?.data || {}
  const a = d.get_agent_setting || {}
  const name = [a.firstName, a.lastName].filter(Boolean).join(' ').trim()
  if (name && getState().helloMcp && getState().helloMcp.accountName !== name) update((s) => { s.helloMcp.accountName = name }) // signs the mails
  return { name, email: a.email || '', current: company(d.get_current_account), companies: (d.get_all_accounts || []).map(company) }
}

export async function helloInboxes() {
  const d = await hello('GET', '/v2/inbox/', { query: { agent_inboxes: 'true' } })
  return (d?.data?.inboxes_list || []).map((i) => ({ id: String(i.id), name: i.name, email: i.email }))
}
