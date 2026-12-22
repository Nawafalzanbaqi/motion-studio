# storyboard.json

The single source of truth for one video. The storyboarder writes it. `tools/assemble.mjs` adds `timing` once the voiceover exists. Every other agent only reads it.

```json
{
  "slug": "coffee-launch",
  "preset": "social",
  "languages": ["ar", "en"],
  "aspects": ["9x16", "16x9"],
  "master": { "lang": "ar", "aspect": "9x16" },
  "music": { "prompt": "warm minimal pulse, light percussion", "bpm": 110 },
  "scenes": [
    {
      "id": "s01",
      "purpose": "hook",
      "duration_hint": 2.5,
      "text": {
        "ar": { "screen": ["قهوتك وصلت قبلك"], "voice": "قهوتك وصلت قبلك." },
        "en": { "screen": ["Coffee, already there"], "voice": "Your coffee got there first." }
      },
      "visuals": "One cup in the centre on the brand background, steam as thin lines",
      "motion": "The cup slides in from the reading side and lands in 0.5 s, then the line blurs in as a whole",
      "components": [],
      "assets": [{ "id": "cup", "kind": "image", "want": "white paper cup, front view, transparent background" }],
      "sfx": [{ "cue": "pop", "at": 0.5, "prompt": "short soft pop" }],
      "layout": { "16x9": "Cup on the reading side, text beside it", "9x16": "Text above, cup below" }
    }
  ],
  "timing": {
    "ar": { "total": 18.4, "scenes": { "s01": { "start": 0, "duration": 2.6 } } }
  }
}
```

## Rules
- Scene ids are `s01`, `s02` and so on, in playing order. Both languages use the same scenes.
- `voice` is what is spoken, `screen` is what is shown. Either can be empty, but not both.
- `duration_hint` is an estimate. After the voiceover exists, `timing.<lang>` is the only valid timing for that language.
- `at` in `sfx` is in seconds from the start of the scene.
- `components` holds entries like `{ "name": "cta", "values": { "ar": { "headline": "…", "action": "…" }, "en": { … } } }`. Names and values are in `components/README.md`.
- `layout` has one note for every aspect in `aspects`.
- Ads may add `hooks`: three scene objects with the ids `hook-a`, `hook-b` and `hook-c`. When the producer picks one, `state.mjs` puts it in the place of `s01`.

## Files made from it

| File | What |
|---|---|
| `audio/voice.<lang>.txt` | The `voice` lines, one paragraph per scene |
| `audio/voice.<lang>.mp3`, `audio/words.<lang>.json`, `audio/captions.<lang>.srt` | Voiceover, word times, subtitles |
| `audio/music.mp3`, `audio/sfx/<scene>-<cue>.mp3` | Music and effects |
| `assets/<id>.<ext>`, `assets/manifest.json` | Pictures, video, icons |
| `hf/compositions/<lang>/<scene>.html` | One scene in one language, for every aspect |
| `hf/compositions/<lang>/captions.html` | Captions in the picture |
| `hf/index.html` | The version being worked on. Generated, never edited by hand |

HyperFrames accepts only one `index.html` per project. `tools/assemble.mjs root <slug> <lang> <aspect>` writes it for the version you need, so the four versions share the same scenes.
