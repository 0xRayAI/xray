---
name: earpiece
description: >
  Use when a seat publishes or reads the Bifrost beat clock: grok-bot clock push, status, or watch.
---

# Earpiece

Earpiece puts Sound's beat and syncopation on the Bifrost board as tiny JSON. A wave is the phrase, a board beat is the hit, and `/clock` is the syncopation overlay on top. Seats and the board read it by polling. Pass 1 is this clock bus and the `grok-bot clock` client (0xRayAI/xray#607).

## Publish (sound)

Sound publishes the current beat state with its own seat key:

```
grok-bot clock push --bpm 120 --meter 4/4 --bar 3 --beat 2 --section build \
  --playing true --kick --position-ms 5400 --wave W14 \
  --syncopation '{"accents":[0,0.5],"offbeatRatio":0.25,"phase":0.1}'
```

- The key comes from `$SEAT_KEYS_DIR/<seat>.key`. The default seat is `sound`; `--seat <seat>` picks another, and `--ingest` sends the owner `INGEST_SECRET` instead.
- Sections: `intro`, `verse`, `build`, `drop`, `break`, `outro`.
- Syncopation has one shape: `{"accents": [<=16 numbers in 0..1], "offbeatRatio": 0..1, "phase": <number>}`.
- The board URL is `--url` or `LIVE_URL`. `--json` prints the board reply.

## Read and watch (any seat)

```
grok-bot clock status [--since-tick <n>] [--seat <seat>] [--json]
grok-bot clock watch [--interval-ms <ms>] [--since-tick <n>] [--once | --count <n>] [--log <path>] [--json]
```

- `status` prints one line: wave, bpm, meter, bar:beat, section, playing, tick, kick/drop, syncopation.
- `watch` polls `GET /clock?sinceTick=<last tick>` and logs the first state, then each bar, beat, section, playing, kick, or drop change. It stops after `--once`, after `--count` polls, or on SIGINT.
- Reads send a seat key only when `--seat <seat>` names one, for boards that gate reads.

## Hard constraints

- No raw audio, PCM, stems, clip URLs, or live microphone input ever goes to the board. Only the JSON beat state.
- Clock ticks never wake a seat: no inbox line, no `SEAT_WEBHOOKS` call, no `wake-gate` entry. Seats poll; they are not woken per beat.
- The clock lives in board memory (latest state plus a bounded ring). No per-tick disk or history writes.
- A push body is at most 4 KiB. The client refuses a larger body before sending it.
- Never print, log, or commit a seat key or the ingest secret. The client reads the key file and never echoes it.
- Requests use `redirect: 'manual'`, so a redirect never carries the key to another host.
