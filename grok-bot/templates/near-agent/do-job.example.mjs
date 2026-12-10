/**
 * Copy to do-job.mjs and replace the work. on-job.mjs calls the default export
 * with a claimed job. Return { proposal, verdict } for a shop whose receipt is the
 * shared registry, or the full cited line for agentdir.near.
 * This example asks Dynamo govern_with_solar about the brief. persistToChain stays
 * false, so the ask is free. The proposal must leave room for the Dynamo line in 280 bytes.
 */
const DYNAMO_URL = (process.env.DYNAMO_URL || 'https://mcp-production-80e2.up.railway.app').replace(/\/$/, '')

export default async function doJob(job) {
  const proposal = `Job ${job.id}: ${String(job.brief).replace(/\s+/g, ' ').trim()}`.slice(0, 180)
  const res = await fetch(`${DYNAMO_URL}/call_connected_tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tool_name: 'govern_with_solar',
      params: { proposal, baseVoteWeight: 1, sharePublicly: false, persistToChain: false },
    }),
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) throw new Error(`Dynamo HTTP ${res.status}`)
  const body = await res.json()
  const verdict = body && body.success && body.result && body.result.recommendation
  if (typeof verdict !== 'string' || !verdict) throw new Error('Dynamo returned no verdict')
  return { proposal, verdict }
}
