// Tests the Hello sign-in against a made-up Hello server on this computer. Nothing leaves the machine.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hellotest-'))
const f = { access: 'A1', refresh: 'R1', n: 1, refreshes: 0, calls: 0, refuse: false, down: false, dead: false, company: '1', stuck: false, ttl: 3600 }
let base
const srv = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c
  const send = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (req.url === '/.well-known/oauth-protected-resource/connector/hello') return send({ resource: base + '/connector/hello', authorization_servers: [base + '/oauth/x'] })
  if (req.url === '/.well-known/oauth-authorization-server/oauth/x') return send({ authorization_endpoint: base + '/oauth/x/authorize', token_endpoint: base + '/oauth/x/token', registration_endpoint: base + '/oauth/x/register' })
  if (req.url === '/oauth/x/register') return send({ client_id: 'C1' }, 201)
  if (req.url === '/oauth/x/token') {
    const q = new URLSearchParams(b)
    if (f.down) return send({ error: 'temporarily_unavailable' }, 503)
    if (q.get('grant_type') === 'authorization_code') {
      if (q.get('code') !== 'GOOD' || crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url') !== f.challenge) return send({ error: 'invalid_grant' }, 400)
    } else {
      f.refreshes++
      if (f.refuse || q.get('refresh_token') !== f.refresh) return send({ error: 'invalid_grant' }, 400)
      f.n++; f.access = 'A' + f.n; f.refresh = 'R' + f.n
    }
    return send({ access_token: f.access, refresh_token: f.refresh, expires_in: f.ttl })
  }
  if (req.headers.authorization !== 'Bearer ' + f.access) return send({}, 401)
  f.calls++
  f.last = JSON.parse(b).params
  const a = f.last.arguments
  if (a.url.endsWith('/switch-account/') && !f.stuck) f.company = String(a.body.id)
  const out = a.url.endsWith('/get-agent-details') ? { status: 200, ok: true, data: { data: { get_agent_setting: { firstName: 'T', email: 't@example.com' }, get_all_accounts: [{ id: '1', name: 'One ' }, { id: '2', name: 'Two' }], get_current_account: { id: f.company } } } }
    : f.dead ? { status: 401, ok: false, data: {} } : { status: 200, ok: true, data: { success: true, data: { inboxes_list: [{ id: 1, name: 'P', email: 'p@example.com' }] } } }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } })}\n\n`)
})
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
base = `http://127.0.0.1:${srv.address().port}`
Object.assign(process.env, { DATA_DIR: dir, SESSION_SECRET: 'test-secret', HELLO_MCP_URL: base + '/connector/hello', VIASOCKET_ORG_ID: '0', VIASOCKET_PROJECT_ID: 'x', VIASOCKET_EMBED_SECRET: 'x' })
const h = await import('../server/hello-mcp.js')
const { update } = await import('../server/store.js')

let n = 0
const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name) }
const signIn = async () => { const s = await h.startSignIn('http://localhost/cb'); f.challenge = new URL(s.url).searchParams.get('code_challenge'); return s.state }
const file = () => fs.readFileSync(path.join(dir, 'state.json'), 'utf8')

try {
  await t('not connected at first', () => assert.rejects(h.helloInboxes(), /not connected/))
  await t('a wrong state is refused', async () => { const s = await signIn(); await assert.rejects(h.finishSignIn({ code: 'GOOD', state: s + 'x', cookieState: s + 'x' }), /no longer valid/) })
  await t('another browser cannot finish the sign-in', async () => { const s = await signIn(); await assert.rejects(h.finishSignIn({ code: 'GOOD', state: s, cookieState: 'other' }), /no longer valid/) })
  await t('sign-in works', async () => { const s = await signIn(); await h.finishSignIn({ code: 'GOOD', state: s, cookieState: s }); assert.equal(h.helloStatus().connected, true) })
  await t('the inbox list is read', async () => assert.equal((await h.helloInboxes())[0].email, 'p@example.com'))
  await t('tokens are encrypted and not in the status', () => { assert.ok(!/"A1"|"R1"/.test(file())); assert.equal(h.helloStatus().tokens, undefined) })
  await t('calls not on the list never leave the app', async () => { const c = f.calls; await assert.rejects(h.hello('DELETE', '/v2/mail-channel/5'), /may not call/); await assert.rejects(h.hello('POST', '/v2/inbox/'), /may not call/); assert.equal(f.calls, c) })
  await t('a company is picked, saved and checked', async () => {
    await h.pickCompany('2')
    assert.deepEqual([f.company, h.helloStatus().companyId], ['2', '2'])
    f.company = '1'
    assert.equal(h.companyOk((await h.helloAccount()).current), false)
    await h.renew()
    assert.equal(h.helloStatus().companyId, '2')
  })
  await t('an unknown company, or one Hello does not open, is refused', async () => {
    await assert.rejects(h.pickCompany('9'), /does not have/)
    f.stuck = true; await assert.rejects(h.pickCompany('2'), /stayed/); f.stuck = false
  })
  await t('an ended sign-in renews once for many calls', async () => {
    update((s) => { s.helloMcp.expiresAt = new Date(0).toISOString() })
    f.refreshes = 0
    await Promise.all([h.helloInboxes(), h.helloInboxes(), h.helloInboxes()])
    assert.equal(f.refreshes, 1)
  })
  await t('a refused token renews and the call goes through', async () => { f.access = 'gone'; f.refreshes = 0; await h.helloInboxes(); assert.equal(f.refreshes, 1) })
  await t('a network problem does not sign out', async () => { f.down = true; await assert.rejects(h.renew(), /503/); f.down = false; assert.equal(h.helloStatus().connected, true) })
  await t('a refused renewal asks for a new sign-in', async () => { f.refuse = true; await assert.rejects(h.renew(), /new sign-in/); assert.equal(h.helloStatus().needsSignIn, true); await assert.rejects(h.helloInboxes(), /new sign-in/); f.refuse = false })
  await t('signing in again repairs it', async () => { const s = await signIn(); await h.finishSignIn({ code: 'GOOD', state: s, cookieState: s }); assert.equal((await h.helloInboxes()).length, 1) })
  await t('a Hello logout is noticed', async () => { f.dead = true; await assert.rejects(h.helloInboxes(), /new sign-in/); assert.equal(h.helloStatus().needsSignIn, true) })
  await t('remove deletes the sign-in', () => { h.forget(); assert.ok(!file().includes('helloMcp')); assert.equal(h.helloStatus().saved, false) })
  console.log(`${n} checks passed`)
} finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }) }
