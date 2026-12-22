---
description: اختبار البداية للإعلانات. ثلاث بدايات مختلفة تختار منها واحدة
argument-hint: <slug>
allowed-tools: Bash(node tools/*)
---
Hook test for: $ARGUMENTS

!`node tools/state.mjs status`

Only for a video that waits for a hook (`waiting_hook`). Otherwise say where it stands and stop.

1. Read `hooks` in `videos/<slug>/storyboard.json`. The three must differ in idea, not only in colour or words. If they do not, send them back to the storyboarder.
2. Start three scene-builders at the same time: `hook-a`, `hook-b`, `hook-c`, in the master language. There is no voiceover and there are no pictures yet: they use `duration_hint` and simple shapes.
3. For each hook, one after the other: `node tools/assemble.mjs root <slug> <lang> <aspect> --scene hook-a`, then the renderer makes the draft `review/draft/hook-a.mp4`.
4. Show the producer the three drafts, one line on the idea of each, and which one you would take and why. Wait for `/approve hook hook-a`, `hook-b` or `hook-c`.
5. After the choice the tool puts the hook into the storyboard as `s01`. Tell the scene-builder of `s01` to start from the file of the chosen hook.
