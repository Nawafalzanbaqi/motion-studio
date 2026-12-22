---
description: يفحص الجهاز والأدوات ورصيد ElevenLabs
allowed-tools: Bash(node tools/*), Bash(npm run *), Bash(npm test)
---
Check that the studio can work: run `node tools/doctor.mjs`. It never shows the key, and you never open `.env`.

Tell the producer in their language: one line per item, ✅ or ❌, and for each ❌ what to do. The tool prints the fix. Do not install or change anything without asking.
If everything is ✅ and something still goes wrong: `npm test`, then `npm run smoke`.
