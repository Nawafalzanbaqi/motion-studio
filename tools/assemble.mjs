// Turns storyboard.json into what the other tools need: voice text, scene times, captions and hf/index.html.
import fs from 'node:fs';
import path from 'node:path';
import { fillCaptions, toSrt, toCues, toWords, validateSrt } from './captions.mjs';
import { libraryVersions } from './lib/libraries.mjs';
import { StudioError, isMain, readJson, readText, runCli, writeFile, writeJson } from './lib/common.mjs';
import { LANGUAGES, SIZES, cli, escapeHtml, hasVoice, oneOf, readingSeconds, storyboardProblems, toFrame, video, wantsCaptions } from './lib/video.mjs';

const LEAD = 0.15; // a scene appears slightly before its first word
const TAIL = 0.8; // silence after the last word
const LAST_HOLD = 2; // the last line stays readable at least this long
const ENTRANCE = 0.4; // a line is not readable yet while it comes in
const VOLUME = { voice: 1, musicUnderVoice: 0.14, musicAlone: 0.6, sfx: 0.5 };
const round = (seconds) => Math.round(seconds * 1000) / 1000;

export const voiceText = (sb, lang) => sb.scenes.map((scene) => scene.text[lang].voice.trim()).filter(Boolean).join('\n\n');

/** Counts words the way captions.mjs does, so the storyboard and the voiceover can be matched word by word. */
function spokenWords(text) {
  if (!text.trim()) return 0;
  const characters = [...text];
  return toWords({ characters, character_start_times_seconds: characters.map((_, i) => i), character_end_times_seconds: characters.map((_, i) => i + 1) }).length;
}

const minimumSeconds = (scene, lang, isLast) => {
  const reading = Math.max(0, ...scene.text[lang].screen.map(readingSeconds));
  return Math.max(reading, isLast ? LAST_HOLD : 0, 0.1) + ENTRANCE;
};

/**
 * Scene times from the voiceover of the same language. Scenes without voice, and scenes whose text needs longer
 * than the voice, get a pause: the voiceover is then played in parts (`voice`).
 */
export function buildTiming(sb, lang, words = []) {
  const counts = sb.scenes.map((scene) => spokenWords(scene.text[lang].voice));
  const expected = counts.reduce((sum, n) => sum + n, 0);
  if (expected !== words.length) {
    throw new StudioError(`The ${lang} voiceover has ${words.length} words, the storyboard has ${expected}. Make the voiceover again from the current storyboard`);
  }
  const scenes = {};
  const voice = [];
  const placed = [];
  let clock = 0; // time in the video
  let next = 0; // first word of the current scene
  let from = 0; // where the current scene starts in the audio file
  let part = null; // stretch of the voiceover that plays without a pause
  sb.scenes.forEach((scene, i) => {
    const isLast = i === sb.scenes.length - 1;
    const start = clock;
    const minimum = minimumSeconds(scene, lang, isLast);
    if (!counts[i]) {
      clock = toFrame(start + Math.max(scene.duration_hint, minimum));
      part = null;
    } else {
      const spoken = words.slice(next, next + counts[i]);
      const following = words[next + counts[i]];
      const end = spoken.at(-1).end;
      const cut = following ? Math.max(end, following.start - LEAD) : end + TAIL;
      if (!part) voice.push((part = { start, media_start: from, duration: 0 }));
      const offset = part.start - part.media_start; // video time minus audio time, the same for the whole part
      for (const word of spoken) placed.push({ ...word, scene: scene.id, at: round(word.start + offset), until: round(word.end + offset) });
      part.duration = (following ? cut : end + 0.2) - part.media_start;
      clock = toFrame(Math.max(cut + offset, start + minimum));
      if (cut + offset < start + minimum - 0.001) part = null; // the text needs longer than the voice: pause
      from = cut;
      next += counts[i];
    }
    scenes[scene.id] = { start, duration: round(clock - start) };
  });
  return {
    timing: { total: clock, scenes, voice: voice.map((part) => ({ start: round(part.start), media_start: round(part.media_start), duration: round(part.duration) })) },
    words: placed,
  };
}

function copyChanged(from, to) {
  if (!fs.existsSync(from)) return;
  for (const entry of fs.readdirSync(from, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || entry.name.startsWith('.') || entry.name === 'manifest.json') continue;
    const source = path.join(entry.parentPath, entry.name);
    const target = path.join(to, path.relative(from, source));
    const [a, b] = [fs.statSync(source), fs.existsSync(target) ? fs.statSync(target) : null];
    if (b && a.size === b.size && a.mtimeMs <= b.mtimeMs) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
}

/** The root file HyperFrames plays: scenes, captions and sound of one version. `only` shows a single scene without sound. */
export function rootHtml(sb, { lang, aspect, title, captions, sounds = {}, music, only }) {
  const { width, height, name } = SIZES[aspect];
  const timing = only ? { total: only.duration_hint, voice: [], scenes: { [only.id]: { start: 0, duration: only.duration_hint } } } : sb.timing[lang];
  const scenes = only ? [only] : sb.scenes;
  const host = (id, file, time, track, kind) => `      <div id="${id}" data-composition-id="${id}" data-composition-src="compositions/${lang}/${file}.html" data-start="${time.start}" data-duration="${time.duration}" data-track-index="${track}" data-track-kind="${kind}" data-width="${width}" data-height="${height}"></div>`;
  const audio = (id, file, start, duration, track, volume, extra = '') => `      <audio id="${id}" class="clip" src="assets/audio/${file}" data-start="${round(start)}"${duration ? ` data-duration="${round(duration)}"` : ''} data-track-index="${track}" data-volume="${volume}"${extra}></audio>`;
  const lines = scenes.map((scene) => host(`${scene.id}-${lang}`, scene.id, timing.scenes[scene.id], 1, 'graphics'));
  if (captions && !only) lines.push(host(`captions-${lang}`, 'captions', { start: 0, duration: timing.total }, 2, 'captions'));
  if (!only) {
    timing.voice.forEach((part, i) => lines.push(audio(`voice-${i + 1}`, `voice.${lang}.mp3`, part.start, part.duration, 10, VOLUME.voice, ` data-media-start="${part.media_start}"`)));
    let count = 0;
    for (const scene of scenes) for (const cue of scene.sfx ?? []) if (sounds[`${scene.id}-${cue.cue}`]) lines.push(audio(`sfx-${++count}`, `sfx/${sounds[`${scene.id}-${cue.cue}`]}`, timing.scenes[scene.id].start + cue.at, null, 11, VOLUME.sfx));
    if (music) lines.push(audio('music', 'music.mp3', 0, timing.total, 12, timing.voice.length ? VOLUME.musicUnderVoice : VOLUME.musicAlone, ' data-fade-in="0.2" data-fade-out="1"'));
  }
  return `<!doctype html>
<!-- Made by tools/assemble.mjs from storyboard.json. Do not edit: it is written again for every version. -->
<html lang="${lang}" data-resolution="${name}" data-variant="${lang}_${aspect}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <title>${escapeHtml(title)}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@${libraryVersions().gsap.version}/dist/gsap.min.js"></script>
    <link rel="stylesheet" href="assets/theme.css" />
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: var(--ms-bg); }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${timing.total}" data-width="${width}" data-height="${height}">
${lines.join('\n')}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
}

function checkedStoryboard(v) {
  const sb = v.storyboard();
  const problems = storyboardProblems(sb);
  if (problems.length) throw new StudioError(`storyboard.json needs fixing: ${problems.slice(0, 5).join('; ')}`);
  return sb;
}

function makeVoice(v, lang) {
  const text = voiceText(checkedStoryboard(v), lang);
  if (!text) return { file: null, note: `No voice in ${lang}: captions and voiceover are not needed` };
  const file = v.at('audio', `voice.${lang}.txt`);
  writeFile(file, text + '\n');
  return { file, characters: text.length };
}

function makeTiming(v, lang) {
  const sb = checkedStoryboard(v);
  const spoken = hasVoice(sb, lang);
  const wordsFile = v.at('audio', `words.${lang}.json`);
  if (spoken && !fs.existsSync(wordsFile)) throw new StudioError(`audio/words.${lang}.json is missing. Make the ${lang} voiceover and run captions.mjs first`);
  const source = spoken ? readJson(wordsFile) : { words: [] };
  const { timing, words } = buildTiming(sb, lang, source.words.map(({ word, start, end }) => ({ word, start, end })));
  sb.timing = { ...sb.timing, [lang]: timing };
  const result = { lang, total: timing.total, scenes: Object.keys(timing.scenes).length, captions: null };
  if (spoken) {
    // Pauses move the words, so captions follow the video clock (at, until), not the audio file (start, end).
    const onScreen = words.map(({ word, at, until }) => ({ word, start: at, end: until }));
    const srt = toSrt(toCues(onScreen), lang);
    const report = validateSrt(srt);
    if (!report.ok) throw new StudioError(`Captions are invalid: ${report.errors.join('; ')}`);
    writeJson(wordsFile, { ...source, words });
    writeFile(v.at('audio', `captions.${lang}.srt`), srt);
    if (wantsCaptions(sb, v.preset(v.state()))) {
      const component = readText(path.join(v.root, 'components', `captions-${lang}`, `captions-${lang}.html`)).replaceAll('\r\n', '\n');
      result.captions = v.at('hf', 'compositions', lang, 'captions.html');
      writeFile(result.captions, fillCaptions(component, onScreen, lang, timing.total));
    }
  }
  writeJson(v.at('storyboard.json'), sb);
  return result;
}

function makeRoot(v, lang, aspect, only) {
  const sb = checkedStoryboard(v);
  oneOf(aspect, sb.aspects, 'aspect');
  const scene = only ? [...sb.scenes, ...(sb.hooks ?? [])].find((item) => item.id === only) : null;
  if (only && !scene) throw new StudioError(`There is no scene "${only}" in the storyboard`);
  if (!only && !sb.timing?.[lang]) throw new StudioError(`No ${lang} timing yet. Run: node tools/assemble.mjs timing ${v.slug} ${lang}`);

  const assets = v.at('hf', 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(v.root, 'components', 'shared', 'theme.css'), path.join(assets, 'theme.css'));
  copyChanged(path.join(v.root, 'brand', 'fonts'), path.join(assets, 'fonts'));
  copyChanged(path.join(v.root, 'brand', 'logo'), assets);
  copyChanged(v.at('assets'), assets);
  const sfxDir = v.at('audio', 'sfx');
  const files = fs.existsSync(sfxDir) ? fs.readdirSync(sfxDir) : [];
  const sounds = {};
  const missing = [];
  if (!only) {
    fs.mkdirSync(path.join(assets, 'audio'), { recursive: true });
    for (const name of [`voice.${lang}.mp3`, 'music.mp3']) if (fs.existsSync(v.at('audio', name))) fs.copyFileSync(v.at('audio', name), path.join(assets, 'audio', name));
    copyChanged(sfxDir, path.join(assets, 'audio', 'sfx'));
    for (const item of sb.scenes) for (const { cue } of item.sfx ?? []) {
      const file = files.find((name) => name === `${item.id}-${cue}.mp3`) ?? files.find((name) => name.endsWith(`-${cue}.mp3`));
      if (file) sounds[`${item.id}-${cue}`] = file;
      else missing.push(`sound ${item.id}-${cue}`);
    }
    if (sb.timing[lang].voice.length && !fs.existsSync(v.at('audio', `voice.${lang}.mp3`))) throw new StudioError(`audio/voice.${lang}.mp3 is missing`);
    if (sb.music && !fs.existsSync(v.at('audio', 'music.mp3'))) missing.push('music');
  }
  for (const item of scene ? [scene] : sb.scenes) if (!fs.existsSync(v.at('hf', 'compositions', lang, `${item.id}.html`))) missing.push(`scene ${item.id}`);
  const file = v.at('hf', 'index.html');
  writeFile(file, rootHtml(sb, {
    lang, aspect, title: v.state().title, sounds, only: scene,
    music: sb.music && fs.existsSync(v.at('audio', 'music.mp3')),
    captions: fs.existsSync(v.at('hf', 'compositions', lang, 'captions.html')),
  }));
  return { file, version: `${lang}_${aspect}`, seconds: scene ? scene.duration_hint : sb.timing[lang].total, missing };
}

const HELP = `Usage: node tools/assemble.mjs <command> <slug> <lang> [...] [--json]

  voice <slug> <lang>            Voice lines of the storyboard -> audio/voice.<lang>.txt
  timing <slug> <lang>           Scene times from the voiceover -> storyboard.json, plus captions
  root <slug> <lang> <aspect>    hf/index.html for one version. Copies theme, fonts, pictures and audio
       [--scene s01|hook-a]      Only this scene, without sound

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP, { scene: 'string' });
  if (!args) return;
  const [command, slug, lang, aspect] = args.positionals;
  oneOf(command, ['voice', 'timing', 'root'], 'command');
  const v = video(slug);
  oneOf(lang, v.state().languages.filter((item) => LANGUAGES.includes(item)), 'language');
  const relative = (file) => path.relative(v.root, file).replaceAll('\\', '/');
  if (command === 'voice') {
    const result = makeVoice(v, lang);
    return args.print(result, result.file ? `Saved ${relative(result.file)} (${result.characters} characters)` : result.note);
  }
  if (command === 'timing') {
    const result = makeTiming(v, lang);
    return args.print(result, `${lang}: ${result.scenes} scenes, ${result.total} s. ${result.captions ? `Captions: ${relative(result.captions)}` : 'No captions in the picture'}`);
  }
  const result = makeRoot(v, lang, aspect, args.values.scene);
  args.print(result, `Saved ${relative(result.file)}: ${result.version}, ${result.seconds} s${result.missing.length ? `\nStill missing: ${result.missing.join(', ')}` : ''}`);
}

if (isMain(import.meta.url)) await runCli(main);
