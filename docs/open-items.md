# Open items

Work that was put off on purpose. Remove a line when it is done.

## Waiting for the ElevenLabs API key (put off by the producer on 2026-12-22)
- [ ] Add the key. The producer wants to do this from the dashboard; `npm run el:key` works today.
- [ ] T1.1 `npm run el:check` prints the plan and remaining credits.
- [ ] T1.2 `npm run el:voices` lists Arabic and English voices. The producer picks one of each -> `brand/voices.json`.
- [ ] T1.3 Real micro voiceover "اختبار الصوت": mp3, timestamps and a valid `captions.ar.srt`.
- [ ] Phase 8 `npm run doctor` (key and credits checks) and Phase 9 (real run) also need the key.

## Decide in Phase 7
- [ ] Key entry in the dashboard. The brief says the dashboard is read-only, so this needs one exception: a save-only field that works on this PC only and never shows the key back.

## Before the first render
- [ ] T0.2 `hyperframes doctor` wants 2 GB of free memory. It measured 0.8 GB on 2026-12-22.

## Brand (placeholders in use)
- [ ] Colours and logo in `brand/tokens.json` and `brand/logo/`. Set `status` to `approved` when they are final.
- [ ] Arabic font. IBM Plex Sans Arabic is the plan, but its files are not in the project: Segoe UI stands in for it. Once the producer agrees to the download (npm package `@fontsource/ibm-plex-sans-arabic`, OFL licence, weights 400 and 700), put the files in `brand/fonts/`, list them in `fonts.ar.files`, and run `npm run theme`.
- [ ] Git name and email. Commits use a placeholder set for this project only.

## Phase 4
- [ ] Live tests T4.2 (dry question to each agent) and T4.3 (the reviewer tries to open scene code). The app loads new agent files only after a restart.

## Phase 5
The agents already call these. Build them with exactly this interface:
- [ ] `node tools/assemble.mjs voice <slug> <lang>` writes `audio/voice.<lang>.txt` from the storyboard.
- [ ] `node tools/assemble.mjs timing <slug> <lang>` writes `timing.<lang>` into `storyboard.json` from the word times.
- [ ] `node tools/assemble.mjs root <slug> <lang> <aspect>` writes `hf/index.html` for one version, with scenes, captions, voice, music and effects. It also copies the theme, fonts and assets into `hf/assets/`.
- [ ] `node tools/check.mjs <slug>` and `node tools/cost-log.mjs add <slug> --agent <name> --credits <n> --note <text>`.
- [ ] `tools/captions.mjs`: write `hf/compositions/<lang>/captions.html` from `components/captions-*` and the word times, with at most 5 words and 30 characters per block. Join neighbouring Latin words in Arabic lines with `&nbsp;`.
- [ ] Test that every command named in `.claude/agents/` exists.

## Phase 8
- [ ] The HyperFrames skills live in the Windows user account, not in the project. On another PC run `npx hyperframes skills update` (add to README.ar.md and `npm run doctor`).

## When needed
- [ ] Figma import: `npx hyperframes skills update figma` (needs a FIGMA_TOKEN).
- [ ] The lemo-opuscar style library is not downloaded yet. Its first use puts it in the user folder (`~/lemo-opuscar`).
- Licence note: films made with lemo-opuscar are ours, commercial ones included, with no credit needed. Its guides (*.md) are CC BY-NC 4.0: do not sell or publish them, or build them into a paid product or service.
