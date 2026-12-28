// Runs on GitHub after Claude's research step: checks research/out/batch.json and sends it to the app.
// Env: APP_URL, RESEARCH_TOKEN, STARTED_AT, DRY_RUN ("true" = print only, write nothing).
import fs from 'node:fs'

const file = 'research/out/batch.json'
const PROGRESS = 'research/out/progress.json'
const progress = fs.existsSync(PROGRESS) ? JSON.parse(fs.readFileSync(PROGRESS, 'utf8')) : { found: 0, last: null, rounds: 0, notes: [] }
const save = (added, notes = '') => {
  Object.assign(progress, { found: progress.found + added, last: added, rounds: progress.rounds + 1 })
  if (notes) progress.notes.push(String(notes).slice(0, 1500))
  fs.writeFileSync(PROGRESS, JSON.stringify(progress))
  if (fs.existsSync(file)) fs.copyFileSync(file, `research/out/batch-${progress.rounds}.json`)
}
const summary = process.env.GITHUB_STEP_SUMMARY
const say = (line) => { console.log(line); if (summary) fs.appendFileSync(summary, line + '\n') }

if (!fs.existsSync(file)) {
  if (!progress.rounds) throw new Error('Research wrote no research/out/batch.json')
  say('This round wrote no batch. The leads of the earlier rounds are saved.') // not a failure: a later round only adds
  save(0)
  process.exit(0)
}
let batch
try { batch = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { throw new Error('batch.json is not valid JSON: ' + e.message) }
if (!Array.isArray(batch.leads)) throw new Error('batch.json has no "leads" list')

say(`## Research batch: ${batch.leads.length} rows`)
for (const l of batch.leads) say(`- **${l.fitTier}** · ${l.organisation} · ${l.type}`)
if (batch.notes) say(`\n${batch.notes}`)

if (process.env.DRY_RUN === 'true') {
  say('\nDry run: nothing was sent to the app.')
  save(0)
  process.exit(0)
}

const res = await fetch(`${process.env.APP_URL}/api/research/batch`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.RESEARCH_TOKEN}` },
  body: JSON.stringify({ leads: batch.leads, startedAt: process.env.STARTED_AT })
})
const out = await res.json().catch(() => ({}))
if (!res.ok) throw new Error(`App answered ${res.status}: ${out.error || 'no detail'}`)
say(`\n### Saved by the app: ${out.accepted.length} accepted, ${out.rejected.length} rejected`)
for (const a of out.accepted) say(`- ${a.id} ${a.organisation} (${a.tier}${a.owner ? ', ' + a.owner : ''})`)
save(out.accepted.filter((a) => a.tier !== 'Drop').length, batch.notes)
say(`\n**Found so far today: ${progress.found}**`)
for (const r of out.rejected) say(`- Rejected: ${r.organisation}: ${r.why.join(', ')}`)
