// Slice 7: the jobs, the "Run now" buttons and the routes Embarko's schedules call.
// Nothing runs on its own until "Automatic runs" is turned on in Settings.
import crypto from 'node:crypto'
import { findContacts } from './contacts.js'
import { makeDrafts } from './drafts.js'
import { sendDue, rollUnapproved } from './send.js'
import { checkReplies } from './replies.js'
import { checkMeetings } from './meetings.js'
import { logRun, startResearch } from './research.js'
import { raiseAlert } from './alerts.js'
import { NotConnected, fresh } from './sheet.js'
import { getState, addAudit } from './store.js'
import { istNow, todayIST } from './util.js'
import { countriesOn, windowNow } from './countries.js'

export const JOBS = {
  contacts: { label: 'Find contacts (Apollo)', type: 'Contacts', fn: () => findContacts() },
  mail1: { label: 'Make Mail 1 drafts', type: 'Drafts', fn: () => makeDrafts({ mode: 'mail1' }) },
  followups: { label: 'Make follow-up drafts', type: 'Drafts', fn: () => makeDrafts({ mode: 'followups' }) },
  send: { label: 'Send approved mails now', type: 'Send', lock: 'send', fn: () => sendDue({ max: 3, force: true }) },
  sendWindow: { label: 'Send approved mails', type: 'Send', hidden: true, lock: 'send', fn: (o) => sendDue({ ...o, max: 3 }) },
  replies: { label: 'Check replies', type: 'Replies', fn: () => checkReplies() },
  meetings: { label: 'Check meetings booked (Calendly)', type: 'Meetings', fn: () => checkMeetings() },
  roll: { label: 'Move unapproved drafts to the next working day', type: 'Drafts', fn: (o) => rollUnapproved(o) }
}

const running = new Set()
const lastNote = new Map() // job -> the last thing it noted, so the same note is not logged every 15 minutes

// Right after a research batch is saved: contacts, then Mail 1 drafts. What does not fit in one go is done by the 15-minute schedule.
export async function afterResearch() {
  if (!getState().settings.autoRun) return []
  return [await runJob('contacts'), await runJob('mail1')]
}

// Runs one job: logs it in Runs and the Run log when it did something or failed. A missing connection is a quiet skip.
export async function runJob(name, who = 'schedule', options) {
  const job = JOBS[name]
  const lock = job.lock || name // the button and the schedule never send at the same time
  if (running.has(lock)) return { summary: `${job.label}: already running` }
  running.add(lock)
  const startedAt = Date.now()
  try {
    const out = await job.fn(options)
    const news = out.note && lastNote.get(name) !== todayIST() + out.note
    if (out.note) lastNote.set(name, todayIST() + out.note)
    if (out.count || out.credits || news || who !== 'schedule') {
      addAudit(who, `${job.label}: ${out.summary}${out.note ? ` (${out.note})` : ''}`)
      if (out.count || out.credits) await logRun({ type: job.type, startedAt, ok: true, count: out.count, credits: out.credits ?? '', error: out.note || '' })
    }
    return out
  } catch (e) {
    if (e instanceof NotConnected) {
      if (who !== 'schedule') addAudit(who, `${job.label}: skipped, ${e.message}`)
      return { count: 0, summary: `Skipped: ${e.message}`, skip: true }
    }
    console.error(name, 'failed:', e)
    addAudit(who, `${job.label} FAILED: ${e.message}`)
    await logRun({ type: job.type, startedAt, ok: false, error: e.message }).catch(() => {})
    await raiseAlert({ id: `F-${name}-${todayIST()}`, type: 'Failure', summary: `${job.label} failed: ${e.message}` }).catch(() => {})
    return { count: 0, summary: `Failed: ${e.message}`, failed: true }
  } finally {
    running.delete(lock)
  }
}

// Embarko calls these with "Bearer <CRON_SECRET>". Times are India time (see embarko.json).
function cronAuth(req, res, next) {
  const want = process.env.CRON_SECRET
  const got = (req.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const ok = want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))
  if (!ok) return res.sendStatus(401)
  next()
}

const TASKS = {
  // every 15 min, 06:00-17:45 Mon-Fri: start the research, then contacts for new leads and their Mail 1 drafts
  '/tasks/morning': async () => {
    const { hm, dow } = istNow()
    await startResearch()
    const out = [await runJob('contacts'), await runJob('mail1')]
    // 08:45 Mon-Wed: no research batch yet today
    if (getState().settings.researchOn && dow >= 1 && dow <= 3 && hm >= '08:45' && hm < '09:00') {
      const ran = (await fresh('Runs')).some((r) => r.Type === 'Research' && String(r.Started).startsWith(todayIST()))
      if (!ran) await raiseAlert({ id: `RES-${todayIST()}`, type: 'Failure', summary: 'No research batch arrived by 08:45. GitHub may still start it late: its leads then get contacts and drafts as soon as they arrive. Otherwise run it by hand on GitHub.' })
    }
    return out
  },
  // every 5 min, 11:00-17:55 Mon-Fri: send for each country whose window is open (countries.js), then move its unapproved drafts on
  '/tasks/send': async () => {
    const at = (state) => countriesOn().filter((c) => windowNow(c) === state)
    const [open, after] = [at('open'), at('after')]
    const out = []
    if (open.length) out.push(await runJob('sendWindow', 'schedule', { countries: open }))
    if (after.length) out.push(await runJob('roll', 'schedule', { countries: after }))
    return out.length ? out : [{ summary: 'Outside the send window' }]
  },
  // 16:00 Mon-Fri: follow-up drafts for the next working day
  '/tasks/afternoon': async () => [await runJob('followups')],
  // every 15 min, always: replies
  '/tasks/replies': async () => [await runJob('replies'), await runJob('meetings')]
}

export function mountTasks(app) {
  for (const [path, fn] of Object.entries(TASKS)) {
    app.get(path, cronAuth, async (req, res) => {
      if (!getState().settings.autoRun) return res.send('Automatic runs are off (Settings).')
      try {
        const out = await fn()
        res.send(out.map((o) => o.summary).join(' | '))
      } catch (e) {
        console.error(path, e)
        res.status(500).send(e.message)
      }
    })
  }
}
