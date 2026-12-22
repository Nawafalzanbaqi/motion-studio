---
description: توافق على مرحلة تنتظر رأيك، فيكمل العمل
argument-hint: <script | storyboard | hook> [hook-a | hook-b | hook-c] [ملاحظة]
allowed-tools: Bash(node tools/*)
disable-model-invocation: true
---
The producer approves: $ARGUMENTS

!`node tools/state.mjs status`

1. Take the video that waits for this approval. If several wait, ask which one. If none waits, say where the video stands and stop.
2. Run `node tools/state.mjs approve <slug> <stage> --note <their note>`. For a hook: `node tools/state.mjs approve <slug> hook --pick <hook-a|hook-b|hook-c>`.
3. If the tool refuses, tell the producer why in one sentence, fix the cause, and ask again. Never edit `state.json` by hand.
4. If they said what they liked and it will help next time, save it: `node tools/lessons.mjs add <slug> --stage <stage> --verdict approved --note <what> --rule <rule>`.
5. The tool saves the video in git. If it prints "NOT saved", say so and fix the cause.
6. Go on with the next step the tool prints, up to the next ⛔ or paid generation.
