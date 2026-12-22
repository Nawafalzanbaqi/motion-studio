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

## Phase 6
- [ ] T6.5 live: the producer types `/compact` while `videos/compact-test` waits for its storyboard approval. Then: a `compact` event in `.studio/events.jsonl`, a correct `.studio/resume.json`, and the next message names the video and stage without being told. Delete `videos/compact-test` afterwards. It is not in git.
- [ ] The allow list. Claude may not widen its own permissions, so the producer runs `npm run allow`.

## Phase 7
- [ ] `tokens` in the logs are input, output and new cache. Cache reads are kept apart in `cache_read`. Say so on the dashboard.
- [ ] The `compact` event also has to appear in the activity log (second half of T6.5).

## Phase 8
- [ ] `npm run doctor`: then point `/doctor` at it.
- [ ] The HyperFrames skills live in the Windows user account, not in the project. On another PC run `npx hyperframes skills update` (add to README.ar.md and `npm run doctor`).

## Phase 9
- [ ] README.ar.md: mention `/autocompact` as an option for very long batch sessions. The default (400K on this model) stays.

## When needed
- [ ] Figma import: `npx hyperframes skills update figma` (needs a FIGMA_TOKEN).
- [ ] The lemo-opuscar style library is not downloaded yet. Its first use puts it in the user folder (`~/lemo-opuscar`).
- Licence note: films made with lemo-opuscar are ours, commercial ones included, with no credit needed. Its guides (*.md) are CC BY-NC 4.0: do not sell or publish them, or build them into a paid product or service.
