// The cheap check before the visual review: "hyperframes check" plus the Arabic and brand rules of this studio.
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, readJson, readText, runCli, writeJson } from './lib/common.mjs';
import { cli, currentVariant, hyperframesJson, video } from './lib/video.mjs';

const ARABIC = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
const HAS_ARABIC = new RegExp(`[${ARABIC}]`);
const VOID = new Set(['br', 'img', 'input', 'link', 'meta', 'hr', 'source', 'wbr', 'area', 'base', 'col', 'embed', 'track']);

// Ways to cut a text into single characters. Splitting into words or lines is fine.
const CHARACTER_SPLITS = [
  /SplitText[\s\S]{0,300}?\bchars\b/,
  /\.split\(\s*(?:""|''|``|\/(?:\(\?:\)|\(\?!\^\)|)\/[a-z]*)\s*\)/,
  /\[\s*\.\.\.\s*(?:[\w$.()"'`#\[\]-]*\.(?:textContent|innerText)|(?:text|word|str|string|line|title|label))\s*\]/,
  /Array\.from\(\s*(?:[^),]*\.(?:textContent|innerText)|(?:text|word|str|string|line|title|label))\s*[,)]/,
  /granularity:\s*["']grapheme["']/,
];
const LETTER = `[${ARABIC}][\\u064B-\\u065F\\u0670]*`;
const LETTER_ELEMENTS = new RegExp(`(?:<(\\w+)[^>]*>\\s*${LETTER}\\s*</\\1>\\s*){2,}`);

/** Arabic text whose nearest dir attribute is not rtl. Returns the first few words of each. */
export function wrongDirection(html) {
  const wrong = [];
  const stack = [];
  const plain = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  for (const [, tag, text] of plain.matchAll(/<([^>]+)>|([^<]+)/g)) {
    if (tag) {
      const name = /^\/?\s*([\w-]+)/.exec(tag)?.[1].toLowerCase();
      if (!name) continue;
      if (tag.startsWith('/')) {
        const open = stack.findLastIndex((item) => item.name === name);
        if (open >= 0) stack.length = open;
      } else if (!VOID.has(name) && !tag.endsWith('/')) {
        stack.push({ name, dir: /\bdir\s*=\s*["']?(\w+)/i.exec(tag)?.[1].toLowerCase() ?? stack.at(-1)?.dir });
      }
    } else if (HAS_ARABIC.test(text) && stack.at(-1)?.dir !== 'rtl') wrong.push(text.trim().slice(0, 40));
  }
  return wrong;
}

/** Studio rules for one scene file -> [{ code, message }]. */
export function sceneProblems(html, { families = [] } = {}) {
  const problems = [];
  const add = (code, message) => problems.push({ code, message });
  const code = html.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const arabic = HAS_ARABIC.test(code) || /\blang=["']ar["']/.test(code);

  if (arabic) {
    if (CHARACTER_SPLITS.some((pattern) => pattern.test(code)) || LETTER_ELEMENTS.test(code)) {
      add('arabic_split_by_character', 'Arabic text is split into single letters, which breaks the word. Animate by word or line.');
    }
    const wrong = wrongDirection(code);
    if (wrong.length) add('arabic_direction', `Arabic text without dir="rtl": ${wrong.slice(0, 3).join(' | ')}`);
    if (/\bdir=["']auto["']/.test(code)) add('arabic_direction_auto', 'dir="auto" lays out lines that start with a Latin word from left to right. Use dir="rtl".');
    if (/letter-?spacing["']?\s*:(?!\s*["']?(?:0(?:px|em|rem)?|normal)\s*["',;}])/i.test(code)) add('arabic_letter_spacing', 'letter-spacing pulls joined Arabic letters apart. Remove it.');
  }
  for (const [, value] of code.matchAll(/font-family\s*:\s*([^;}]+)/g)) {
    const names = value.split(',').map((name) => name.trim().replace(/["']/g, ''));
    if (!/^(var\(--ms-font-(ar|en)\)?|inherit)/.test(names[0]) && !families.includes(names[0])) add('font_not_approved', `Font "${names[0]}" is not in brand/tokens.json. Use var(--ms-font-ar) or var(--ms-font-en).`);
  }
  if (/<div id="root"[^>]*\bdata-(width|height)=/.test(code)) add('fixed_size', 'data-width or data-height on #root breaks the other aspect. Remove it.');
  return problems;
}

/** HyperFrames warnings that are errors for us. Captions follow the voice, so their reading time is not ours to change. */
function isStrict(finding, aspect) {
  const captions = /captions(-\w+)?\.html$/.test(finding.sourceFile ?? '');
  if (finding.code === 'line_unread') return !captions;
  return aspect === '9x16' && ['outside_safe_zone', 'text_below_floor'].includes(finding.code);
}

/** Expected in this studio: the scenes of the other language are in the folder too, and captions have many blocks. */
const isNoise = (finding, lang) => (finding.code === 'composition_unmounted' && !(finding.sourceFile ?? '').replaceAll('\\', '/').includes(`compositions/${lang}/`))
  || (finding.code === 'timeline_track_too_dense' && /captions\.html$/.test(finding.sourceFile ?? ''));

export function judge(report, aspect, lang = 'ar') {
  const findings = ['lint', 'runtime', 'layout', 'motion', 'contrast', 'craft', 'audio'].flatMap((part) => report[part]?.findings ?? []);
  const errors = [];
  const warnings = [];
  for (const f of findings) {
    if (f.severity === 'info' || isNoise(f, lang)) continue;
    const item = { code: f.code, file: path.basename(f.sourceFile ?? ''), selector: f.selector, time: f.time, message: f.message, fix: f.fixHint };
    (f.severity === 'error' || isStrict(f, aspect) ? errors : warnings).push(item);
  }
  return { errors, warnings };
}

export function runCheck(slug, { root, checker = (dir) => hyperframesJson(['check', dir]) } = {}) {
  const v = video(slug, root);
  const { lang, aspect, name } = currentVariant(v);
  const tokens = readJson(path.join(v.root, 'brand', 'tokens.json'));
  const families = [tokens.fonts.ar.family, tokens.fonts.en.family];
  const dir = v.at('hf', 'compositions', lang);
  if (!fs.existsSync(dir)) throw new StudioError(`There are no ${lang} scenes yet`);
  const { errors, warnings } = judge(checker(v.at('hf')), aspect, lang);
  for (const file of fs.readdirSync(dir).filter((item) => item.endsWith('.html'))) {
    errors.push(...sceneProblems(readText(path.join(dir, file)), { families }).map((problem) => ({ ...problem, file })));
  }
  if (lang === 'ar' && !Object.keys(tokens.fonts.ar.files ?? {}).length) {
    warnings.push({ code: 'arabic_font_missing', file: 'brand/tokens.json', message: `The files of ${tokens.fonts.ar.family} are not in the project. A stand-in font is used.` });
  }
  const report = { ok: errors.length === 0, variant: name, checked_at: new Date().toISOString(), errors, warnings };
  writeJson(v.at('review', `check.${name}.json`), report);
  return report;
}

const HELP = `Usage: node tools/check.mjs <slug> [--json]

Checks the version in hf/index.html and writes review/check.<lang>_<aspect>.json.
Exit code: 0 no errors, 1 errors.`;

export async function main(argv) {
  const args = cli(argv, HELP);
  if (!args) return;
  const report = runCheck(args.positionals[0]);
  const line = (kind) => (item) => `  ${kind} ${item.code} ${item.file}${item.time !== undefined ? ` at ${item.time} s` : ''}: ${String(item.message).slice(0, 220)}`;
  args.print(report, [`Check ${report.variant}: ${report.ok ? 'no errors' : `${report.errors.length} errors`}, ${report.warnings.length} warnings`, ...report.errors.map(line('ERROR')), ...report.warnings.slice(0, 8).map(line('warn '))].join('\n'));
  if (!report.ok) process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
