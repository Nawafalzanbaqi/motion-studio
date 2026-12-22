# Saving tokens

- Subagents read files, not the chat. Give them paths, not pasted content.
- A subagent returns at most 5 lines: what it did and the file paths. Never code.
- A scene-builder reads only its own scene from `storyboard.json`, plus `brand/tokens.json`, and `docs/rules-ar.md` for Arabic.
- Run the cheap automatic check before the visual review.
- Review a few small frames with `snapshot --review`. Never review the whole video.
- While fixing, render only the changed part in draft quality. Render the full delivery file once.
- Read `docs/cli/*.txt` with a search for the option you need. Do not read whole help files.
- Do not open generated files: `*.alignment.json`, `words.*.json`, `package-lock.json`.
- Between videos, use `/clear`. `state.json` keeps the progress.
- Models: Opus for judgement (Director, scriptwriter, qa-reviewer), Sonnet for building, Haiku for running tools. Fable only when the producer asks for it.
