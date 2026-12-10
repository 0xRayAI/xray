#!/usr/bin/env node
/** Keep the inbox poll running. A claimed job with no reply is still work. */
import { pollMs, watchInbox } from './inbox-monitor.mjs'

const url = process.env.JOBS_URL
if (!url) {
  process.stderr.write('Set JOBS_URL to https://<account>.near.page/jobs\n')
  process.exit(1)
}

let onJob = async () => {}
try {
  const mod = await import('./on-job.mjs')
  if (typeof mod.default === 'function') onJob = mod.default
} catch (err) {
  process.stderr.write(`on-job.mjs did not load (${err && err.message}). The poll stays up and does not claim.\n`)
}

async function tick() {
  const status = await watchInbox({
    jobs: async () => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`jobs ${res.status}`)
      return res.json()
    },
    onJob,
  })
  process.stdout.write(`${JSON.stringify(status)}\n`)
}

const every = pollMs(process.env.POLL_MS)
// One pass at a time. A near call can take longer than the interval, and two passes
// at once would sign with the same key and nonce.
async function loop() {
  try {
    await tick()
  } catch (err) {
    const message = err instanceof Error ? err.message : 'poll failed'
    process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), taken: 0, error: message })}\n`)
  }
  setTimeout(loop, every)
}
loop()
