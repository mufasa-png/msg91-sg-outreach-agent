// Writes research/out/prompt.md for one round, and says how many leads are still needed (NEED; 0 = no more rounds).
// The count is what the app accepted, not what the research says it found. Usage: node scripts/research-prompt.js <round>
// Env: APP_URL, RESEARCH_TOKEN, GITHUB_ENV, DAILY ("true" = a daily run), COUNT (a run by hand), DRY_RUN.
import fs from 'node:fs'

const round = Number(process.argv[2] || 1)
const { APP_URL, RESEARCH_TOKEN, GITHUB_ENV, DAILY, COUNT, DRY_RUN } = process.env
const setEnv = (k, v) => fs.appendFileSync(GITHUB_ENV, `${k}=${v}\n`)
const stop = (why) => { console.log(why); setEnv('NEED', 0); process.exit(0) }
const PROGRESS = 'research/out/progress.json'
fs.mkdirSync('research/out', { recursive: true })

const before = fs.existsSync(PROGRESS) ? JSON.parse(fs.readFileSync(PROGRESS, 'utf8')) : { found: 0, last: null, notes: [] }
if (round > 1 && !before.last) stop('The last round added no new lead, so there are no more rounds.')
if (round > 1 && DRY_RUN === 'true') stop('Dry run: one round only.')

let known
for (let i = 0; ; i++) {
  try {
    const r = await fetch(`${APP_URL}/api/research/known`, { headers: { authorization: `Bearer ${RESEARCH_TOKEN}` }, signal: AbortSignal.timeout(60_000) })
    if (!r.ok) throw new Error(`the app answered ${r.status}`)
    known = await r.json()
    break
  } catch (e) {
    if (i >= 3) throw new Error(`Could not read the known organisations: ${e.message}`)
    await new Promise((r) => setTimeout(r, 20_000 * Number(process.env.RETRY_SCALE ?? 1)))
  }
}
fs.writeFileSync('research/known.json', JSON.stringify(known))
if (round === 1 && DAILY === 'true') {
  if (known.on === false) stop('Daily research is off in Settings.')
  if (known.foundToday > 0) stop(`Today's research already ran (${known.foundToday} organisations).`)
}

const want = DAILY === 'true' ? known.want || 20 : Number(COUNT || 20)
if (!Number.isInteger(want) || want < 1 || want > 20) throw new Error('count must be 1 to 20')
const need = want - before.found
if (need <= 0) stop(`Done: ${before.found} of ${want} leads found.`)

const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' })
let prompt = fs.readFileSync('research/PROMPT.md', 'utf8').replaceAll('{{COUNT}}', need).replaceAll('{{TODAY}}', today)
if (round > 1) {
  prompt += `\n## This is round ${round}\nEarlier rounds today found ${before.found} of the ${want} organisations needed. They are already in research/known.json. Find ${need} more. Do not repeat the same searches: use other angles, organisation types and sources from the playbook. Notes of the earlier rounds (information only):\n${before.notes.map((n) => `- ${n}`).join('\n')}\n`
}
fs.rmSync('research/out/batch.json', { force: true }) // an old round's file must never be sent twice
fs.writeFileSync('research/out/prompt.md', prompt)
setEnv('NEED', need)
console.log(`Round ${round}: ${need} more organisations needed (${before.found} of ${want} so far, ${known.count} known).`)
