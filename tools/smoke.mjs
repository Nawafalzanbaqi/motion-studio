// A real render from start to end, small and free: a 3-second Arabic scene in both sizes, in a temp folder.
// It shows that HyperFrames, Chrome, FFmpeg, GSAP and Arabic text work together on this PC. Run it after changing a library.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StudioError, isMain, readJson, runCli, writeFile } from './lib/common.mjs';
import { libraryVersions } from './lib/libraries.mjs';
import { SIZES, cli, hyperframes, hyperframesJson, oneOf, probe } from './lib/video.mjs';
import { themeCss } from './theme.mjs';

const SECONDS = 3;
const WORDS = ['الاستوديو', 'جاهز', 'للعمل'];

const scene = ({ width, height }, gsap) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=${width}, height=${height}">
<title>Smoke test</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@${gsap}/dist/gsap.min.js"></script>
<link rel="stylesheet" href="assets/theme.css">
<style>
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: var(--ms-bg); }
  #root { position: relative; width: ${width}px; height: ${height}px; background: var(--ms-bg); font-family: var(--ms-font-ar); }
  #scene { position: absolute; inset: 0; }
  #line { position: absolute; left: var(--ms-low-left); right: var(--ms-low-right); top: 38%; margin: 0; color: var(--ms-ink); font-size: var(--ms-title); font-weight: 700; line-height: 1.4; text-align: center; }
  #line span { display: inline-block; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${SECONDS}" data-width="${width}" data-height="${height}">
  <section id="scene" class="clip" data-start="0" data-duration="${SECONDS}" data-track-index="0">
    <h1 id="line" dir="rtl" lang="ar">${WORDS.map((word) => `<span>${word}</span>`).join(' ')}</h1>
  </section>
</div>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  tl.from('#line span', { opacity: 0, y: 40, duration: 0.4, ease: 'power2.out', stagger: 0.15 }, 0.1);
  window.__timelines.main = tl;
</script>
</body>
</html>
`;

/** One size: init, scene, check, draft render, measured result. Throws at the first step that fails. */
export function smoke(aspect, dir, say = () => {}) {
  const { width, height, name } = SIZES[aspect];
  const project = path.join(dir, `smoke-${name}`);
  const step = (label, work) => {
    const started = Date.now();
    const result = work();
    say(`  ${label} (${Math.round((Date.now() - started) / 1000)} s)`);
    return result;
  };
  step('new project', () => {
    const { status, stdout, stderr } = hyperframes(['init', project, '--example', 'blank', '--resolution', name, '--non-interactive', '--skip-skills']);
    if (status !== 0 || !fs.existsSync(path.join(project, 'index.html'))) throw new StudioError(`${aspect}: "init" failed: ${(stderr || stdout).trim().slice(-300)}`);
  });
  const tokens = readJson(path.join(import.meta.dirname, '..', 'templates', 'brand', 'tokens.json'));
  writeFile(path.join(project, 'assets', 'theme.css'), themeCss(tokens));
  writeFile(path.join(project, 'index.html'), scene({ width, height }, libraryVersions().gsap.version));
  step('check', () => {
    const report = hyperframesJson(['check', project]);
    if (!report.ok) throw new StudioError(`${aspect}: the check found a problem: ${JSON.stringify(report).slice(0, 600)}`);
  });
  const file = path.join(dir, `${name}.mp4`);
  step('draft render', () => {
    const { status, stdout, stderr } = hyperframes(['render', project, '-q', 'draft', '-o', file], 8 * 60_000);
    if (status !== 0 || !fs.existsSync(file)) throw new StudioError(`${aspect}: the render failed: ${(stderr || stdout).trim().slice(-400)}`);
  });
  const found = probe(file);
  if (found.width !== width || found.height !== height) throw new StudioError(`${aspect}: the video is ${found.width}x${found.height}, not ${width}x${height}`);
  if (Math.abs(found.duration - SECONDS) > 0.2) throw new StudioError(`${aspect}: the video lasts ${found.duration} s, not ${SECONDS} s`);
  return { aspect, file, ...found, bytes: fs.statSync(file).size };
}

const HELP = `Usage: npm run smoke [-- 9x16 | 16x9] [--keep <folder>]

Renders a 3-second Arabic scene in both sizes and measures the result. Uses no credits and no tokens.
  --keep   copies the two videos to this folder. Without it everything is deleted at the end

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['all'], HELP, { keep: 'string' });
  if (!args) return;
  const [which = 'all'] = args.positionals;
  oneOf(which, ['all', ...Object.keys(SIZES)], 'Size');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-smoke-'));
  try {
    const results = [];
    // One after the other: two browsers at once need more memory than a small PC has.
    for (const aspect of which === 'all' ? ['9x16', '16x9'] : [which]) {
      if (!args.values.json) console.log(`${aspect}:`);
      results.push(smoke(aspect, dir, args.values.json ? undefined : console.log));
      if (args.values.keep) {
        fs.mkdirSync(args.values.keep, { recursive: true });
        fs.copyFileSync(results.at(-1).file, path.join(args.values.keep, path.basename(results.at(-1).file)));
      }
    }
    args.print(results, results.map((r) => `✅ ${r.aspect}: ${r.width}x${r.height}, ${r.duration.toFixed(2)} s, ${(r.bytes / 1024).toFixed(0)} KB`).join('\n'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (isMain(import.meta.url)) await runCli(main);
