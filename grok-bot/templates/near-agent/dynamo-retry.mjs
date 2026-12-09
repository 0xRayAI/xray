/** One job id is one payment. The first scan is kept. A pass is replayed. */

export const RECEIPT_WAIT_MS = 3 * 60 * 1000

const slots = new Map()

export function clearReceiptSlots() {
  slots.clear()
}

export function keepReport(jobId, report, now = Date.now()) {
  const slot = slots.get(jobId)
  if (slot) return slot.report
  slots.set(jobId, { report, started: now })
  return report
}

export function replayPass(jobId) {
  return slots.get(jobId)?.pass
}

export function keepPass(jobId, pass) {
  const slot = slots.get(jobId)
  if (!slot) return
  slot.pass = pass
}

export function receiptStillOpen(jobId, now = Date.now()) {
  const slot = slots.get(jobId)
  if (!slot || slot.pass) return false
  return now - slot.started < RECEIPT_WAIT_MS
}

/** PASS and REJECT are finished. NEEDS_REVISION is asked again. A reject is not asked into a pass. */
export function verdictSettled(verdict) {
  return verdict === 'PASS' || verdict === 'REJECT'
}
