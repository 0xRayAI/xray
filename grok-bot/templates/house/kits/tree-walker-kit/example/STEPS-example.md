# STEPS 0001-example: a two-leaf walk of the example to-do tree

An invented record. The shape is the point; the rules are in templates/STEPS-TEMPLATE.md.
Check it with: node tools/tree-tool.mjs verify example/STEPS-example.md

- Build id: 0001-example (page footer; matches the version file)
- Walker: the walker seat
- Data: made-up tasks only, no personal data

NODE N0 | prev 000000000000 | action open the test environment page and sign in | expected footer build id read; signed in | observed footer build id 0001-example; signed in as the test user | hash 91053e59a941 | PASS
NODE N1 | prev 91053e59a941 | action type "Buy milk" in new-task-input, press add-task-btn | expected a task row "Buy milk" at the top (rule R-ADD) | observed task-row count=1; first row label "Buy milk"; items-left label "1 item left" | hash 9f0a8c197a46 | PASS
LEAF T1-AD-01 | last 9f0a8c197a46 | PASS
NODE N2 | prev 9f0a8c197a46 | action click task-tick on the "Buy milk" row | expected row moves to Done; items left 0 (rule R-DONE) | observed done-section count=1; items-left label "0 items left" | hash b561c39dbb7c | PASS
LEAF T2-DN-01 | last b561c39dbb7c | PASS
RECEIPT example walk | build 0001-example | leaves T1-AD-01=9f0a8c197a46 T2-DN-01=b561c39dbb7c | receipt c8eb59f5c088 | PASS
TRACE rule R-ADD -> use case T1 main -> T1-AD-01 | covered
TRACE rule R-DONE -> use case T2 main -> T2-DN-01 | covered
