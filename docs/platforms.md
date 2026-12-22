# Sizes, safe areas and exports

## Frame sizes

| Name | Size | Used for |
|---|---|---|
| `16x9` | 1920×1080, 30 fps | YouTube, website, presentations |
| `9x16` | 1080×1920, 30 fps | Reels, TikTok, Shorts, Stories |

A scene is built once. The two sizes differ through the CSS variables in `components/shared/theme.css`, never through two builds.

## Safe areas (all text and the product stay inside)

| | Top | Bottom | Left | Right |
|---|---|---|---|---|
| 9:16, upper half | 288 px (15 %) | | 120 px | 192 px |
| 9:16, below 840 px | | 672 px (35 %) | 120 px | 300 px |
| 16:9 | 108 px (10 %) | 108 px (10 %) | 192 px | 192 px |

- The 9:16 values are the area that TikTok, Reels and Shorts all leave clear. `hyperframes check` measures text against it (`outside_safe_zone`). They are stricter than the 12 % top and 20 % bottom in the first brief.
- The right side is narrower below 840 px because the TikTok buttons are wider there. Centred text in that part is at most 480 px wide.
- The CSS variables already hold these limits: `--ms-safe-*` and `--ms-stack-bottom` for centred blocks, `--ms-low-*` for the lower half, `--ms-caption-*` for captions.
- Outside the safe area only background and decoration are allowed.
- For one platform only: `node tools/hf.mjs check --safe-zone tiktok`, `reels` or `shorts`.
- 16:9 captions may sit lower than other text, 100 px from the bottom.

## Durations

| Preset | Range | Hook |
|---|---|---|
| ad | 15–30 s | within 2 s |
| social | 15–60 s | on the first frame |
| product | 30–90 s | within 3 s |
| explainer | 60–120 s | within 5 s |

`presets/*.json` holds the real values. The brief may override them.

## Reading time

A line stays on screen for at least 0.5 s plus 0.3 s for each word. The last line of the video stays for at least 2 s.

## Export

- Video: MP4, H.264, 30 fps, `-q delivery`. Audio: AAC, 48 kHz.
- Loudness: −14 LUFS, true peak at most −1 dBTP. `hyperframes normalize-audio` only matches one clip to another, so the final level is set with the FFmpeg `loudnorm` filter.
- YouTube thumbnail: 1280×720, under 2 MB. Reel cover: 1080×1920, with the title inside the middle square.
- Captions: one SRT file per language, UTF-8.
