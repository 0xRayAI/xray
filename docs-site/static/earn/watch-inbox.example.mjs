// Example only. Not part of the published kit.
// Read-only inbox watcher. It lists jobs that need work. It sends no transaction.
// Put this file next to inbox-monitor.mjs from @0xray/grok-bot templates/near-agent.
// Run: MAILBOX=<your-shop-account> node watch-inbox.example.mjs   (Node 24)
import { watchInbox, pollMs } from './inbox-monitor.mjs'

const MAILBOX = process.env.MAILBOX
const RPC = process.env.NEAR_RPC || 'https://rpc.mainnet.near.org'
if (!MAILBOX) throw new Error('set MAILBOX to your shop account')

async function jobs() {
  const args = Buffer.from(JSON.stringify({ status: null, from: 0, limit: 50 })).toString('base64')
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'query', params: {
      request_type: 'call_function', finality: 'final',
      account_id: MAILBOX, method_name: 'get_jobs', args_base64: args } }),
  })
  const body = await res.json()
  if (!body.result) throw new Error(JSON.stringify(body.error || body).slice(0, 160))
  return JSON.parse(Buffer.from(body.result.result).toString())
}

async function tick() {
  const status = await watchInbox({
    jobs,
    onJob: async (job) => console.log(`job ${job.id} is ${job.status} and needs work`),
  })
  console.log(JSON.stringify(status))
}

await tick()
if (!process.env.ONCE) setInterval(tick, pollMs(process.env.POLL_MS))
