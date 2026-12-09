/** Poll one mailbox. A failed tick is recorded. The process stays up. */

export const DEFAULT_POLL_MS = 120000
export const MIN_POLL_MS = 15000

export function pollMs(raw) {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < MIN_POLL_MS) return DEFAULT_POLL_MS
  return value
}

export function jobNeedsWork(job) {
  if (!job || typeof job.status !== 'string') return false
  if (job.status === 'posted') return true
  if (job.status === 'claimed' && !job.result) return true
  return job.status === 'submitted' && job.escrow_id === 0
}

export async function watchInbox({ jobs, onJob, now = () => new Date().toISOString() }) {
  const status = { at: '', taken: 0, error: '' }
  try {
    const rows = await jobs()
    let taken = 0
    for (const job of Array.isArray(rows) ? rows : []) {
      if (!jobNeedsWork(job)) continue
      await onJob(job)
      taken += 1
    }
    status.at = now()
    status.taken = taken
  } catch (err) {
    status.at = now()
    status.error = err instanceof Error ? err.message.slice(0, 160) : 'poll failed'
  }
  return status
}
