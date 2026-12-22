# Components

Reusable HyperFrames sub-compositions. All of them take colours, fonts, sizes and safe areas from `shared/theme.css`, so one file works in 16:9 and 9:16.

| Component | Variables (`data-variable-values`) | Notes |
|---|---|---|
| `logo-reveal` | `lang`, `name`, `tagline` | Uses a plain shape until the logo exists |
| `lower-third` | `lang`, `title`, `subtitle`, `hold` | Set `hold` to the same seconds as the host's `data-duration`. Enters from the reading side |
| `cta` | `lang`, `headline`, `action`, `note` | `note` is a link or handle and always runs left to right |
| `captions-ar`, `captions-en` | none | Replace the blocks between `groups:start` and `groups:end`. `data-at` is the second each word is spoken |

## Use one in a video
1. Copy `shared/theme.css` to `hf/assets/theme.css`, the files in `brand/fonts/` to `hf/assets/fonts/`, and the component to `hf/compositions/`.
2. Load the theme in the root file: `<link rel="stylesheet" href="assets/theme.css">`.
3. Mount it. The host carries the frame size:

```html
<div id="cta" data-composition-id="cta" data-composition-src="compositions/cta.html"
     data-start="11" data-duration="3" data-track-index="1" data-track-kind="graphics"
     data-width="1080" data-height="1920"
     data-variable-values='{"lang":"en","headline":"Ready?","action":"Start now","note":"example.com"}'></div>
```

## Rules
- Do not put `data-width` or `data-height` on the component's own `#root`. A fixed size there breaks the other aspect.
- Do not edit `shared/theme.css` by hand. Change `brand/tokens.json` and run `npm run theme`.
- Put the captions host on its own track with `data-track-kind="captions"`.
- After a change, check the component in both sizes.
