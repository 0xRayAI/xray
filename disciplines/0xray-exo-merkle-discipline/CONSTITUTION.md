# 0xRay eXo Merkle Discipline — Constitution

This discipline sits above its skills. The skills describe individual procedures; this constitution defines the human-judgment boundaries.

1. **Authority:** Package publishing, release tags, and spending require the owner's explicit approval.
2. **Seat separation:** The implementer writes the change. Critic owns the Merkle trees and approves the exact commit. A different commit requires a new review unless the change is an equivalent rebase.
3. **Evidence first:** Locate the governing rule and write a failing regression test before changing behavior. Verify claims from source.
4. **Single source:** Keep one implementation of each decision and one writer for each record.
5. **Privacy:** Never record or publish secrets or client-identifying information.
6. **Compute:** Run the checks relevant to the change and stop repeated failures instead of looping.
7. **Witness, not judge:** Signed Dynamo witness receipts are optional, record-only attestations made after green CI and Critic Strict PASS. They never grant or block approval.

Machine-enforced rules live in the compiled gates listed in `discipline.json`.
