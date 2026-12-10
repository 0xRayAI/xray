/** Poll one mailbox. A failed tick is recorded. The process stays up. */

export const DEFAULT_POLL_MS = 120000
export const MIN_POLL_MS = 15000

export function pollMs(raw) {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < MIN_POLL_MS) return DEFAULT_POLL_MS
  return value
}

function nsOf(raw) {
  try {
    return BigInt(String(raw ?? '0'))
  } catch {
    return 0n
  }
}

/** A posted job past expires_at, or a claimed job past claim_deadline, is the buyer's refund. Claiming it would fail on chain and spend gas every pass. */
export function jobNeedsWork(job, nowNs = BigInt(Date.now()) * 1000000n) {
  if (!job || typeof job.status !== 'string') return false
  if (job.status === 'posted') {
    const expires = nsOf(job.expires_at)
    return expires === 0n || nowNs <= expires
  }
  if (job.status === 'claimed' && !job.result) {
    const deadline = nsOf(job.claim_deadline)
    return deadline === 0n || nowNs <= deadline
  }
  return job.status === 'submitted' && Number(job.escrow_id) === 0
}

export async function watchInbox({ jobs, onJob, now = () => new Date().toISOString() }) {
  const status = { at: '', taken: 0, error: '' }
  try {
    const rows = await jobs()
    let taken = 0
    const failed = []
    // One failed job is recorded. The rest of the inbox still runs.
    for (const job of Array.isArray(rows) ? rows : []) {
      if (!jobNeedsWork(job)) continue
      try {
        await onJob(job)
        taken += 1
      } catch (err) {
        failed.push(err instanceof Error ? err.message : 'job failed')
      }
    }
    status.at = now()
    status.taken = taken
    if (failed.length) status.error = failed.join('; ').slice(0, 160)
  } catch (err) {
    status.at = now()
    status.error = err instanceof Error ? err.message.slice(0, 160) : 'poll failed'
  }
  return status
}
