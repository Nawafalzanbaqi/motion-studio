---
description: يبدأ فيديو جديد. يسألك عن الهدف والجمهور والرسالة ثم يكتب الملخص ويبدأ العمل
argument-hint: [ad | social | explainer | product] [الفكرة]
allowed-tools: Bash(node tools/*)
---
Start a new video. The producer wrote: $ARGUMENTS

Videos so far:
!`node tools/state.mjs status`

1. Read `docs/lessons.md` and the row "brief" in `docs/pipeline.md`.
2. Find the type: ad, social, explainer or product (or a saved preset in `presets/`). Read its preset.
3. Ask only for what the producer did not say, in their language, in one round (use the question tool, at most 4 questions, the best guess first). Never invent facts, prices or claims.
   - Every type: goal, audience, one key message, CTA, duration, languages, aspects, platforms. Offer the preset's values for the last four.
   - ad: the offer and its end date, the proof (number, review, result), what must not be said.
   - social: the one idea, the platform it is made for, whether it must work without sound.
   - explainer: what the viewer understands at the end, what they know already, the steps in order.
   - product: name, 3 features at most, price or no price, product pictures (file paths). The product itself is never generated.
4. Choose a slug: short, English, for example `coffee-launch`. Run `node tools/state.mjs init <slug> --preset <type> --title <title> --duration <s> --languages <ar,en> --aspects <9x16,16x9>`. It picks the lane.
5. Fill in `videos/<slug>/brief.md`. Keep its headings. Write "Not needed" with the reason where something does not apply.
6. Run `node tools/state.mjs advance <slug>`. Then give the script to the scriptwriter and go on to the first ⛔. In the fast lane that is script and storyboard together.
7. Show the producer the scripts in full, say which lane you chose, and wait for `/approve` or `/reject`.
