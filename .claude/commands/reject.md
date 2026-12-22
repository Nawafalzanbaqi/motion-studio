---
description: ترفض مرحلة وتقول ماذا يتغير، فيُعاد العمل عليها
argument-hint: <stage> <ماذا يتغير>
allowed-tools: Bash(node tools/*)
disable-model-invocation: true
---
The producer rejects: $ARGUMENTS

!`node tools/state.mjs status`

1. The first word is the stage, the rest is the note. If the note is missing, ask what should change. If several videos fit, ask which one.
2. Run `node tools/state.mjs reject <slug> <stage> --note <their words>`. The note also goes to `docs/lessons.md`.
3. Give the note to the agent of that stage in the producer's own words. Change only what the note names.
4. If work after that stage already exists (audio, scenes), say what has to be made again, and its cost if it uses credits.
5. Run `node tools/state.mjs advance <slug>`, show the new version, and wait for the producer.
