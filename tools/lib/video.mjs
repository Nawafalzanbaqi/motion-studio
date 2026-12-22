// Everything the tools share about one video: its files, stages, storyboard rules and outside programs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { StudioError, projectRoot, readJson } from './common.mjs';

export const STAGES = ['brief', 'script', 'storyboard', 'audio', 'scenes', 'check', 'qa', 'render', 'adapt', 'deliver'];
export const LANGUAGES = ['ar', 'en'];
export const SIZES = { '16x9': { width: 1920, height: 1080, name: 'landscape' }, '9x16': { width: 1080, height: 1920, name: 'portrait' } };
export const HOOKS = ['hook-a', 'hook-b', 'hook-c'];
export const FPS = 30;
export const WORDS_PER_SECOND = { ar: 2.3, en: 2.5 };

export const toFrame = (seconds) => Math.round((Math.round(seconds * FPS) / FPS) * 1000) / 1000;
export const countWords = (text) => (String(text ?? '').match(/[\p{L}\p{N}][^\s]*/gu) ?? []).length;
/** Time a viewer needs for a line: 0.5 s plus 0.3 s a word (docs/platforms.md). */
export const readingSeconds = (text) => (countWords(text) ? 0.5 + 0.3 * countWords(text) : 0);
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function checkSlug(slug) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? '') || slug.length > 50) {
    throw new StudioError(`Bad video name "${slug ?? ''}". Use small English letters, numbers and dashes, for example coffee-launch`);
  }
  return slug;
}

export const oneOf = (value, allowed, what) => {
  if (!allowed.includes(value)) throw new StudioError(`${what} must be one of: ${allowed.join(', ')}. Got "${value ?? ''}"`);
  return value;
};

export function listOf(text, allowed, what) {
  const items = [...new Set(String(text).split(',').map((item) => item.trim()).filter(Boolean))];
  if (!items.length) throw new StudioError(`${what} is empty`);
  return items.map((item) => oneOf(item, allowed, what));
}

/** Paths of one video. `at` joins below the video folder. */
export function video(slug, root = projectRoot()) {
  const dir = path.join(root, 'videos', checkSlug(slug));
  const at = (...parts) => path.join(dir, ...parts);
  return {
    slug, root, dir, at,
    exists: () => fs.existsSync(at('state.json')),
    state: () => {
      if (!fs.existsSync(at('state.json'))) throw new StudioError(`No video called "${slug}". Run: node tools/state.mjs status`);
      return readJson(at('state.json'));
    },
    storyboard: () => readJson(at('storyboard.json')),
    preset: (state) => readJson(path.join(root, 'presets', `${state.preset}.json`)),
    output: (lang, aspect) => at('out', `${slug}_${lang}_${aspect}.mp4`),
  };
}

export function allVideos(root = projectRoot()) {
  const dir = path.join(root, 'videos');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'state.json')))
    .map((entry) => readJson(path.join(dir, entry.name, 'state.json')))
    .sort((a, b) => (a.updated < b.updated ? 1 : -1));
}

/** The version hf/index.html currently holds, for example { lang: 'ar', aspect: '9x16', name: 'ar_9x16' }. */
export function currentVariant(v) {
  const file = v.at('hf', 'index.html');
  const name = fs.existsSync(file) ? /data-variant="([a-z]{2}_\d+x\d+)"/.exec(fs.readFileSync(file, 'utf8'))?.[1] : null;
  if (!name) throw new StudioError(`hf/index.html is missing. Run: node tools/assemble.mjs root ${v.slug} <lang> <aspect>`);
  const [lang, aspect] = name.split('_');
  return { lang, aspect, name };
}

/** Problems in a storyboard, as plain sentences. An empty list means it follows docs/storyboard.md. */
export function storyboardProblems(sb, { languages = sb?.languages ?? [], aspects = sb?.aspects ?? [] } = {}) {
  const problems = [];
  const say = (ok, message) => ok || problems.push(message);
  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
  if (!sb || typeof sb !== 'object') return ['The storyboard is empty'];
  for (const lang of languages) say(sb.languages?.includes(lang), `languages does not include ${lang}`);
  for (const aspect of aspects) say(sb.aspects?.includes(aspect), `aspects does not include ${aspect}`);
  say(languages.includes(sb.master?.lang) && aspects.includes(sb.master?.aspect), 'master must name a language and an aspect of this video');
  if (sb.music) say(sb.music.prompt && isNumber(sb.music.bpm) && sb.music.bpm >= 40 && sb.music.bpm <= 220, 'music needs a prompt and a bpm between 40 and 220');
  if (!Array.isArray(sb.scenes) || !sb.scenes.length) return [...problems, 'There are no scenes'];
  if (sb.hooks) say(HOOKS.every((id, i) => sb.hooks[i]?.id === id) && sb.hooks.length === 3, `hooks must be exactly ${HOOKS.join(', ')}`);
  sb.scenes.forEach((scene, i) => {
    const expected = `s${String(i + 1).padStart(2, '0')}`;
    say(scene.id === expected, `Scene ${i + 1} must have the id ${expected}, it has "${scene.id}"`);
  });
  for (const scene of [...sb.scenes, ...(sb.hooks ?? [])]) {
    const at = `Scene ${scene.id}:`;
    say(scene.purpose, `${at} purpose is missing`);
    say(isNumber(scene.duration_hint) && scene.duration_hint > 0, `${at} duration_hint must be a number above 0`);
    say(scene.visuals && scene.motion, `${at} visuals and motion are both needed`);
    for (const lang of languages) {
      const text = scene.text?.[lang];
      say(Array.isArray(text?.screen) && typeof text?.voice === 'string', `${at} text.${lang} needs screen (a list) and voice (a text)`);
      say(text?.voice?.trim() || text?.screen?.some?.((line) => line.trim()), `${at} text.${lang} has neither voice nor screen text`);
    }
    for (const aspect of aspects) say(scene.layout?.[aspect], `${at} layout note for ${aspect} is missing`);
    for (const cue of scene.sfx ?? []) say(cue.cue && cue.prompt && isNumber(cue.at) && cue.at >= 0, `${at} every sound needs cue, prompt and at`);
    for (const asset of scene.assets ?? []) say(asset.id && asset.kind && asset.want, `${at} every asset needs id, kind and want`);
    for (const component of scene.components ?? []) say(component.name && component.values, `${at} every component needs name and values`);
  }
  return problems;
}

export const hasVoice = (sb, lang) => sb.scenes.some((scene) => scene.text?.[lang]?.voice?.trim());
export const wantsCaptions = (sb, preset) => sb.captions ?? preset.captions === 'always';

// ---- outside programs ----

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error?.code === 'ENOENT') throw new StudioError(`${command} was not found. Install it or restart the app`);
  if (result.error) throw new StudioError(`${command} failed: ${result.error.message}`);
  return result;
}

/** The copy npx already downloaded. Starting it directly takes 2 s, through npx 5 to 13 s. */
function installedHyperframes() {
  const cache = path.join(process.env.npm_config_cache ?? path.join(process.env.LOCALAPPDATA ?? '', 'npm-cache'), '_npx');
  if (!fs.existsSync(cache)) return null;
  const copies = fs.readdirSync(cache).flatMap((name) => {
    const dir = path.join(cache, name, 'node_modules', 'hyperframes');
    const file = path.join(dir, 'bin', 'hyperframes.mjs');
    return fs.existsSync(file) ? [{ file, version: readJson(path.join(dir, 'package.json')).version }] : [];
  });
  return copies.sort((x, y) => y.version.localeCompare(x.version, 'en', { numeric: true }))[0]?.file ?? null;
}

/** Runs the HyperFrames CLI. npx is a .cmd file on Windows, so it needs the shell and quoted values. */
export function hyperframes(args, timeout = 5 * 60 * 1000) {
  const options = { timeout, env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', NO_COLOR: '1' } };
  const file = installedHyperframes();
  if (file) return run(process.execPath, [file, ...args], options);
  const quoted = args.map((arg) => (/^[\w.,:=/\\-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '')}"`)).join(' ');
  return run(`npx hyperframes ${quoted}`, undefined, { ...options, shell: true });
}

/** Saves only this video and the lessons in git. Never throws: an approval counts even when git has a problem. */
export function commitVideo(slug, message, root = projectRoot()) {
  const git = (...args) => run('git', ['-C', root, ...args]);
  const paths = [`videos/${checkSlug(slug)}`, 'docs/lessons.md'].filter((item) => fs.existsSync(path.join(root, item)));
  try {
    for (const args of [['add', '--', ...paths], ['commit', '-q', '-m', message, '--', ...paths]]) {
      const { status, stdout, stderr } = git(...args);
      if (status !== 0) return { ok: false, message: (stderr || stdout).trim().split('\n').at(-1) };
    }
    return { ok: true, message, commit: git('rev-parse', '--short', 'HEAD').stdout.trim() };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

export function hyperframesJson(args, timeout) {
  const { stdout, stderr } = hyperframes([...args, '--json'], timeout);
  try {
    return JSON.parse(stdout.slice(stdout.indexOf('{')));
  } catch {
    throw new StudioError(`HyperFrames ${args[0]} gave no result: ${(stderr || stdout).trim().split('\n').slice(-3).join(' ').slice(0, 400)}`);
  }
}

export function probe(file) {
  const { status, stdout, stderr } = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate:format=duration', '-of', 'json', file]);
  if (status !== 0) throw new StudioError(`Cannot read ${path.basename(file)}: ${stderr.trim().split('\n')[0]}`);
  const { streams = [], format = {} } = JSON.parse(stdout);
  const picture = streams.find((stream) => stream.codec_type === 'video');
  const [top, bottom] = (picture?.r_frame_rate ?? '0/1').split('/').map(Number);
  return { duration: Number(format.duration), width: picture?.width, height: picture?.height, fps: top / bottom, audio: streams.some((s) => s.codec_type === 'audio') };
}

/** Integrated loudness in LUFS. */
export function loudness(file) {
  const { stderr } = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-']);
  const value = Number(/"input_i"\s*:\s*"(-?[\d.]+)"/.exec(stderr)?.[1] ?? NaN);
  if (Number.isNaN(value)) throw new StudioError(`Cannot measure the loudness of ${path.basename(file)}`);
  return value;
}

// ---- command line ----

/** parseArgs with --json and --help on every tool. Returns null after printing help. */
export function cli(argv, help, options = {}) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, ...Object.fromEntries(Object.entries(options).map(([name, type]) => [name, { type }])) },
  });
  if (values.help || !argv.length) {
    console.log(help);
    return null;
  }
  return { values, positionals, print: (data, text) => console.log(values.json ? JSON.stringify(data, null, 2) : text) };
}
