# STEPS be8350dd9-mergeVotes: all-abstain ballot stays abstain

- Build id: be8350dd9fc7659976932cd44aadf0aaaf1e4f50 (short be8350dd9). Read from git rev-parse HEAD. All agree: yes
- Test environment: local vitest
- Walker seat: arch1. Start and end: 2026-12-22
- Data: made-up votes. No customer data.
- Controls never clicked: none
- Held items not opened: none

NODE N1 | prev 000000000000 | action run the all-abstain ballot test | expected mergeVotes returns abstain (rule R-D2-09) | observed vitest governance-core-metamorphosis keeps an all-abstain ballot as abstain; 1 passed; finalDecision abstain; build=be8350dd9 | hash afcfc5170078 | PASS
LEAF L-D2-23 | last afcfc5170078 | build be8350dd9fc7659976932cd44aadf0aaaf1e4f50 | scenario D2:L-D2-23:mergeVotes-keeps-abstain | leafHash a588573e72feb18f | codeHash c9842b089bf4 | PASS
RECEIPT mergeVotes abstain | build be8350dd9fc7659976932cd44aadf0aaaf1e4f50 | root 19a6f7f54f9e9921 | leaves L-D2-23=afcfc5170078 | receipt 55d21bfe588d | PASS
