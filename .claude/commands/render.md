---
description: يُخرج الملفات النهائية بعد نجاح المراجعة
argument-hint: [slug] [draft]
allowed-tools: Bash(node tools/*)
---
Render: $ARGUMENTS

!`node tools/state.mjs status`

- **draft:** the renderer makes a draft of the current version into `review/draft/`. This is allowed at any stage once scenes exist.
- **Stage render:** the renderer makes the master version.
- **Stage deliver:** the renderer makes the covers and SRT files and verifies every file.
- **Any other stage:** say what is missing and stop. Never render a delivery file before the visual review passed.

Then run `node tools/state.mjs advance <slug>`. Give the producer links to the files with size, length and loudness. If `brand/tokens.json` still says `placeholder`, say so.
