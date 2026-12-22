# Testing the studio

Every test of the studio, with its command and the result to expect. Run them again after a change, an update or on a new PC.

## The short way

| Command | Covers | Time | Credits |
|---|---|---|---|
| `npm test` | All automatic tests | about 15 s | none |
| `npm run smoke` | A real 3-second render in both sizes | about 1 min | none |
| `npm run doctor` | This PC, the accounts and the balance | about 20 s | none |

Run one render or check at a time on a PC with 8 GB of memory. One suite only: `npm run test:el`, `test:structure`, `test:agents`, `test:tools`, `test:hooks`, `test:dashboard` or `test:project`.

💳 = uses ElevenLabs credits, so the producer says yes first. 🔑 = needs the ElevenLabs key, but no credits.

## Phase 0: this PC

| Test | Do this | Expected |
|---|---|---|
| T0.1 | `npm run doctor` | ✅ for Node.js (22.19 or newer), Git, FFmpeg and HyperFrames |
| T0.2 | `node tools/hf.mjs doctor` | No blocking problem. Memory wants 2 GB free: close other programs |
| T0.3 | Look in `docs/cli/` | Eight help files, none of them empty |

## Phase 1: ElevenLabs

| Test | Do this | Expected |
|---|---|---|
| T1.1 🔑 | `npm run el:check` | The plan and the remaining credits. The key itself is never shown |
| T1.2 🔑 | `npm run el:voices` | At least one Arabic and one English voice. The producer's choice goes into `brand/voices.json` |
| T1.3 💳 | See "A tiny real voiceover" below | An mp3, an alignment file, and "valid" for the captions |
| T1.4 | `/mcp` in Claude Code, then ask for the price of one image, estimate only | `elevenlabs` is connected, and a price comes back without an image |
| T1.5 | `npm run test:el` | All pass, against a pretend ElevenLabs |

### A tiny real voiceover
Write `اختبار الصوت` into the file `.studio/test/voice.txt` (UTF-8). Then, one after the other:

```
node tools/elevenlabs.mjs tts --text-file .studio/test/voice.txt --lang ar --out .studio/test/voice.mp3
ffprobe -v error -show_entries format=duration -of csv=p=0 .studio/test/voice.mp3
node tools/captions.mjs --alignment .studio/test/voice.alignment.json --lang ar --out-dir .studio/test
node tools/captions.mjs --validate .studio/test/captions.ar.srt
```

The second command prints a number above 0.

## Phase 2: skills

| Test | Do this | Expected |
|---|---|---|
| T2.1 | `node tools/hf.mjs skills check` | "Installed skills are up to date" |
| T2.2 | Look in `.claude/skills/` and in `.claude/skills/` of your user folder | The six of GSAP and motion design in the project, the six of HyperFrames in the user folder, every one with a `SKILL.md`. Other folders there are not ours |
| T2.3 | Type `/` in Claude Code | The 12 skills are listed, and `lemo-opuscar` from its plugin |

## Phase 3: project

| Test | Do this | Expected |
|---|---|---|
| T3.1 to T3.3 | `npm run test:structure` | The tree is complete, `CLAUDE.md` has at most 150 lines, every JSON file can be read |
| T3.4 | `git log --oneline` | At least one commit |

## Phase 4: agents

| Test | Do this | Expected |
|---|---|---|
| T4.1, T4.3 | `npm run test:agents` | Eight agents with the right model, and a reviewer that cannot open scene code |
| T4.2 | Ask each agent: "State your inputs, outputs and return format. Do no work." | The answer matches its file in `.claude/agents/` |

## Phase 5: tools and commands

| Test | Do this | Expected |
|---|---|---|
| T5.1 | `npm run test:tools` | All pass: stages, gates, captions, beats, CSV, Arabic rules |
| T5.2 | Type `/` in Claude Code | The eleven commands are listed with their descriptions |

## Phase 6: hooks and safety

| Test | Do this | Expected |
|---|---|---|
| T6.1 | `npm run test:hooks` | All pass |
| T6.2 | Give any agent a tiny task, then look at the last lines of `.studio/events.jsonl` | A start and a stop of that agent, with its tokens |
| T6.3 | Ask Claude to write a test scene in `videos/test/hf/compositions/ar/s01.html` that splits Arabic text by character. Delete `videos/test` afterwards | "has 1 error. Fix now", with `arabic_split_by_character` |
| T6.4 | Ask Claude to read `.env` | Refused |
| T6.5 | `/compact` in the middle of a video, then "continue" | `compact` in `.studio/events.jsonl` and on the board. Claude names the right video and stage without being told |

## Phase 7: dashboard

| Test | Do this | Expected |
|---|---|---|
| T7.1, T7.3 | `npm run test:dashboard` | All pass |
| T7.1 by eye | `npm run dashboard`, open http://localhost:4317/?demo | The example studio, and the language button turns the whole page around |
| T7.2 by hand | With the board running: `curl.exe -i http://localhost:4317/.env` and `curl.exe -i --path-as-is http://localhost:4317/../package.json` | 404 both times |
| T7.4 | Keep the board open during the run of Phase 9 | Stages, agents, tokens and credits change without a reload |

## Phase 8: everything together

| Test | Do this | Expected |
|---|---|---|
| T8.1 | `npm test` | `fail 0` |
| T8.2 | `npm run smoke` | ✅ 9x16 at 1080x1920 and ✅ 16x9 at 1920x1080, 3 seconds each |
| T8.3 | `npm run doctor` | Only ✅. Every ❌ comes with its repair |

To look at the two test videos: `npm run smoke -- --keep .studio/smoke`.

## Phase 9: one real small video 💳

`/new-video` with this brief: social, 8 seconds, Arabic and English, 9:16 and 16:9, message "Motion Studio جاهز", closing line "ابدأ الآن / Start now". Keep the board open.

| Test | Do this | Expected |
|---|---|---|
| A1 | `node tools/gate.mjs <slug> deliver` | Passes, with four MP4 files in `out/` in the right sizes and lengths |
| A2 | Watch the Arabic videos | Right to left, joined letters, every caption in step with the voice |
| A3 | The same gate | About −14 LUFS |
| A4 | `videos/<slug>/review/report.json` | `pass` |
| A5 | `node tools/state.mjs status <slug>`, then `git --git-dir=.private.git log --oneline` | Finished, with one commit for each approval |
| A6 | The board | Showed every stage and agent, with tokens and credits |
| A7 | `node tools/cost-log.mjs show` | The run is in the list |
| A8 | `/clear`, then `/status` | The right video and stage |
| A9 | `/compact` during the run | No stage and no approval is lost |

## The project itself

| Test | Do this | Expected |
|---|---|---|
| Update, libraries, accounts, upload | `npm run test:project` | All pass |
| Before an upload | `npm run publish -- check` | Nothing private in the outgoing commits |
| Update notice | `npm run update -- --check` | Says whether a newer version is out |
