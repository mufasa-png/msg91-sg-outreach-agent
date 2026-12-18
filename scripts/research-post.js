// Runs on GitHub after Claude's research step: checks research/out/batch.json and sends it to the app.
// Env: APP_URL, RESEARCH_TOKEN, STARTED_AT, DRY_RUN ("true" = print only, write nothing).
import fs from 'node:fs'

const file = 'research/out/batch.json'
const summary = process.env.GITHUB_STEP_SUMMARY
const say = (line) => { console.log(line); if (summary) fs.appendFileSync(summary, line + '\n') }

if (!fs.existsSync(file)) throw new Error('Research wrote no research/out/batch.json')
let batch
try { batch = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { throw new Error('batch.json is not valid JSON: ' + e.message) }
if (!Array.isArray(batch.leads)) throw new Error('batch.json has no "leads" list')

say(`## Research batch: ${batch.leads.length} rows`)
for (const l of batch.leads) say(`- **${l.fitTier}** · ${l.organisation} · ${l.type}`)
if (batch.notes) say(`\n${batch.notes}`)

if (process.env.DRY_RUN === 'true') {
  say('\nDry run: nothing was sent to the app.')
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
for (const r of out.rejected) say(`- Rejected: ${r.organisation}: ${r.why.join(', ')}`)
