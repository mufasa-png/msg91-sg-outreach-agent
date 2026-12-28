// First step of a daily run on GitHub: may this run do today's research? GitHub starts timed jobs up to 7 hours late, so the
// workflow asks several times from the evening before. A run that comes a little early waits until 05:45 India time, one that
// comes much too early stops (a later one takes over). Writes SKIP=1 when there is nothing to do.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export const START = 5 * 60 + 45
const EARLIEST = 3 * 60 + 30 // from here waiting is worth it
const LATEST = 18 * 60 // after this it is an early start for tomorrow

// Minutes to wait, or a reason to stop. `at` is a UTC time in ms.
export function decide(at) {
  const d = new Date(at + 5.5 * 3600_000)
  const now = d.getUTCHours() * 60 + d.getUTCMinutes()
  if (now >= LATEST || now < EARLIEST) return { stop: 'too early for the next research day' }
  if (d.getUTCDay() < 1 || d.getUTCDay() > 3) return { stop: 'research runs Monday to Wednesday' }
  return { wait: Math.max(0, START - now) }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { stop, wait } = decide(Date.now())
  console.log(stop ? `Nothing to do: ${stop}.` : wait ? `Early: waiting ${wait} minutes, until 05:45 India time.` : 'Starting now.')
  if (stop) fs.appendFileSync(process.env.GITHUB_ENV, 'SKIP=1\n')
  else if (wait) await new Promise((r) => setTimeout(r, wait * 60_000))
}
