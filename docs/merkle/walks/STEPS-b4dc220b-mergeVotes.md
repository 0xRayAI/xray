# STEPS b4dc220b-mergeVotes: all-abstain ballot stays abstain

- Build id: b4dc220bf0094992e0e96dadfc33db0e4c2acaec (short b4dc220b). Read from git rev-parse HEAD. All agree: yes
- Test environment: local vitest
- Walker seat: forge. Start and end: 2026-12-24
- Data: made-up votes. No customer data.
- Controls never clicked: none
- Held items not opened: none
- Re-issues STEPS-be8350dd9-mergeVotes.md (#1444), whose receipt root 19a6f7f54f9e9921 no longer matched the D2 root (#1456).

NODE N1 | prev 000000000000 | action run the all-abstain ballot test | expected mergeVotes returns abstain (rule R-D2-09) | observed vitest governance-core-metamorphosis keeps an all-abstain ballot as abstain; 1 passed; finalDecision abstain; build=b4dc220b | hash 864ba5df18fe | PASS
LEAF L-D2-23 | last 864ba5df18fe | build b4dc220bf0094992e0e96dadfc33db0e4c2acaec | scenario D2:L-D2-23:mergeVotes-keeps-abstain | leafHash a588573e72feb18f | codeHash c9842b089bf4 | PASS
RECEIPT mergeVotes abstain | build b4dc220bf0094992e0e96dadfc33db0e4c2acaec | root d2d3ce50b01c2305 | leaves L-D2-23=864ba5df18fe | receipt 1b219a2edc9c | PASS
