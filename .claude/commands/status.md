---
description: أين وصل كل فيديو، وما الذي ينتظر رأيك
argument-hint: [slug]
allowed-tools: Bash(node tools/*)
---
!`node tools/state.mjs status $ARGUMENTS`

Tell the producer in their language, in at most 6 short lines: which video, which stage out of 10, what waits for them, and what comes next. Do not start any work.
