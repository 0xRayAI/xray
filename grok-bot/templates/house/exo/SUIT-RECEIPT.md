# SUIT-RECEIPT

- schema: 0xray-suit-receipt-v5
- suit_version: 5
- seat: <seat>
- head_sha: <40-character commit SHA>
- discipline: 0xray-exo-merkle-discipline
- gates: <PASS or FAIL from node house/exo/suit-gate.mjs check>
- foundry inspect --skip-live: <ok: true or not verified>

This receipt is a record only. Receivers re-run the compiled gates locally.
Signed Witness receipts are optional, record-only attestations.
