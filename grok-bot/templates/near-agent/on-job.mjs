/**
 * Carry one job from posted to paid: claim, do the work, store the proof, submit, withdraw.
 * The owner supplies do-job.mjs. Its default export takes the job and returns the result line.
 * Every step's exit code is checked. A failed step throws, so the watcher logs it and the next
 * pass tries again. The result line is kept on disk, so a retry stores the same text.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { runNearMailboxCli } = require('../../lib/near-mailbox.cjs')

function sink() {
  let text = ''
  return {
    write(chunk) {
      text += String(chunk)
      return true
    },
    get text() {
      return text
    },
  }
}

async function step(run, argv) {
  const out = sink()
  const err = sink()
  const code = await run(argv, { stdout: out, stderr: err })
  return { code, out: out.text, err: err.text }
}

function failed(name, id, res) {
  const why = (res.err || res.out || `exit ${res.code}`).trim().split('\n').slice(-1)[0].slice(0, 200)
  return new Error(`${name} job ${id}: ${why}`)
}

function keptResult(dir, mailbox, id) {
  const file = path.join(dir, `${mailbox}-${id}.txt`)
  return { file, text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' }
}

export function makeOnJob({ env = process.env, run = runNearMailboxCli, work = null, log = () => {} } = {}) {
  return async function onJob(job) {
    const mailbox = env.MAILBOX
    const signer = env.NEAR_SIGNER
    const keyFile = env.NEAR_KEY_FILE
    const network = env.NEAR_NETWORK || 'testnet'
    if (!mailbox || !signer || !keyFile) throw new Error('set MAILBOX, NEAR_SIGNER and NEAR_KEY_FILE')
    if (!job || job.id == null) return
    const id = String(job.id)
    const base = ['--mailbox', mailbox, '--network', network, '--job', id, '--yes']
    const asShop = [...base, '--signer', signer, '--key', keyFile]
    let status = job.status

    if (status === 'posted') {
      const res = await step(run, ['claim', ...asShop])
      if (res.code !== 0) throw failed('claim', id, res)
      log({ job: id, step: 'claim', tx: (res.out.match(/tx (\S+)/) || [])[1] })
      status = 'claimed'
    }

    if (status === 'claimed' && !job.result) {
      if (typeof work !== 'function') throw new Error(`claimed job ${id} waits: no do-job.mjs`)
      const dir = env.RESULT_DIR || path.join(process.cwd(), '.near-agent-results')
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      const kept = keptResult(dir, mailbox, id)
      let result = kept.text
      let proved = false
      if (!result) {
        const out = await work(job)
        if (out && typeof out === 'object') {
          // { proposal, verdict }: the judge stores it on the shared registry, which returns the cited line.
          const proposal = String(out.proposal || '').trim()
          const verdict = String(out.verdict || '').trim()
          if (!proposal || !verdict) throw new Error(`do-job.mjs returned no proposal or verdict for job ${id}`)
          if (!env.JUDGE_SIGNER || !env.JUDGE_KEY_FILE) throw new Error(`job ${id}: a proposal needs JUDGE_SIGNER and JUDGE_KEY_FILE`)
          const receipt = env.RECEIPT || 'registry.0xrayai.near'
          const res = await step(run, ['prove', ...base, '--receipt', receipt, '--signer', env.JUDGE_SIGNER, '--key', env.JUDGE_KEY_FILE, '--proposal', proposal, '--verdict', verdict])
          if (res.code !== 0) throw failed('prove', id, res)
          const line = res.out.split('\n').find((row) => row.startsWith('Result: '))
          if (!line) throw new Error(`prove job ${id}: no result line`)
          result = JSON.parse(line.slice('Result: '.length))
          log({ job: id, step: 'prove', tx: (res.out.match(/tx (\S+)/) || [])[1] || 'stored before' })
          proved = true
        } else {
          result = String(out || '').trim()
        }
        if (!result) throw new Error(`do-job.mjs returned no result for job ${id}`)
        fs.writeFileSync(kept.file, result, { mode: 0o600 })
      } else {
        proved = fs.existsSync(`${kept.file}.proved`)
      }
      if (proved) fs.writeFileSync(`${kept.file}.proved`, '', { mode: 0o600 })
      if (!proved && env.JUDGE_SIGNER && env.JUDGE_KEY_FILE) {
        const receipt = env.RECEIPT || 'agentdir.near'
        const res = await step(run, ['prove', ...base, '--receipt', receipt, '--signer', env.JUDGE_SIGNER, '--key', env.JUDGE_KEY_FILE, '--result', result])
        if (res.code !== 0 && !/job proof exists/.test(res.err)) throw failed('prove', id, res)
        log({ job: id, step: 'prove', tx: (res.out.match(/tx (\S+)/) || [])[1] || 'stored before' })
        fs.writeFileSync(`${kept.file}.proved`, '', { mode: 0o600 })
      }
      const res = await step(run, ['submit', ...asShop, '--result', result])
      if (res.code !== 0) throw failed('submit', id, res)
      log({ job: id, step: 'submit', tx: (res.out.match(/tx (\S+)/) || [])[1] })
      status = 'submitted'
    }

    if (status === 'submitted' && Number(job.escrow_id) === 0) {
      const res = await step(run, ['withdraw', ...asShop])
      if (res.code !== 0) throw failed('withdraw', id, res)
      log({ job: id, step: 'withdraw', tx: (res.out.match(/tx (\S+)/) || [])[1] })
    }
  }
}

let work = null
try {
  const mod = await import('./do-job.mjs')
  if (typeof mod.default === 'function') work = mod.default
} catch {
  work = null
}

export default makeOnJob({
  work,
  log: (row) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`),
})
