#!/usr/bin/env node
/** Keep asking while a verdict is not PASS or REJECT. The owner supplies ask-job.mjs. */
import { pollMs } from './inbox-monitor.mjs'
import { verdictSettled } from './dynamo-retry.mjs'

let ask = async () => null
try {
  const mod = await import('./ask-job.mjs')
  if (typeof mod.default === 'function') ask = mod.default
} catch {
  process.stderr.write('No ask-job.mjs. The retry loop stays up and does not call Dynamo.\n')
}

async function tick() {
  let verdict = null
  try {
    verdict = await ask()
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), error: err instanceof Error ? err.message : 'retry failed' })}\n`)
    return
  }
  const recommendation = verdict && verdict.recommendation
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), settled: recommendation ? verdictSettled(recommendation) : false })}\n`)
}

const every = pollMs(process.env.POLL_MS)
setInterval(() => { tick().catch(() => {}) }, every)
tick().catch(() => {})
