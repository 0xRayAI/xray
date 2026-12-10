import assert from 'node:assert/strict'
import test from 'node:test'
import { keepPass, keepReport, receiptStillOpen, replayPass, verdictSettled } from './dynamo-retry.mjs'
import { jobNeedsWork, pollMs, watchInbox } from './inbox-monitor.mjs'

test('a pass is replayed and a reject is finished', () => {
  assert.equal(keepReport(1, 'first scan'), 'first scan')
  assert.equal(keepReport(1, 'second scan'), 'first scan')
  assert.equal(replayPass(1), undefined)
  keepPass(1, { recommendation: 'PASS' })
  assert.equal(replayPass(1).recommendation, 'PASS')
  assert.equal(receiptStillOpen(1), false)
  assert.equal(verdictSettled('PASS'), true)
  assert.equal(verdictSettled('REJECT'), true)
  assert.equal(verdictSettled('NEEDS_REVISION'), false)
})

test('the poll stays up when the inbox call throws', async () => {
  assert.equal(pollMs('5000'), 120000)
  assert.equal(pollMs('60000'), 60000)
  const status = await watchInbox({
    jobs: async () => { throw new Error('rpc down') },
    onJob: async () => { throw new Error('should not run') },
  })
  assert.equal(status.taken, 0)
  assert.match(status.error, /rpc down/)
  assert.equal(jobNeedsWork({ status: 'posted', escrow_id: 0 }), true)
  assert.equal(jobNeedsWork({ status: 'claimed', result: null, escrow_id: 0 }), true)
  assert.equal(jobNeedsWork({ status: 'submitted', escrow_id: 0 }), true)
  assert.equal(jobNeedsWork({ status: 'accepted', escrow_id: 0 }), false)
})
