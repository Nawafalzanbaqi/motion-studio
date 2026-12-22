---
description: يحفظ فيديو أعجبك كقالب للفيديوهات القادمة
argument-hint: <slug> [اسم القالب]
allowed-tools: Bash(node tools/*)
disable-model-invocation: true
---
Save as a preset: $ARGUMENTS

1. The first word is the video, the second the name of the preset (optional: small English letters, numbers and dashes).
2. Run `node tools/preset.mjs save <slug> --name <name>`. It works only for finished videos.
3. Ask in one question what made this video good. Save the answer: `node tools/lessons.mjs add <slug> --stage deliver --verdict approved --note <answer> --rule <rule>`.
4. Commit: `preset: <name> from <slug>`. Tell the producer how to use it: `/new-video <name>`.
