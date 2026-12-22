# Arabic rules

Read this before writing or building anything in Arabic.

## Direction
- Put `dir="rtl"` and `lang="ar"` on the element that holds the Arabic text.
- Use logical CSS: `inset-inline-start`, `padding-inline`, `text-align: start`. Do not use `left` and `right` for text layout.
- Mirror the layout and the direction of travel: lists, arrows, progress bars and slides start from the right. Do not mirror logos, photos, clocks or media controls.
- Never use `dir="auto"`. "Motion Studio جاهز" starts with a Latin word, so the browser would lay it out left to right.

## Animation
- Animate by word or by line. **Never by character:** Arabic letters join only inside one element, so splitting them breaks the word. Do not use SplitText `chars` on Arabic.
- When a line mixes Arabic with English words, keep the word `<span>`s as `display: inline` and animate colour or opacity only. `inline-block` words follow the right-to-left order one by one, so "Motion Studio" would read "Studio Motion".
- Join the words of a Latin name with `&nbsp;` ("Motion&nbsp;Studio"), so a line break never splits it.
- To move words with `x`, `y` or `scale`, wrap each Latin phrase in one `inline-block` span, or move the whole line.
- No `letter-spacing` on Arabic. It breaks the joins.

## Type
- Approved families: the `fonts.ar` entry in `brand/tokens.json` only. Options for the producer: IBM Plex Sans Arabic, Tajawal, Cairo.
- Line height 1.4 or more, so marks and descenders are not cut. Leave room above and below in any masked reveal.
- No italics and no all-caps styling. Use weight or the accent colour for emphasis.
- Smallest size in 9:16: 38 px. Captions: 56 px.

## Text
- The Arabic script is an original, not a translation. Same message and facts, its own hook and rhythm.
- Clear modern Arabic unless the brief names a dialect.
- Numerals: `0-9` by default. One system per video. Write numbers as words in the voiceover script.
- Punctuation: ، ؛ ؟. Use tashkeel only where a word could be misread or mispronounced.
- Brand names and hard words go into `brand/pronunciation.json`.

## Captions
- Word timing comes from `tools/captions.mjs`. Do not estimate it.
- Words appear from right to left, one group at a time. In the picture: at most 5 words and 30 characters, so 9:16 stays within two lines. In the SRT file: at most 7 words and 38 characters.
- `components/captions-ar/` follows these rules. Use it instead of writing new captions.
