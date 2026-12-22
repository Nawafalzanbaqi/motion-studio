# Pipeline

Each video lives in `videos/<slug>/`. A stage is finished only when its gate passes. `storyboard.json` is the single source of truth for scenes, text and timing. `state.json` holds the stage, approvals and fix rounds.

## Full lane (ads, explainers, product)

| # | Stage | Who | Writes | Gate: what must be true |
|---|---|---|---|---|
| 1 | brief | Director | `brief.md`, `state.json` | Goal, audience, one key message, CTA, duration, languages, aspects and platforms are all filled in |
| 2 | script ⛔ | scriptwriter | `script.ar.md`, `script.en.md` | One script per requested language. Estimated length fits the preset. **The producer approved it** |
| 3 | storyboard ⛔ | storyboarder | `storyboard.json` | Valid JSON, unique scene ids, text for every language, layout notes for every aspect. **The producer approved it** |
| 4 | audio ∥ assets | audio, assets | `audio/`, `assets/manifest.json` | Voiceover, timestamps and captions per language. Every file named in the storyboard exists |
| 5 | scenes | scene-builder, one per scene | `hf/compositions/<lang>/<scene>.html` | Scene count matches the storyboard. Lint is clean. Durations match the audio within 0.2 s |
| 6 | check | Director | `review/check.<lang>_<aspect>.json` | `hyperframes check` has no errors and the Arabic rules pass |
| 7 | visual QA | qa-reviewer | `review/report.json` | Verdict is pass. At most 2 fix rounds, then ask the producer |
| 8 | master render | renderer | `out/` | Right size and duration, video and audio streams present |
| 9 | adapt | adapter, renderer | `out/` | Every language and aspect in the brief exists |
| 10 | deliver | renderer, Director | covers, SRT files | Every file verified with ffprobe. Loudness is −14 LUFS ±1 |

⛔ = stop and wait for the producer.

**Audio before scenes.** Scene times come from the voiceover timestamps of the same language. Never time Arabic from the English voiceover, or the reverse.

## Fast lane (social, up to 30 s)

Stages 2 and 3 become one step with one approval. The rest is the same. A social video over 30 s uses the full lane.

## Hook test (ads only)

After the storyboard is approved, build 3 different hooks of 3 seconds. Render each one alone in draft quality. The producer picks one, and the storyboard is updated before stage 4 continues.

## Fixing problems

- Fix only the scene that failed, then check that scene again.
- QA fix rounds: 2 at most. After that, show the producer the remaining issues.
- If the script changes after audio exists, make the audio again for that language and re-time its scenes.

## Commands behind the stages

| Need | Command |
|---|---|
| Look at a scene | `node tools/hf.mjs snapshot --composition <id>` |
| Frames for review | `node tools/hf.mjs snapshot --review` |
| Draft of a part | `node tools/hf.mjs render --start <s> --end <s> -q draft` |
| Final file | `node tools/hf.mjs render -q delivery` |
| Move on after a finished stage | `node tools/state.mjs advance <slug>` (runs the gate) |
| See why a gate fails | `node tools/gate.mjs <slug>` |
| Producer's answer | `node tools/state.mjs approve` or `reject` |
| Failed visual review | `node tools/state.mjs fix-round <slug>` |
| Cuts and beats | `node tools/beats.mjs <slug>` |
| Cost and time | `node tools/cost-log.mjs show <slug>` |

Exact options are in `docs/cli/` and in `--help` of each tool.

## Versions

The four versions share the scenes. HyperFrames reads one `index.html`, and without it the lint takes a scene for a whole video, so write it before the first scene is built. For that, `node tools/assemble.mjs root <slug> <lang> <aspect>` writes it for one version at a time. Check, review and render that version, then switch.

## File names

`<slug>_<lang>_<16x9|9x16>.mp4`, `<slug>_<lang>.srt`, `<slug>_youtube-thumbnail.png`, `<slug>_reel-cover.png`
