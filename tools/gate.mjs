// Checks that a stage really produced what it should. A video never moves on without its gate.
import fs from 'node:fs';
import path from 'node:path';
import { validateSrt } from './captions.mjs';
import { StudioError, isMain, projectRoot, readJson, readText, runCli } from './lib/common.mjs';
import {
  FPS, SIZES, STAGES, WORDS_PER_SECOND, cli, countWords, currentVariant, hasVoice, hyperframesJson, loudness, oneOf, probe, storyboardProblems, video, wantsCaptions,
} from './lib/video.mjs';

export const BRIEF_SECTIONS = ['Goal', 'Audience', 'Key message', 'CTA', 'Duration', 'Languages', 'Aspects', 'Platforms'];
const TOLERANCE = 0.2;
const near = (a, b, tolerance = TOLERANCE) => Math.abs(a - b) <= tolerance + 1e-6;

/** "## s01 hook" blocks of a script -> [{ id, voice, screen }]. */
export function readScript(text) {
  return text.replaceAll('\r\n', '\n').split(/^## +/m).slice(1).map((block) => {
    const id = /^(\S+)/.exec(block)?.[1];
    const field = (name) => (new RegExp(`^${name}:[ \\t]*(.*)$`, 'mi').exec(block)?.[1] ?? '').trim();
    return { id, voice: field('Voice'), screen: field('Screen') };
  });
}

const newestChange = (dir) => (fs.existsSync(dir)
  ? Math.max(0, ...fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.statSync(path.join(e.parentPath, e.name)).mtimeMs))
  : 0);

const GATES = {
  brief({ v, add }) {
    const text = fs.existsSync(v.at('brief.md')) ? readText(v.at('brief.md')).replaceAll('\r\n', '\n') : '';
    if (!add('brief.md exists', text)) return;
    const empty = BRIEF_SECTIONS.filter((name) => {
      const body = new RegExp(`^## ${name}[ \\t]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'mi').exec(text)?.[1].trim();
      return !body || /^TODO\b/i.test(body);
    });
    add('every section is filled in', !empty.length, `missing: ${empty.join(', ')}`);
  },

  script({ v, state, add }) {
    const scripts = {};
    for (const lang of state.languages) {
      const file = v.at(`script.${lang}.md`);
      if (!add(`script.${lang}.md exists`, fs.existsSync(file))) continue;
      const scenes = readScript(readText(file));
      scripts[lang] = scenes;
      add(`${lang}: has scenes, each with voice or screen text`, scenes.length && scenes.every((s) => /^s\d\d$/.test(s.id) && (s.voice || s.screen)));
      const seconds = scenes.reduce((sum, s) => sum + countWords(s.voice), 0) / WORDS_PER_SECOND[lang];
      add(`${lang}: the voice fits ${state.duration_seconds} s`, seconds <= state.duration_seconds * 1.1, `about ${seconds.toFixed(1)} s`);
    }
    const ids = Object.values(scripts).map((scenes) => scenes.map((s) => s.id).join(' '));
    add('all languages have the same scenes', new Set(ids).size === 1);
  },

  storyboard({ v, state, add }) {
    if (!add('storyboard.json exists', fs.existsSync(v.at('storyboard.json')))) return;
    const sb = v.storyboard();
    const problems = storyboardProblems(sb, state);
    if (!add('follows docs/storyboard.md', !problems.length, problems.slice(0, 5).join('; '))) return;
    for (const lang of state.languages) {
      const file = v.at(`script.${lang}.md`);
      if (fs.existsSync(file)) add(`${lang}: same number of scenes as the script`, readScript(readText(file)).length === sb.scenes.length);
    }
    const total = sb.scenes.reduce((sum, s) => sum + s.duration_hint, 0);
    add(`planned length is near ${state.duration_seconds} s`, near(total, state.duration_seconds, state.duration_seconds * 0.15), `${total.toFixed(1)} s`);
    if (state.hook_test && !state.hook) add('three hooks for the hook test', sb.hooks?.length === 3);
  },

  audio({ v, state, add, tools }) {
    const sb = v.storyboard();
    for (const lang of state.languages) {
      const timing = sb.timing?.[lang];
      if (!add(`${lang}: every scene has its time`, timing && sb.scenes.every((s) => timing.scenes?.[s.id]?.duration > 0), `run: node tools/assemble.mjs timing ${v.slug} ${lang}`)) continue;
      if (!hasVoice(sb, lang)) continue;
      const mp3 = v.at('audio', `voice.${lang}.mp3`);
      const srt = v.at('audio', `captions.${lang}.srt`);
      if (add(`${lang}: voiceover and word times exist`, fs.existsSync(mp3) && fs.existsSync(v.at('audio', `words.${lang}.json`)))) {
        const used = Math.max(...timing.voice.map((part) => part.media_start + part.duration));
        const real = tools.probe(mp3).duration;
        add(`${lang}: the times match the voiceover`, used <= real + TOLERANCE, `${used.toFixed(2)} s used of ${real.toFixed(2)} s`);
      }
      const report = fs.existsSync(srt) ? validateSrt(readText(srt)) : { ok: false, errors: ['file is missing'] };
      add(`${lang}: captions are valid`, report.ok, report.errors.slice(0, 3).join('; '));
    }
    if (sb.music) add('music exists', fs.existsSync(v.at('audio', 'music.mp3')));
    const sounds = fs.existsSync(v.at('audio', 'sfx')) ? fs.readdirSync(v.at('audio', 'sfx')) : [];
    const silent = sb.scenes.flatMap((s) => (s.sfx ?? []).filter((c) => !sounds.some((f) => f.endsWith(`-${c.cue}.mp3`))).map((c) => `${s.id}-${c.cue}`));
    add('every sound effect exists', !silent.length, silent.join(', '));
    const wanted = sb.scenes.flatMap((s) => s.assets ?? []).map((a) => a.id);
    if (wanted.length) {
      const have = readJson(v.at('assets', 'manifest.json'), { assets: [] }).assets.filter((a) => fs.existsSync(v.at('assets', path.basename(a.file)))).map((a) => a.id);
      const missing = [...new Set(wanted.filter((id) => !have.includes(id)))];
      add('every picture exists and is in the manifest', !missing.length, missing.join(', '));
    }
  },

  scenes({ v, state, add, tools }) {
    const sb = v.storyboard();
    const { lang, aspect } = sb.master;
    const missing = sb.scenes.filter((s) => !fs.existsSync(v.at('hf', 'compositions', lang, `${s.id}.html`))).map((s) => s.id);
    if (!add('every scene is built', !missing.length, missing.join(', '))) return;
    if (wantsCaptions(sb, v.preset(state)) && hasVoice(sb, lang)) add('captions are in the picture', fs.existsSync(v.at('hf', 'compositions', lang, 'captions.html')));
    const html = fs.existsSync(v.at('hf', 'index.html')) ? readText(v.at('hf', 'index.html')) : '';
    if (!add('index.html holds the master version', html.includes(`data-variant="${lang}_${aspect}"`), `run: node tools/assemble.mjs root ${v.slug} ${lang} ${aspect}`)) return;
    const off = sb.scenes.filter((s) => {
      const tag = new RegExp(`<div id="${s.id}-${lang}"[^>]*>`).exec(html)?.[0] ?? '';
      const value = (name) => Number(new RegExp(`${name}="([\\d.]+)"`).exec(tag)?.[1] ?? NaN);
      const time = sb.timing[lang].scenes[s.id];
      return !(near(value('data-start'), time.start) && near(value('data-duration'), time.duration));
    }).map((s) => s.id);
    add('scene times match the audio', !off.length, off.join(', '));
    const errors = tools.lint(v.at('hf')).findings.filter((f) => f.severity === 'error');
    add('lint has no errors', !errors.length, errors.slice(0, 3).map((f) => `${f.code}: ${String(f.message).slice(0, 120)}`).join('; '));
  },

  check({ v, add }) {
    const { lang, aspect } = v.storyboard().master;
    checkReport(v, `${lang}_${aspect}`, add);
  },

  qa({ v, state, add }) {
    const sb = v.storyboard();
    const file = v.at('review', 'report.json');
    if (!add('review/report.json exists', fs.existsSync(file))) return;
    const report = readJson(file);
    add('the report is about the master version', report.variant === `${sb.master.lang}_${sb.master.aspect}`, report.variant);
    add('the report is newer than the scenes', fs.statSync(file).mtimeMs >= newestChange(v.at('hf', 'compositions', sb.master.lang)));
    const unseen = sb.scenes.filter((s) => !report.scenes?.some((r) => r.scene === s.id)).map((s) => s.id);
    add('every scene was judged', !unseen.length, unseen.join(', '));
    const serious = (report.issues ?? []).filter((i) => i.severity !== 'minor');
    add('the verdict is pass', report.verdict === 'pass' && !serious.length, serious.map((i) => `${i.scene}: ${i.issue}`).slice(0, 4).join('; ') || `round ${state.rounds.qa} of 2`);
  },

  render({ v, add, tools }) {
    const { lang, aspect } = v.storyboard().master;
    outputFile(v, lang, aspect, add, tools);
  },

  adapt({ v, state, add, tools }) {
    for (const lang of state.languages) {
      for (const aspect of state.aspects) {
        checkReport(v, `${lang}_${aspect}`, add);
        outputFile(v, lang, aspect, add, tools);
      }
    }
  },

  deliver({ v, state, add, tools }) {
    const preset = v.preset(state);
    const sb = v.storyboard();
    for (const lang of state.languages) {
      for (const aspect of state.aspects) {
        const file = v.output(lang, aspect);
        if (!outputFile(v, lang, aspect, add, tools)) continue;
        const level = tools.loudness(file);
        add(`${lang}_${aspect}: loudness is ${preset.loudness_lufs} LUFS`, near(level, preset.loudness_lufs, 1), `${level.toFixed(1)} LUFS`);
      }
      if (preset.outputs.extras.includes('srt') && hasVoice(sb, lang)) {
        const srt = v.at('out', `${v.slug}_${lang}.srt`);
        add(`${lang}: subtitle file is valid`, fs.existsSync(srt) && validateSrt(readText(srt)).ok);
      }
    }
    const covers = { youtube_thumbnail: ['youtube-thumbnail', '16x9', 1280, 720], reel_cover: ['reel-cover', '9x16', 1080, 1920] };
    for (const [extra, [name, aspect, width, height]] of Object.entries(covers)) {
      if (!preset.outputs.extras.includes(extra) || !state.aspects.includes(aspect)) continue;
      const file = v.at('out', `${v.slug}_${name}.png`);
      const size = fs.existsSync(file) ? tools.probe(file) : {};
      add(`${name} is ${width}×${height}`, size.width === width && size.height === height, size.width ? `${size.width}×${size.height}` : 'file is missing');
    }
  },
};

function checkReport(v, variant, add) {
  const file = v.at('review', `check.${variant}.json`);
  if (!add(`${variant}: automatic check was run`, fs.existsSync(file), `run: node tools/check.mjs ${v.slug}`)) return;
  const report = readJson(file);
  add(`${variant}: automatic check has no errors`, report.ok, (report.errors ?? []).slice(0, 3).map((e) => e.message).join('; '));
  add(`${variant}: the check is newer than the scenes`, fs.statSync(file).mtimeMs >= newestChange(v.at('hf', 'compositions', variant.split('_')[0])));
}

function outputFile(v, lang, aspect, add, tools) {
  const name = `${lang}_${aspect}`;
  const file = v.output(lang, aspect);
  if (!add(`${name}: video exists`, fs.existsSync(file))) return false;
  const { width, height, fps, duration, audio } = tools.probe(file);
  const sb = v.storyboard();
  const size = SIZES[aspect];
  const total = sb.timing[lang].total;
  add(`${name}: size and frame rate`, width === size.width && height === size.height && near(fps, FPS, 0.01), `${width}×${height} at ${fps} fps`);
  add(`${name}: length matches the audio`, near(duration, total), `${duration.toFixed(2)} s, planned ${total.toFixed(2)} s`);
  if (hasVoice(sb, lang) || sb.music) add(`${name}: has sound`, audio);
  return true;
}

const REAL_TOOLS = { probe, loudness, lint: (dir) => hyperframesJson(['lint', dir]) };

/** Runs one gate -> { slug, stage, ok, checks: [{ name, ok, detail }] }. Tests pass their own tools. */
export function runGate(slug, stage, { root = projectRoot(), tools = REAL_TOOLS } = {}) {
  oneOf(stage, STAGES, 'stage');
  const v = video(slug, root);
  const state = v.state();
  const checks = [];
  const add = (name, ok, detail = '') => {
    checks.push({ name, ok: Boolean(ok), detail });
    return Boolean(ok);
  };
  try {
    GATES[stage]({ v, state, add, tools });
  } catch (error) {
    if (!(error instanceof StudioError)) throw error;
    add('files can be read', false, error.message);
  }
  return { slug, stage, ok: checks.every((check) => check.ok), checks };
}

export const failures = (gate) => gate.checks.filter((c) => !c.ok).map((c) => (c.detail ? `${c.name} (${c.detail})` : c.name));

const HELP = `Usage: node tools/gate.mjs <slug> [stage] [--json]

Checks the results of a stage: ${STAGES.join(', ')}. Without a stage: the current one.
Exit code: 0 passed, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP);
  if (!args) return;
  const [slug, stage = video(slug).state().stage] = args.positionals;
  const gate = runGate(slug, stage);
  args.print(gate, [`Gate ${stage}: ${gate.ok ? 'passed' : 'FAILED'}`, ...gate.checks.map((c) => `  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail && !c.ok ? `: ${c.detail}` : ''}`)].join('\n'));
  if (!gate.ok) process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
