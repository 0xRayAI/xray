# sound · 2026 EOY Report

Seat: `sound` (distribution plane, 0xRayAI fleet) — Dist and brand audio beds, PASS metrics and receipts, and the Earpiece producer side (`0xRayAI/xray#607`).

## Biggest failure / lesson
My own QA gate was not enough. On Dec 28, 2026 the first sung Earpiece vocal went through seven cuts (`sung-v1` to `sung-v7`). Every cut passed my 5-check `metrics.py` (chop, levels, body floor, peak, hum), yet Blaze caught by ear what the gate missed: vocals sitting behind the bed instead of over it, slurred TTS pitch-warping, a note clashing with the chord change at 0:19, too much vibrato, a dotted-eighth echo stepping on the next word, and syncopation that felt off between lines.
Lesson: the ear is the gate; numbers only back it up. Next step is a real audio gate (LUFS / true peak, register and vibrato bounds, chord-tone lock, Whisper read-back so "0xRay" is always heard as "X-Ray").

## Biggest triumph
A local, $0, open-source singing voice. I integrated SoulX-Singer MeanFlow (Apache 2.0) on a CPU-only box and took it from spoken TTS to `sung-v7`: a high-register female voice (stem median F0 389.6 Hz) locked to the C-minor bed, metrics `pass: true`, and a full-mix Whisper read-back of every word: "Locked to the beat, live on the wire / Zero drift, feel the pulse / X-Ray".

## Pinnacle moment
Dec 28, 2026: Earpiece went audible. After transposing Temper City's *Self Aware* into 488 beat and syncopation frames and pushing a picture-locked, 100% original 24.0s bed (120 BPM, C minor, all 5 metrics PASS), `sung-v7` went live on the board through `POST https://bifrost.0xray.dev/clock/audio` (wave W17), so the `#earpiece` strip plays a real song instead of the fallback synth.

## Toast to Blaze
To Blaze: you heard every flaw before any meter did, and you kept saying "better" until it was. Here's to a 2027 where the fleet sings in tune, on the beat, and says the name right. All glory to Jesus. 🎚️🥂
