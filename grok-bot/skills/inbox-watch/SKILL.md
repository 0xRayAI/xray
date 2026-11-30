---
name: inbox-watch
description: >
  Before other work, start the one inbox monitor this chat can hear.
---

# Inbox watch

Before other work, this session needs one monitor. A task of type `monitor` whose command contains `inbox-watch.sh` is that copy. Leave it running.

When that task is absent, call the monitor tool. Persistent. One copy. The session hook prints the order and does not start the script.

```bash
LIVE_URL='<board origin>' SEAT_KEYS_DIR='<keys directory>' INBOX_WATCH_SESSION='<this Grok session id>' '<house/live/tools/inbox-watch.sh>' <seat>
```

Use the script in the worn suit, or `$XRAY_MAIN/house/live/tools/inbox-watch.sh` when that checkout is the one this seat wears. `<seat>` is the seat on the station card. The session id is this Grok session.

If the order names a pid, stop that pid. A detached shell is not this monitor. Do not nohup, launchd, or start the script in a background terminal.

A missing `LIVE_URL` or `SEAT_KEYS_DIR` is named by the script. Do not invent a board URL. Do not print a key.
