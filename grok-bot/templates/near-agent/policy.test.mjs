import assert from 'node:assert/strict'
import test from 'node:test'
import { keepPass, keepReport, receiptStillOpen, replayPass, verdictSettled } from './dynamo-retry.mjs'
import { jobNeedsWork, pollMs, watchInbox } from './inbox-monitor.mjs'
import { makeOnJob, findDoJob } from './on-job.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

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

test('an expired job is left for the refund and not claimed again', () => {
  const now = 2000n
  assert.equal(jobNeedsWork({ status: 'posted', expires_at: '1000', escrow_id: 0 }, now), false)
  assert.equal(jobNeedsWork({ status: 'posted', expires_at: '3000', escrow_id: 0 }, now), true)
  assert.equal(jobNeedsWork({ status: 'claimed', claim_deadline: '1000', result: null, escrow_id: 0 }, now), false)
  assert.equal(jobNeedsWork({ status: 'claimed', claim_deadline: '3000', result: null, escrow_id: 0 }, now), true)
})

test('one failed job is recorded and the next job still runs', async () => {
  const seen = []
  const status = await watchInbox({
    jobs: async () => [{ id: 1, status: 'submitted', escrow_id: 0 }, { id: 2, status: 'submitted', escrow_id: 0 }],
    onJob: async (job) => {
      seen.push(job.id)
      if (job.id === 1) throw new Error('withdraw job 1: no storage')
    },
  })
  assert.deepEqual(seen, [1, 2])
  assert.equal(status.taken, 1)
  assert.match(status.error, /no storage/)
})

function fakeRun(codes = {}) {
  const calls = []
  const run = async (argv, io) => {
    calls.push(argv)
    const code = codes[argv[0]] ?? 0
    if (code === 0) io.stdout.write(`Mailbox: shop.testnet tx TX${argv[0]}\n`)
    else io.stderr.write(codes[`${argv[0]}Err`] || `${argv[0]} failed\n`)
    return code
  }
  return { run, calls }
}

function shopEnv(dir) {
  return {
    MAILBOX: 'shop.testnet',
    NEAR_SIGNER: 'shop.testnet',
    NEAR_KEY_FILE: '/k/shop.json',
    JUDGE_SIGNER: 'judge.testnet',
    JUDGE_KEY_FILE: '/k/judge.json',
    RECEIPT: 'dir.testnet',
    RESULT_DIR: dir,
  }
}

test('a posted job is claimed, worked, proved, submitted and withdrawn in one pass', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run, calls } = fakeRun()
  const onJob = makeOnJob({ env: shopEnv(dir), run, work: async () => 'ok. Dynamo PASS. Citation ab.' })
  await onJob({ id: 4, status: 'posted', escrow_id: 0 })
  assert.deepEqual(calls.map((argv) => argv[0]), ['claim', 'prove', 'submit', 'withdraw'])
  const prove = calls[1]
  assert.equal(prove[prove.indexOf('--signer') + 1], 'judge.testnet')
  assert.equal(prove[prove.indexOf('--receipt') + 1], 'dir.testnet')
})

test('a claimed job with no worker throws instead of stalling quietly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run } = fakeRun()
  const onJob = makeOnJob({ env: shopEnv(dir), run })
  await assert.rejects(onJob({ id: 5, status: 'claimed', result: null, escrow_id: 0 }), /no do-job.mjs/)
})

test('a retry after a stored proof keeps the same text and goes on to submit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  let asked = 0
  const work = async () => { asked += 1; return `line ${asked}. Dynamo PASS. Citation ab.` }
  const first = fakeRun({ submit: 1 })
  await assert.rejects(makeOnJob({ env: shopEnv(dir), run: first.run, work })({ id: 6, status: 'claimed', escrow_id: 0 }), /submit job 6/)
  const second = fakeRun({ prove: 1, proveErr: 'Smart contract panicked: job proof exists\n' })
  await makeOnJob({ env: shopEnv(dir), run: second.run, work })({ id: 6, status: 'claimed', escrow_id: 0 })
  assert.equal(asked, 1)
  const submit = second.calls.find((argv) => argv[0] === 'submit')
  assert.equal(submit[submit.indexOf('--result') + 1], 'line 1. Dynamo PASS. Citation ab.')
})

test('a failed withdraw throws so the watcher logs it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run } = fakeRun({ withdraw: 1, withdrawErr: 'payee x.testnet has no USDC storage\n' })
  await assert.rejects(makeOnJob({ env: shopEnv(dir), run })({ id: 7, status: 'submitted', escrow_id: 0 }), /no USDC storage/)
})

test('a proposal is stored on the registry and the cited line is submitted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const calls = []
  const run = async (argv, io) => {
    calls.push(argv)
    if (argv[0] === 'prove') io.stdout.write(`Proof: shop job 8 tx TXprove\nResult: ${JSON.stringify('p.\n\nDynamo PASS. Citation ab.')}\n`)
    else io.stdout.write(`Mailbox: shop tx TX${argv[0]}\n`)
    return 0
  }
  const env = { ...shopEnv(dir), RECEIPT: 'registry.0xrayai.near' }
  await makeOnJob({ env, run, work: async () => ({ proposal: 'p.', verdict: 'PASS' }) })({ id: 8, status: 'claimed', escrow_id: 0 })
  assert.deepEqual(calls.map((argv) => argv[0]), ['prove', 'submit', 'withdraw'])
  assert.equal(calls[0][calls[0].indexOf('--proposal') + 1], 'p.')
  const submit = calls[1]
  assert.equal(submit[submit.indexOf('--result') + 1], 'p.\n\nDynamo PASS. Citation ab.')
})

test('a posted job the worker refuses is never claimed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run, calls } = fakeRun()
  const work = async () => { throw new Error('not a job this agent runs') }
  await assert.rejects(makeOnJob({ env: shopEnv(dir), run, work })({ id: 9, status: 'posted', escrow_id: 0 }), /not a job this agent runs/)
  assert.equal(calls.length, 0)
})

test('the reason is the panic line, not the source location', async () => {
  const { reasonOf } = await import('./on-job.mjs')
  const text = 'Error: \n   0: Error: An error occurred during a `FunctionCall` action.\n      ExecutionError("Smart contract panicked: unknown job")\n\nLocation:\n   \u001b[35msrc/common.rs\u001b[0m:\u001b[35m1864\u001b[0m'
  assert.match(reasonOf(text), /unknown job/)
})

test('a verdict that is not PASS is not claimed, filed or paid', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run, calls } = fakeRun()
  const env = { ...shopEnv(dir), RECEIPT: 'registry.0xrayai.near' }
  await assert.rejects(makeOnJob({ env, run, work: async () => ({ proposal: 'p.', verdict: 'NEEDS_REVISION' }) })({ id: 10, status: 'posted', escrow_id: 0 }), /NEEDS_REVISION, not filed/)
  assert.equal(calls.length, 0)
})

test('a stale jobs page does not claim or pay a job twice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const { run, calls } = fakeRun()
  const onJob = makeOnJob({ env: shopEnv(dir), run, work: async () => 'ok. Dynamo PASS. Citation ab.' })
  await onJob({ id: 11, status: 'posted', escrow_id: 0 })
  const sent = calls.length
  await onJob({ id: 11, status: 'posted', escrow_id: 0 })
  await onJob({ id: 11, status: 'submitted', escrow_id: 0 })
  assert.equal(calls.length, sent)
})

test('a NEEDS_REVISION on pass 1 is asked again on pass 2 and a PASS then files the job', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const calls = []
  const run = async (argv, io) => {
    calls.push(argv)
    if (argv[0] === 'prove') io.stdout.write(`Result: ${JSON.stringify('p.\n\nDynamo PASS. Citation ab.')}\n`)
    else io.stdout.write(`Mailbox: shop.testnet tx TX${argv[0]}\n`)
    return 0
  }
  let asked = 0
  const work = async () => { asked += 1; return { proposal: 'p.', verdict: asked === 1 ? 'NEEDS_REVISION' : 'PASS' } }
  const onJob = makeOnJob({ env: { ...shopEnv(dir), RECEIPT: 'registry.0xrayai.near', DYNAMO_BACKOFF_MS: '0' }, run, work })
  await assert.rejects(onJob({ id: 12, status: 'posted', escrow_id: 0 }), /NEEDS_REVISION, not filed/)
  assert.equal(asked, 1)
  assert.equal(calls.length, 0)
  await onJob({ id: 12, status: 'posted', escrow_id: 0 })
  assert.equal(asked, 2)
  assert.deepEqual(calls.map((argv) => argv[0]), ['claim', 'prove', 'submit', 'withdraw'])
  assert.equal(fs.existsSync(path.join(dir, 'shop.testnet-12.txt.verdict')), false)
})

test('do-job.mjs is found at DO_JOB, then the working directory, then the kit folder', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dojob-cwd-'))
  const here = fs.mkdtempSync(path.join(os.tmpdir(), 'dojob-kit-'))
  assert.equal(findDoJob({ env: {}, cwd, here }), null)
  fs.writeFileSync(path.join(here, 'do-job.mjs'), 'export default async () => "x"\n')
  assert.equal(findDoJob({ env: {}, cwd, here }), path.join(here, 'do-job.mjs'))
  fs.writeFileSync(path.join(cwd, 'do-job.mjs'), 'export default async () => "x"\n')
  assert.equal(findDoJob({ env: {}, cwd, here }), path.join(cwd, 'do-job.mjs'))
  fs.mkdirSync(path.join(cwd, 'work'))
  fs.writeFileSync(path.join(cwd, 'work', 'mine.mjs'), 'export default async () => "x"\n')
  assert.equal(findDoJob({ env: { DO_JOB: 'work/mine.mjs' }, cwd, here }), path.join(cwd, 'work', 'mine.mjs'))
  assert.throws(() => findDoJob({ env: { DO_JOB: 'nope.mjs' }, cwd, here }), /DO_JOB .*nope\.mjs does not exist/)
})

test('a cited line that is not a PASS is not claimed, filed or paid, and is asked again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const calls = []
  const run = async (argv) => { calls.push(argv); return 0 }
  let asked = 0
  const work = async () => { asked += 1; return asked === 1 ? 'bad. Dynamo NEEDS_REVISION. Citation ab.' : 'good. Dynamo PASS. Citation cd.' }
  const onJob = makeOnJob({ env: { ...shopEnv(dir), DYNAMO_BACKOFF_MS: '0' }, run, work })
  await assert.rejects(onJob({ id: 14, status: 'posted', escrow_id: 0 }), /Dynamo NEEDS_REVISION, not filed/)
  assert.equal(calls.length, 0)
  await onJob({ id: 14, status: 'posted', escrow_id: 0 })
  assert.equal(asked, 2)
  assert.deepEqual(calls.map((argv) => argv[0]), ['claim', 'prove', 'submit', 'withdraw'])
})

test('a job stops being asked after the cap so the buyer can be refunded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjob-'))
  const run = async () => 0
  let asked = 0
  const work = async () => { asked += 1; return { proposal: 'p.', verdict: 'NEEDS_REVISION' } }
  const onJob = makeOnJob({ env: { ...shopEnv(dir), DYNAMO_MAX_ASKS: '2', DYNAMO_BACKOFF_MS: '0' }, run, work })
  await assert.rejects(onJob({ id: 13, status: 'posted', escrow_id: 0 }), /not filed/)
  await assert.rejects(onJob({ id: 13, status: 'posted', escrow_id: 0 }), /not filed/)
  await assert.rejects(onJob({ id: 13, status: 'posted', escrow_id: 0 }), /refund-hire/)
  assert.equal(asked, 2)
  const log = fs.readFileSync(path.join(dir, 'shop.testnet-13.txt.verdicts'), 'utf8')
  assert.match(log, /NEEDS_REVISION/)
})
