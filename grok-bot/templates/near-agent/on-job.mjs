/** Claim a posted job, submit one that already has a result, then withdraw a direct hire. */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { runNearMailboxCli } = require('../../lib/near-mailbox.cjs')

export default async function onJob(job) {
  const mailbox = process.env.MAILBOX
  const signer = process.env.NEAR_SIGNER
  const keyFile = process.env.NEAR_KEY_FILE
  const network = process.env.NEAR_NETWORK || 'testnet'
  if (!mailbox || !signer || !keyFile || !job || job.id == null) return
  const args = ['--mailbox', mailbox, '--signer', signer, '--key', keyFile, '--network', network, '--job', String(job.id), '--yes']
  if (job.status === 'posted') {
    await runNearMailboxCli(['claim', ...args])
    return
  }
  if (job.status === 'claimed' && job.result) {
    await runNearMailboxCli(['submit', ...args, '--result', job.result])
    return
  }
  if (job.status === 'submitted' && Number(job.escrow_id) === 0) {
    await runNearMailboxCli(['withdraw', ...args])
  }
}
