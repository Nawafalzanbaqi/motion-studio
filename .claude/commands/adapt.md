---
description: يعمل نسخة أخرى من الفيديو، بلغة أو مقاس آخر
argument-hint: [slug] [ar | en] [9x16 | 16x9]
allowed-tools: Bash(node tools/*)
---
Make other versions: $ARGUMENTS

!`node tools/state.mjs status`

1. The master version must be rendered first (stage adapt or later). If not, say what is missing and stop.
2. Without a language and aspect: every version in the brief that is not in `out/` yet.
3. One version at a time: start the adapter with slug, language and aspect. Then `node tools/assemble.mjs root <slug> <lang> <aspect>` and `node tools/check.mjs <slug>`. Look at its contact sheet once.
4. A version in the other language is new writing on screen: give it to the qa-reviewer. The same language in the other aspect needs it only when the check or the contact sheet shows a problem.
5. Start the renderer for the version. One render at a time.
6. When every version exists: `node tools/state.mjs advance <slug>`.
