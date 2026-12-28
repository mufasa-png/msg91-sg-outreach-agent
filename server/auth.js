// The shared login, used only when LOGIN=on is set in the server's env vars. The password hash and the session secret
// come from env vars only.
import crypto from 'node:crypto'

export const loginOn = () => process.env.LOGIN === 'on'
const COOKIE = 'sg_session'
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function checkPassword(password) {
  const stored = process.env.APP_PASSWORD_HASH || ''
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const test = crypto.scryptSync(String(password), salt, 64)
  const want = Buffer.from(hash, 'hex')
  return want.length === test.length && crypto.timingSafeEqual(want, test)
}

function sign(value) {
  const mac = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('hex')
  return `${value}.${mac}`
}

function verify(signed) {
  if (!signed) return null
  const i = signed.lastIndexOf('.')
  const value = signed.slice(0, i)
  const good = sign(value)
  if (good.length !== signed.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(signed))) return null
  const [, exp] = value.split(':')
  return Number(exp) > Date.now() ? value : null
}

export function setSession(res) {
  const value = `ok:${Date.now() + MAX_AGE_MS}`
  res.cookie(COOKIE, sign(value), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS
  })
}

export function clearSession(res) {
  res.clearCookie(COOKIE)
}

export function requireLogin(req, res, next) {
  if (!loginOn() || verify(req.cookies?.[COOKIE])) return next()
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Please log in.' })
  res.redirect('/login')
}
