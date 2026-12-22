// brand/tokens.json -> components/shared/theme.css, so colours, fonts and safe areas are set in one place.
import path from 'node:path';
import { StudioError, isMain, projectRoot, readJson, runCli, writeFile } from './lib/common.mjs';

// Portrait values fit the area TikTok, Reels and Shorts all leave clear on 1080x1920, as `hyperframes check` measures it:
// 288-1248 px down, 120-888 px across, and only 120-780 px across below 840 px (TikTok's buttons).
// Landscape uses the 80% title-safe box. "stack" is a centred block, "low" is anything in the lower half.
const LAYOUT = {
  landscape: { 'safe-top': 108, 'safe-bottom': 108, 'safe-left': 192, 'safe-right': 192, 'stack-bottom': 108, 'low-left': 192, 'low-right': 192, 'caption-side': 192, 'caption-bottom': 100, title: 112, body: 52, small: 36, caption: 54 },
  portrait: { 'safe-top': 288, 'safe-bottom': 672, 'safe-left': 192, 'safe-right': 192, 'stack-bottom': 900, 'low-left': 120, 'low-right': 300, 'caption-side': 300, 'caption-bottom': 676, title: 104, body: 52, small: 38, caption: 56 },
};

function fontFaces({ family, files = {}, stand_in: standIn = {} }) {
  const own = Object.keys(files).length > 0;
  const weights = own ? files : standIn;
  return Object.entries(weights).flatMap(([weight, value]) => (own ? [value].flat() : [value]).map((source) => {
    const file = own ? path.basename(source.file ?? source) : null;
    const range = source.unicode_range ? `\n  unicode-range: ${source.unicode_range};` : '';
    return `@font-face {\n  font-family: "${family}";\n  font-weight: ${weight};\n  src: ${own ? `url("fonts/${file}") format("${path.extname(file) === '.woff2' ? 'woff2' : 'truetype'}")` : `local("${value}")`};${range}\n}`;
  }));
}

export function themeCss(tokens) {
  for (const [name, value] of Object.entries(tokens.colors)) {
    if (!/^#[0-9a-f]{6}$/i.test(value)) throw new StudioError(`brand/tokens.json: colour "${name}" must look like #1A2B3C`);
  }
  const lines = (values) => Object.entries(values).map(([name, value]) => `  --ms-${name}: ${value}px;`).join('\n');
  const colors = Object.entries(tokens.colors).map(([name, value]) => `  --ms-${name.replaceAll('_', '-')}: ${value};`).join('\n');
  return `/* Made by tools/theme.mjs from brand/tokens.json. Edit that file, then run: npm run theme */
${[...fontFaces(tokens.fonts.ar), ...fontFaces(tokens.fonts.en)].join('\n')}

:root {
${colors}
  --ms-font-ar: "${tokens.fonts.ar.family}", "${tokens.fonts.en.family}", sans-serif;
  --ms-font-en: "${tokens.fonts.en.family}", sans-serif;
  --ms-radius: ${tokens.radius_px}px;
${lines(LAYOUT.landscape)}
}

@media (orientation: portrait) {
  :root {
${lines(LAYOUT.portrait).replace(/^/gm, '  ')}
  }
}
`;
}

export async function main(argv) {
  if (argv.length) return console.log('Usage: npm run theme\n\nWrites components/shared/theme.css from brand/tokens.json.');
  const root = projectRoot();
  const file = path.join(root, 'components', 'shared', 'theme.css');
  writeFile(file, themeCss(readJson(path.join(root, 'brand', 'tokens.json'))));
  console.log(`Saved ${path.relative(root, file)}`);
}

if (isMain(import.meta.url)) await runCli(main);
