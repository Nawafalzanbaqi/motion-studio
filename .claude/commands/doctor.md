---
description: يفحص الجهاز والأدوات ورصيد ElevenLabs
allowed-tools: Bash(node tools/*), Bash(npx hyperframes doctor*), Bash(npm run *)
---
Check that the studio can work:

1. `npx hyperframes doctor`: Node, FFmpeg, browser, memory.
2. `npm run el:check`: ElevenLabs key and credits. Never open `.env`.
3. `npm run test:tools`: the tools of the studio.

Tell the producer in their language: one line per item, ✅ or ❌, and for each ❌ what to do. Do not install or change anything without asking.
