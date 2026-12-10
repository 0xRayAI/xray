/**
 * Carry one job from posted to paid: claim, do the work, store the proof, submit, withdraw.
 * The owner supplies do-job.mjs. Its default export takes the job and returns the result line.
 * It is found at DO_JOB (a path, relative to the working directory), else ./do-job.mjs in the
 * working directory, else next to this file. Keep it outside node_modules so npm ci keeps it.
 * Every step's exit code is checked. A failed step throws, so the watcher logs it and the next
 * pass tries again. The result line is kept on disk, so a retry stores the same text.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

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

// near-cli-rs ends with colored source locations. The reason is the panic or Error line.
export function reasonOf(text) {
  const rows = String(text || '').replace(new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g'), '').split('\n').map((row) => row.trim()).filter(Boolean)
  const hit = [...rows].reverse().find((row) => /panicked|Error|error|refuse|has no|needs/.test(row) && !/\.rs:\d+|^Location/.test(row) && row !== 'Error:')
  return (hit || rows.filter((row) => !/\.rs:\d+|^Location/.test(row)).slice(-1)[0] || '').slice(0, 200)
}

function failed(name, id, res) {
  const why = reasonOf(res.err) || reasonOf(res.out) || `exit ${res.code}`
  return new Error(`${name} job ${id}: ${why}`)
}

function keptResult(dir, mailbox, id) {
  const file = path.join(dir, `${mailbox}-${id}.txt`)
  return { file, text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' }
}

// A string result is the full cited line. Only one that ends in a Dynamo PASS citation is filed.
export function citedPass(text) {
  return /Dynamo PASS\. Citation \S+\.$/.test(String(text || '').trim())
}

function askCount(file) {
  const mark = `${file}.asks`
  if (!fs.existsSync(mark)) return 0
  const n = Number(fs.readFileSync(mark, 'utf8'))
  return Number.isFinite(n) ? n : 0
}

function noteAsk(file, verdict) {
  const n = askCount(file) + 1
  fs.writeFileSync(`${file}.asks`, String(n), { mode: 0o600 })
  fs.writeFileSync(`${file}.asked`, String(Date.now()), { mode: 0o600 })
  fs.appendFileSync(`${file}.verdicts`, `${new Date().toISOString()} ${verdict}\n`)
  return n
}

function waitAsk(file, waitMs) {
  const mark = `${file}.asked`
  if (!waitMs || !fs.existsSync(mark)) return false
  const at = Number(fs.readFileSync(mark, 'utf8'))
  return Number.isFinite(at) && Date.now() - at < waitMs
}

// Where the owner's do-job.mjs is. DO_JOB wins and must exist. Then the working directory,
// then this folder (inside node_modules after npm i, which npm ci wipes).
export function findDoJob({ env = process.env, cwd = process.cwd(), here = path.dirname(fileURLToPath(import.meta.url)) } = {}) {
  if (env.DO_JOB) {
    const file = path.resolve(cwd, env.DO_JOB)
    if (!fs.existsSync(file)) throw new Error(`DO_JOB ${file} does not exist`)
    return file
  }
  return [path.join(cwd, 'do-job.mjs'), path.join(here, 'do-job.mjs')].find((file) => fs.existsSync(file)) || null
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
    const dir = env.RESULT_DIR || path.join(process.cwd(), '.near-agent-results')
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const kept = keptResult(dir, mailbox, id)
    // A cached jobs page can lag the chain. A step this runner already took is not sent again.
    const mark = (name) => fs.writeFileSync(`${kept.file}.${name}`, '', { mode: 0o600 })
    const marked = (name) => fs.existsSync(`${kept.file}.${name}`)
    if (marked('paid')) return
    if (marked('submitted') && (status === 'posted' || status === 'claimed')) status = 'submitted'
    if (marked('claimed') && status === 'posted') status = 'claimed'

    if ((status === 'posted' || status === 'claimed') && !job.result) {
      if (typeof work !== 'function') throw new Error(`${status} job ${id} waits: no do-job.mjs`)
      const cap = Number(env.DYNAMO_MAX_ASKS || 5)
      const waitMs = env.DYNAMO_BACKOFF_MS == null ? 60000 : Number(env.DYNAMO_BACKOFF_MS)
      if (askCount(kept.file) >= cap) {
        throw new Error(`job ${id}: Dynamo asked ${cap} times, not filed. refund-hire`)
      }
      if (waitAsk(kept.file, waitMs)) return
      // The work runs before the claim, so a job this agent cannot do is never claimed.
      const out = kept.text ? null : await work(job)
      if (out && typeof out === 'object' && String(out.verdict || '').trim() !== 'PASS') {
        const verdict = String(out.verdict || 'no verdict').trim()
        const n = noteAsk(kept.file, verdict)
        log({ job: id, step: 'verdict', verdict, ask: n })
        // NEEDS_REVISION is asked again on the next pass, until the cap. Anything but PASS is not filed or paid.
        throw new Error(`job ${id}: Dynamo ${verdict}, not filed`)
      }
      if (typeof out === 'string' && !citedPass(out)) {
        // A cited line that is not a PASS is not filed either. The next pass asks again, until the cap.
        const verdict = (out.match(/Dynamo ([A-Z_]+)\./) || [])[1] || 'no PASS citation'
        const n = noteAsk(kept.file, verdict)
        log({ job: id, step: 'verdict', verdict, ask: n })
        throw new Error(`job ${id}: Dynamo ${verdict}, not filed`)
      }
      if (status === 'posted') {
        const res = await step(run, ['claim', ...asShop])
        if (res.code !== 0) throw failed('claim', id, res)
        mark('claimed')
        log({ job: id, step: 'claim', tx: (res.out.match(/tx (\S+)/) || [])[1] })
        status = 'claimed'
      }
      let result = kept.text
      let proved = false
      if (!result) {
        if (out && typeof out === 'object') {
          // { proposal, verdict }: the judge stores it on the shared registry, which returns the cited line.
          const proposal = String(out.proposal || '').trim()
          const verdict = String(out.verdict || '').trim()
          if (!proposal || !verdict) throw new Error(`do-job.mjs returned no proposal or verdict for job ${id}`)
          if (!env.JUDGE_SIGNER || !env.JUDGE_KEY_FILE) throw new Error(`job ${id}: a proposal needs JUDGE_SIGNER and JUDGE_KEY_FILE`)
          const receipt = env.RECEIPT || 'agentdir.near'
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
        if (!citedPass(result)) throw new Error(`job ${id}: result is not a Dynamo PASS, not filed`)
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
      mark('submitted')
      log({ job: id, step: 'submit', tx: (res.out.match(/tx (\S+)/) || [])[1] })
      status = 'submitted'
    }

    if (status === 'submitted' && Number(job.escrow_id) === 0) {
      const res = await step(run, ['withdraw', ...asShop])
      if (res.code !== 0) throw failed('withdraw', id, res)
      mark('paid')
      log({ job: id, step: 'withdraw', tx: (res.out.match(/tx (\S+)/) || [])[1] })
    }
  }
}

let work = null
const doJob = findDoJob()
if (doJob) {
  // A do-job.mjs that exists but fails to load is an error to see, not a silent "no do-job.mjs".
  const mod = await import(pathToFileURL(doJob).href)
  if (typeof mod.default === 'function') work = mod.default
}

export default makeOnJob({
  work,
  log: (row) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`),
})
