import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTiming, rootHtml, voiceText } from '../tools/assemble.mjs';
import { parseCsv, planBatch } from '../tools/batch.mjs';
import { beatGrid, cutDistances, sameTempo } from '../tools/beats.mjs';
import { fillCaptions, readableGroups, toWords } from '../tools/captions.mjs';
import { judge, runCheck, sceneProblems } from '../tools/check.mjs';
import { addCost, averageStageSeconds, readCosts, summary } from '../tools/cost-log.mjs';
import { runGate } from '../tools/gate.mjs';
import { addLesson } from '../tools/lessons.mjs';
import { storyboardProblems, video } from '../tools/lib/video.mjs';
import { ensureWorkspace, privateGit, savePrivate } from '../tools/lib/workspace.mjs';
import { savePreset } from '../tools/preset.mjs';
import { advance, approve, createState, createVideo, fixRound, reject, useHook } from '../tools/state.mjs';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-studio-'));
for (const folder of ['presets', 'components']) fs.cpSync(path.join(project, folder), path.join(root, folder), { recursive: true });
fs.rmSync(path.join(root, 'components/shared/theme.css'), { force: true });
ensureWorkspace(root, project); // the templates, never the producer's own brand
after(() => fs.rmSync(root, { recursive: true, force: true }));

const T = '2026-01-01T00:00:00.000Z';
const pass = (stage) => ({ stage, ok: true, checks: [] });
const fail = (stage) => ({ stage, ok: false, checks: [{ name: 'a file is missing', ok: false, detail: '' }] });
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const run = (...args) => spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8', env: { ...process.env, MOTION_STUDIO_ROOT: root } });

const full = { lane: 'full', duration_seconds: { default: 20 }, hook_test: { enabled: false } };
const newState = (preset = full, extra = {}) => createState({ slug: 'demo', preset: 'explainer', languages: ['ar', 'en'], aspects: ['9x16', '16x9'], ...extra }, preset, T);
const walk = (state, until) => {
  while (state.stage !== until) {
    advance(state, pass(state.stage), T);
    if (state.status === 'waiting_approval') approve(state, state.stage, pass(state.stage), { now: T });
  }
  return state;
};

const scene = (id, ar, en, extra = {}) => ({
  id, purpose: 'idea', duration_hint: 2, visuals: 'v', motion: 'm', components: [], assets: [], sfx: [], layout: { '16x9': 'a', '9x16': 'b' },
  text: { ar: { screen: [ar], voice: ar }, en: { screen: [en], voice: en } }, ...extra,
});
const storyboard = (scenes, extra = {}) => ({ slug: 'demo', preset: 'social', languages: ['ar', 'en'], aspects: ['9x16', '16x9'], master: { lang: 'ar', aspect: '9x16' }, music: null, scenes, ...extra });
/** Words of 0.4 s with 0.1 s between them. */
const speak = (text) => text.split(/\s+/).filter(Boolean).map((word, i) => ({ word, start: i * 0.5, end: i * 0.5 + 0.4 }));

// ---- state ----

test('T5.1 state: a failed gate never moves the video', () => {
  const state = newState();
  assert.throws(() => advance(state, fail('brief')), /not finished: a file is missing/);
  assert.equal(state.stage, 'brief');
});

test('T5.1 state: full lane stops for script and storyboard, then runs to the end', () => {
  const state = newState();
  advance(state, pass('brief'), T);
  advance(state, pass('script'), T);
  assert.deepEqual([state.stage, state.status], ['script', 'waiting_approval']);
  advance(state, pass('script'), T);
  assert.equal(state.stage, 'script', 'asking twice does not pass the approval');
  assert.throws(() => approve(state, 'storyboard', pass('storyboard')), /is at "script"/);
  assert.throws(() => approve(state, 'script', fail('script')), /not ready/);
  approve(state, 'script', pass('script'), { now: T });
  walk(state, 'deliver');
  assert.deepEqual(Object.keys(state.approvals), ['script', 'storyboard']);
  assert.equal(advance(state, pass('deliver'), T).status, 'done');
  assert.throws(() => advance(state, pass('deliver')), /already finished/);
});

test('T5.1 state: fast lane has one approval, and only up to 30 s', () => {
  const social = { ...full, lane: 'fast', fast_lane_max_seconds: 30 };
  assert.equal(newState(social, { duration: '31' }).lane, 'full');
  const state = newState(social, { duration: '30' });
  assert.equal(state.lane, 'fast');
  advance(state, pass('brief'), T);
  assert.equal(advance(state, pass('script'), T).stage, 'storyboard');
  advance(state, pass('storyboard'), T);
  assert.throws(() => approve(state, 'script', pass('storyboard')), /approved together/);
  assert.equal(approve(state, 'storyboard', pass('storyboard'), { now: T }).stage, 'audio');
  assert.ok(state.approvals.script);
});

test('T5.1 state: ads wait for a hook, and the choice becomes s01', () => {
  const state = newState({ ...full, hook_test: { enabled: true } });
  walk(state, 'storyboard');
  advance(state, pass('storyboard'), T);
  approve(state, 'storyboard', pass('storyboard'), { now: T });
  assert.equal(state.status, 'waiting_hook');
  assert.throws(() => approve(state, 'hook', pass('storyboard'), { pick: 'hook-z' }), /must be one of/);
  assert.equal(approve(state, 'hook', pass('storyboard'), { pick: 'hook-b', now: T }).stage, 'audio');
  const sb = useHook({ scenes: [{ id: 's01', motion: 'old' }, { id: 's02' }], hooks: [{ id: 'hook-b', motion: 'new' }] }, 'hook-b');
  assert.deepEqual(sb.scenes, [{ id: 's01', motion: 'new' }, { id: 's02' }]);
});

test('T5.1 state: a rejection cancels later approvals and is closed by the next success', () => {
  const state = walk(newState(), 'scenes');
  assert.throws(() => reject(state, 'script', ' '), /what should change/);
  assert.throws(() => reject(state, 'render', 'x'), /has not reached/);
  reject(state, 'storyboard', 'faster', T);
  assert.deepEqual([state.stage, Object.keys(state.approvals)], ['storyboard', ['script']]);
  assert.equal(state.fixes[0].open, true);
  walk(state, 'audio');
  assert.equal(state.fixes[0].open, false);
});

test('T5.1 state: two fix rounds, then the producer decides', () => {
  const state = walk(newState(), 'qa');
  assert.equal(fixRound(state, T).stage, 'scenes');
  fixRound(walk(state, 'qa'), T);
  assert.equal(state.rounds.qa, 2);
  fixRound(walk(state, 'qa'), T);
  assert.deepEqual([state.stage, state.status, state.rounds.qa], ['qa', 'needs_producer', 2]);
});

// ---- gates ----

const files = { 'hf/compositions/ar/s01.html': '<p>', 'hf/compositions/ar/s02.html': '<p>', 'hf/compositions/ar/captions.html': '<p>' };
const put = (v, map) => Object.entries(map).forEach(([name, content]) => {
  fs.mkdirSync(path.dirname(v.at(name)), { recursive: true });
  fs.writeFileSync(v.at(name), typeof content === 'string' ? content : JSON.stringify(content));
});
const missing = (gate) => gate.checks.filter((c) => !c.ok).map((c) => c.name);

test('T5.1 gate: brief and script', () => {
  createVideo({ slug: 'gate-a', preset: 'social', duration: '8' }, root);
  const v = video('gate-a', root);
  assert.deepEqual(missing(runGate('gate-a', 'brief', { root })), ['every section is filled in']);
  put(v, { 'brief.md': fs.readFileSync(v.at('brief.md'), 'utf8').replaceAll('TODO', 'filled') });
  assert.equal(runGate('gate-a', 'brief', { root }).ok, true);

  put(v, { 'script.ar.md': '## s01 hook\nVoice: قهوتك وصلت\nScreen: قهوتك\n\n## s02 cta\nVoice:\nScreen: اطلب الآن\n', 'script.en.md': '## s01 hook\nVoice: Coffee is here\nScreen: Coffee\n' });
  assert.deepEqual(missing(runGate('gate-a', 'script', { root })), ['all languages have the same scenes']);
  put(v, { 'script.en.md': `## s01 hook\nVoice: ${'word '.repeat(60)}\nScreen: Coffee\n\n## s02 cta\nVoice:\nScreen: Order now\n` });
  assert.deepEqual(missing(runGate('gate-a', 'script', { root })), ['en: the voice fits 8 s']);
  put(v, { 'script.en.md': '## s01 hook\nVoice: Coffee is here\nScreen: Coffee\n\n## s02 cta\nVoice:\nScreen: Order now\n' });
  assert.equal(runGate('gate-a', 'script', { root }).ok, true);
  assert.throws(() => runGate('gate-a', 'nothing', { root }), /stage must be one of/);
  assert.throws(() => video('../x', root), /Bad video name/);
});

test('T5.1 gate: scenes, review and files', () => {
  createVideo({ slug: 'gate-b', preset: 'social', duration: '4', languages: 'ar', aspects: '9x16' }, root);
  const v = video('gate-b', root);
  const sb = storyboard([scene('s01', 'واحد اثنان', 'one'), scene('s02', 'ثلاثة', 'two')], { languages: ['ar'], aspects: ['9x16'] });
  sb.timing = { ar: buildTiming(sb, 'ar', speak('واحد اثنان ثلاثة')).timing };
  const total = sb.timing.ar.total;
  put(v, { 'storyboard.json': sb, ...files, 'hf/index.html': rootHtml(sb, { lang: 'ar', aspect: '9x16', title: 't', captions: true }) });
  const good = { probe: () => ({ width: 1080, height: 1920, fps: 30, duration: total + 0.1, audio: true }), loudness: () => -14.4, lint: () => ({ findings: [] }) };
  const gate = (stage, tools = {}) => missing(runGate('gate-b', stage, { root, tools: { ...good, ...tools } }));

  assert.deepEqual(gate('scenes'), []);
  assert.deepEqual(gate('scenes', { lint: () => ({ findings: [{ severity: 'error', code: 'x', message: 'bad' }] }) }), ['lint has no errors']);
  const moved = structuredClone(sb);
  moved.timing.ar.scenes.s02.start += 0.3;
  put(v, { 'storyboard.json': moved });
  assert.deepEqual(gate('scenes'), ['scene times match the audio']);
  put(v, { 'storyboard.json': sb });
  fs.rmSync(v.at('hf/compositions/ar/s02.html'));
  assert.deepEqual(gate('scenes'), ['every scene is built']);
  put(v, files);

  const report = { round: 1, variant: 'ar_9x16', verdict: 'pass', issues: [], scenes: [{ scene: 's01', verdict: 'pass' }, { scene: 's02', verdict: 'pass' }] };
  put(v, { 'review/report.json': report });
  assert.deepEqual(gate('qa'), []);
  put(v, { 'review/report.json': { ...report, issues: [{ scene: 's02', severity: 'major', issue: 'text is cut' }], scenes: report.scenes.slice(1) } });
  assert.deepEqual(gate('qa'), ['every scene was judged', 'the verdict is pass']);
  put(v, { 'review/report.json': report });
  fs.utimesSync(v.at('review/report.json'), 1, 1);
  assert.deepEqual(gate('qa'), ['the report is newer than the scenes']);

  assert.deepEqual(gate('render'), ['ar_9x16: video exists']);
  put(v, { 'out/gate-b_ar_9x16.mp4': 'x' });
  assert.deepEqual(gate('render'), []);
  assert.deepEqual(gate('render', { probe: () => ({ width: 1920, height: 1080, fps: 30, duration: total + 0.3, audio: false }) }), ['ar_9x16: size and frame rate', 'ar_9x16: length matches the audio', 'ar_9x16: has sound']);
  put(v, { 'out/gate-b_ar.srt': '1\n00:00:00,000 --> 00:00:01,000\nواحد\n', 'out/gate-b_reel-cover.png': 'x' });
  assert.deepEqual(gate('deliver'), []);
  assert.deepEqual(gate('deliver', { loudness: () => -19 }), ['ar_9x16: loudness is -14 LUFS']);
});

test('storyboard rules find missing texts, layouts and wrong ids', () => {
  assert.deepEqual(storyboardProblems(storyboard([scene('s01', 'ا', 'a')])), []);
  const bad = storyboard([scene('s02', 'ا', 'a', { layout: { '16x9': 'a' }, duration_hint: 0 })]);
  delete bad.scenes[0].text.en;
  assert.equal(storyboardProblems(bad).length, 5);
});

// ---- timing, captions, root file ----

test('T5.1 timing: scenes follow the voice, and every word stays in step with the sound', () => {
  const sb = storyboard([scene('s01', 'واحد اثنان', 'a'), scene('s02', 'ثلاثة أربعة خمسة', 'b', { text: { ar: { screen: ['ثلاثة'], voice: 'ثلاثة أربعة خمسة' } } }), scene('s03', 'ستة', 'c')]);
  const { timing, words } = buildTiming(sb, 'ar', speak('واحد اثنان ثلاثة أربعة خمسة ستة'));
  assert.equal(timing.scenes.s01.start, 0);
  let clock = 0;
  for (const { start, duration } of Object.values(timing.scenes)) {
    assert.ok(Math.abs(start - clock) < 0.002);
    clock = start + duration;
    assert.ok(Math.abs(duration * 30 - Math.round(duration * 30)) < 0.05, 'on a frame');
  }
  assert.ok(Math.abs(clock - timing.total) < 0.002);
  assert.ok(timing.scenes.s03.duration >= 2.4, 'the last line comes in and stays 2 s');
  for (const word of words) {
    const part = timing.voice.find((p) => word.start >= p.media_start - 0.001 && word.end <= p.media_start + p.duration + 0.001);
    assert.ok(part, `${word.word} is inside a played part`);
    assert.ok(Math.abs(word.at - (part.start + word.start - part.media_start)) < 0.005, `${word.word} is in step`);
    const own = timing.scenes[word.scene];
    assert.ok(word.at >= own.start - 0.04 && word.at < own.start + own.duration, `${word.word} is in its scene`);
  }
});

test('timing: silent scenes pause the voice, and a wrong voiceover is refused', () => {
  const quiet = scene('s02', 'انظر', 'look', { duration_hint: 3 });
  quiet.text.ar.voice = '';
  const sb = storyboard([scene('s01', 'واحد اثنان', 'a'), quiet, scene('s03', 'ثلاثة', 'c')]);
  const { timing } = buildTiming(sb, 'ar', speak('واحد اثنان ثلاثة'));
  assert.equal(timing.scenes.s02.duration, 3);
  assert.equal(timing.voice.length, 2);
  assert.equal(timing.voice[1].start, timing.scenes.s03.start);
  assert.throws(() => buildTiming(sb, 'ar', speak('واحد')), /has 1 words, the storyboard has 3/);
  assert.equal(voiceText(sb, 'ar'), 'واحد اثنان\n\nثلاثة');
});

test('T5.1 captions: short blocks from a sample alignment, Latin names stay together', () => {
  const text = 'مع Motion Studio فيديوك جاهز اليوم. ابدأ الآن!';
  const characters = [...text];
  const words = toWords({ characters, character_start_times_seconds: characters.map((_, i) => i * 0.1), character_end_times_seconds: characters.map((_, i) => i * 0.1 + 0.1) });
  const template = fs.readFileSync(path.join(project, 'components/captions-ar/captions-ar.html'), 'utf8').replaceAll('\r\n', '\n');
  const html = fillCaptions(template, words, 'ar', 6);
  assert.match(html, /Motion<\/span>&nbsp;<span data-at="[\d.]+">Studio<\/span>/);
  const blocks = [...html.matchAll(/data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*><span class="cap-line">(.*?)<\/span><\/div>/g)].map(([, start, duration, body]) => ({ start: Number(start), end: Number(start) + Number(duration), text: body.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' ') }));
  assert.equal(blocks.map((b) => b.text).join(' '), text);
  blocks.forEach((block, i) => {
    assert.ok(block.text.length <= 30 && block.text.split(' ').length <= 5, block.text);
    assert.ok(block.end > block.start && block.end <= (blocks[i + 1]?.start ?? 6) + 0.001, 'one block at a time');
  });
  assert.deepEqual(sceneProblems(html), []);
  assert.match(fillCaptions(template, [{ word: '<b>&', start: 0, end: 1 }], 'en', 2), /&lt;b&gt;&amp;/);
});

test('captions break where a reader would pause', () => {
  const cut = (text, lang) => readableGroups(speak(text), lang).map((group) => group.map((item) => item.word).join(' '));
  assert.deepEqual(cut('In Arabic and English, for every screen.', 'en'), ['In Arabic and English,', 'for every screen.']);
  assert.deepEqual(cut('With Motion Studio your video is ready.', 'en'), ['With Motion Studio', 'your video is ready.']);
  assert.deepEqual(cut('بالعربي والإنجليزي، ولكل الشاشات.', 'ar'), ['بالعربي والإنجليزي،', 'ولكل الشاشات.']);
  assert.ok(!cut('اليوم صار العمل مع برنامج Motion Studio أسهل وأسرع بكثير', 'ar').some((line) => /Motion$/.test(line)));
  assert.deepEqual(cut('Internationalizationalizationalization', 'en').length, 1, 'one long word is kept');
});

test('the root file holds one version, with sound only for the whole video', () => {
  const sb = storyboard([scene('s01', 'واحد', 'one', { sfx: [{ cue: 'pop', at: 0.5, prompt: 'p' }] })]);
  sb.timing = { ar: buildTiming(sb, 'ar', speak('واحد')).timing };
  const html = rootHtml(sb, { lang: 'ar', aspect: '9x16', title: '<x>', captions: true, music: true, sounds: { 's01-pop': 's01-pop.mp3' } });
  for (const part of ['data-variant="ar_9x16"', 'data-resolution="portrait"', 'id="s01-ar"', 'id="captions-ar"', 'voice.ar.mp3', 'sfx/s01-pop.mp3', 'data-volume="0.14"', '&lt;x&gt;']) assert.ok(html.includes(part), part);
  const single = rootHtml(sb, { lang: 'ar', aspect: '16x9', title: 'x', captions: true, only: sb.scenes[0] });
  assert.ok(!single.includes('<audio') && !single.includes('captions-ar') && single.includes('data-duration="2"'));
});

// ---- beats, csv, check ----

test('T5.1 beats: no drift, frames are exact, tempo comparison', () => {
  const beats = beatGrid(110, 60);
  assert.equal(beats.length, 110);
  assert.deepEqual(beats.slice(0, 2).map((b) => b.frame), [0, 16]);
  for (const beat of beats) assert.ok(Math.abs(beat.time - ((beat.beat - 1) * 60) / 110) <= 0.0172, `beat ${beat.beat}`);
  assert.deepEqual(beatGrid(120, 2).map((b) => b.time), [0, 0.5, 1, 1.5]);
  assert.deepEqual(cutDistances([1.1], beatGrid(120, 2))[0], { cut: 1.1, beat: 1, off_by: 0.1, strong: false });
  assert.ok(sameTempo(120, 60) && sameTempo(120, 121) && !sameTempo(120, 100));
  assert.throws(() => beatGrid(0, 5), /--bpm/);
});

test('T5.1 csv: quotes, line breaks, Arabic, Excel files with semicolons', () => {
  assert.deepEqual(parseCsv('\uFEFFName,Features\r\n"Mug, big","says ""hi""\nand holds"\r\n\r\nكوب,أبيض\r\n'), [{ name: 'Mug, big', features: 'says "hi"\nand holds' }, { name: 'كوب', features: 'أبيض' }]);
  assert.deepEqual(parseCsv('name;price\nCup;1,5'), [{ name: 'Cup', price: '1,5' }]);
  assert.throws(() => parseCsv('name,price\nCup,"1'), /never closed/);
  assert.throws(() => parseCsv('name,price\nCup,1,5'), /Row 2 has more cells/);
});

test('batch: every problem is listed before anything is created', () => {
  const row = (extra) => ({ name: 'Red Mug', features: 'f', image: '', price: '', cta: 'c', ...extra });
  assert.deepEqual(planBatch([row(), row({ name: 'كوب' })], { root }).map((p) => p.slug), ['red-mug', 'product-2']);
  assert.throws(() => planBatch([row(), row({ cta: '' }), row({ name: 'x', image: 'no.png' })], { root }), (e) => /Row 3: cta/.test(e.message) && /used twice/.test(e.message) && /Row 4: picture not found/.test(e.message));
  assert.throws(() => planBatch([{ name: 'x' }], { root }), /Missing columns: features, image, price, cta/);
  assert.throws(() => planBatch([row({ slug: '../../x' })], { root }), /Bad video name/);
});

test('T5.1 Arabic rules: bad fixtures are caught, good ones pass', () => {
  const page = (body, script = '', style = '') => `<template><style>${style}</style><div id="root" dir="rtl" lang="ar">${body}</div><script>${script}</script></template>`;
  const codes = (html) => sceneProblems(html, { families: ['Inter'] }).map((p) => p.code);
  const title = '<h1 id="t">قهوتك وصلت</h1>';
  for (const script of ['new SplitText("#t", { type: "words,chars" })', 'SplitText.create("#t", {\n type: "chars" })', 't.textContent.split("")', "text.split('')", 'text.split(/(?:)/)', '[...el.textContent]', 'Array.from(el.textContent)', 'new Intl.Segmenter("ar", { granularity: "grapheme" })']) {
    assert.deepEqual(codes(page(title, script)), ['arabic_split_by_character'], script);
  }
  assert.deepEqual(codes(page('<span>ق</span><span>هْ</span><span>و</span>')), ['arabic_split_by_character']);
  for (const script of ['new SplitText("#t", { type: "words" })', 't.textContent.split(" ")', 'text.split(/\\s+/)', '[...document.querySelectorAll(".word")]', 'Array.from(root.children)', 'const chars = 4;']) assert.deepEqual(codes(page(title, script)), [], script);

  assert.deepEqual(codes('<template><div id="root" lang="ar"><p>مرحبا</p></div></template>'), ['arabic_direction']);
  assert.deepEqual(codes('<template><div id="root" dir="rtl"><p dir="ltr">مرحبا</p></div></template>'), ['arabic_direction']);
  assert.deepEqual(codes('<template><div id="root" dir="ltr"><img src="a.png"><br><p dir="rtl">مرحبا <b>بك</b></p></div></template>'), []);
  assert.deepEqual(codes(page(title, '', 'h1 { letter-spacing: 2px; }')), ['arabic_letter_spacing']);
  assert.deepEqual(codes(page(title, '', 'h1 { letter-spacing: 0; font-family: var(--ms-font-ar); }')), []);
  assert.deepEqual(codes(page(title, '', 'h1 { font-family: "Comic Sans MS", Inter; }')), ['font_not_approved']);
  assert.deepEqual(codes('<div id="root" data-width="1080"><p>Hi</p></div><script>new SplitText("p", { type: "chars" })</script>'), ['fixed_size'], 'English may split by character');
});

test('T5.1 check: strict rules for 9:16, captions keep the pace of the voice', () => {
  const finding = (code, sourceFile = 'compositions/ar/s01.html') => ({ code, severity: 'warning', sourceFile, message: code });
  const report = { layout: { findings: [finding('outside_safe_zone'), finding('text_below_floor'), finding('line_unread'), finding('line_unread', 'compositions/ar/captions.html'), finding('overlap'), finding('composition_unmounted', 'compositions/en/s01.html'), finding('timeline_track_too_dense', 'compositions/ar/captions.html')] }, lint: { findings: [{ code: 'x', severity: 'info' }] } };
  assert.deepEqual(judge(report, '9x16').errors.map((e) => e.code), ['outside_safe_zone', 'text_below_floor', 'line_unread']);
  assert.deepEqual(judge(report, '16x9').errors.map((e) => e.code), ['line_unread']);
  assert.deepEqual(judge(report, '9x16').warnings.map((e) => e.code), ['line_unread', 'overlap'], 'the other language and long captions are no problem');
  assert.equal(judge({ lint: { findings: [finding('composition_unmounted')] } }, '9x16').warnings.length, 1, 'a forgotten scene is');

  const v = video('gate-b', root);
  const result = runCheck('gate-b', { root, checker: () => ({}) });
  assert.equal(result.ok, true);
  assert.equal(json(v.at('review/check.ar_9x16.json')).variant, 'ar_9x16');
  put(v, { 'hf/compositions/ar/s02.html': '<div dir="ltr">مرحبا</div>' });
  assert.equal(runCheck('gate-b', { root, checker: () => ({}) }).ok, false);
  put(v, files);
});

// ---- costs, lessons, presets, command line ----

test('cost log: sums per agent, working time without waiting, broken lines are skipped', () => {
  addCost({ slug: 'demo', agent: 'audio', credits: '120', note: 'voice' }, root, T);
  addCost({ slug: 'demo', agent: 'audio', tokens: 5000 }, root, T);
  addCost({ slug: 'other', agent: 'audio', credits: 9 }, root, T);
  fs.appendFileSync(path.join(root, '.studio/cost-log.jsonl'), '{"slug":"de');
  const state = { slug: 'demo', preset: 'ad', history: [
    { stage: 'script', started: '2026-01-01T00:00:00Z', ready: '2026-01-01T00:01:00Z', finished: '2026-01-01T05:00:00Z' },
    { stage: 'qa', started: '2026-01-01T06:00:00Z', finished: '2026-01-01T06:00:30Z', failed: true }] };
  const result = summary(state, readCosts(root));
  assert.deepEqual([result.credits, result.tokens, result.agents.audio, result.stage_seconds, result.fix_rounds], [120, 5000, { tokens: 5000, credits: 120 }, { script: 60, qa: 30 }, 1]);
  assert.equal(averageStageSeconds([state]).script, 60);
  assert.throws(() => addCost({ slug: 'demo', agent: 'a', credits: '-1' }, root), /0 or more/);
});

test('lessons: newest first, text of the file stays', () => {
  addLesson({ slug: 'one', stage: 'script', verdict: 'rejected', note: 'too\nlong' }, root, new Date('2026-01-01'));
  addLesson({ slug: 'two', stage: 'qa', verdict: 'approved', note: 'calm', rule: 'keep it' }, root, new Date('2026-01-02'));
  const text = fs.readFileSync(path.join(root, 'docs/lessons.md'), 'utf8');
  assert.ok(text.endsWith('\n- 2026-01-02 two qa: approved, calm → keep it\n- 2026-01-01 one script: rejected, too long\n'));
  assert.ok(text.startsWith('# ') && !text.includes('No videos yet'));
});

test('preset: only a finished video becomes a preset, and it can start a new one', () => {
  assert.throws(() => savePreset('gate-b', 'calm', root), /not finished/);
  const v = video('gate-b', root);
  put(v, { 'state.json': { ...v.state(), status: 'done', outputs: ['gate-b_ar_9x16.mp4'] } });
  savePreset('gate-b', 'calm', root);
  assert.throws(() => savePreset('gate-b', 'calm', root), /already exists/);
  assert.deepEqual(json(path.join(root, 'references/gate-b/reference.json')).videos, ['videos/gate-b/out/gate-b_ar_9x16.mp4']);
  const state = createVideo({ slug: 'from-calm', preset: 'calm' }, root);
  assert.deepEqual([state.lane, state.duration_seconds, state.languages], ['fast', 4, ['ar']]);
});

test('T5.1 the command line: help, JSON, exit codes, and work survives between runs', () => {
  for (const tool of ['state', 'gate', 'check', 'assemble', 'beats', 'cost-log', 'batch', 'preset', 'lessons']) {
    const { status, stdout } = run(`tools/${tool}.mjs`, '--help');
    assert.ok(status === 0 && stdout.startsWith('Usage: ') && stdout.includes('--json') && stdout.includes('Exit code'), tool);
  }
  assert.equal(run('tools/state.mjs', 'init', 'cli', '--preset', 'social').status, 0);
  const blocked = run('tools/state.mjs', 'advance', 'cli');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /missing: Goal/);
  assert.equal(JSON.parse(run('tools/state.mjs', 'status', 'cli', '--json').stdout).stage, 'brief');
  assert.equal(run('tools/gate.mjs', 'cli').status, 1);
  assert.match(run('tools/state.mjs', 'status', 'nope').stderr, /No video called/);
  fs.writeFileSync(path.join(root, 'p.csv'), 'name,features,image,price,cta\nBlue Cup,big,,5,Buy\n');
  assert.equal(run('tools/batch.mjs', path.join(root, 'p.csv'), '--dry-run').status, 0);
  assert.equal(fs.existsSync(path.join(root, 'videos/blue-cup')), false);
  assert.equal(run('tools/batch.mjs', path.join(root, 'p.csv')).status, 0);
  assert.equal(runGate('blue-cup', 'brief', { root }).ok, true);
});

// ---- commands ----

const commandDir = path.join(project, '.claude/commands');
const COMMANDS = ['adapt', 'approve', 'batch', 'doctor', 'hooks', 'new-video', 'reject', 'render', 'save-as-preset', 'status', 'update'];

test('T5.2 the eleven commands have a valid header', () => {
  assert.deepEqual(fs.readdirSync(commandDir).sort(), COMMANDS.map((name) => `${name}.md`));
  for (const name of COMMANDS) {
    const [, head, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(fs.readFileSync(path.join(commandDir, `${name}.md`), 'utf8').replaceAll('\r\n', '\n'));
    assert.match(head, /^description: .{15,}$/m, name);
    if (name !== 'doctor') {
      assert.match(head, /^argument-hint: .+$/m, name);
      assert.ok(body.includes('$ARGUMENTS'), name);
    }
  }
});

test('every tool and script that agents, commands and guides name exists', () => {
  const { scripts } = json(path.join(project, 'package.json'));
  const sources = [path.join(project, 'CLAUDE.md'), path.join(project, 'docs/pipeline.md'), path.join(project, 'docs/TESTING.md'), ...['.claude/agents', '.claude/commands'].flatMap((dir) => fs.readdirSync(path.join(project, dir)).map((file) => path.join(project, dir, file)))];
  const help = {};
  for (const file of sources) {
    const text = fs.readFileSync(file, 'utf8');
    for (const [, tool, rest] of text.matchAll(/node (tools\/[\w-]+\.mjs)([^`\n]*)/g)) {
      assert.ok(fs.existsSync(path.join(project, tool)), `${path.basename(file)}: ${tool}`);
      const command = /^ ([a-z][\w-]*)\b/.exec(rest)?.[1];
      if (tool === 'tools/hf.mjs') { // the options belong to HyperFrames, whose help is in docs/cli
        const page = path.join(project, `docs/cli/hyperframes-${command}.txt`);
        assert.ok(['doctor', 'skills', undefined].includes(command) || fs.existsSync(page), `${path.basename(file)}: hf ${command}`);
        if (fs.existsSync(page)) for (const [option] of rest.matchAll(/(?<= )--?[a-z][\w-]*/g)) assert.ok(fs.readFileSync(page, 'utf8').includes(option), `${path.basename(file)}: hf ${command} ${option}`);
        continue;
      }
      help[tool] ??= run(tool, '--help').stdout;
      if (command) assert.ok(help[tool].includes(command), `${path.basename(file)}: ${tool} ${command}`);
      for (const [option] of rest.matchAll(/--[a-z][\w-]*/g)) assert.ok(option === '--help' || help[tool].includes(option), `${path.basename(file)}: ${tool} ${option}`);
    }
    for (const [, script] of text.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[script], `${path.basename(file)}: npm run ${script}`);
  }
});

test('T6 an approval saves its own video in the private history, never in the project, and a git problem does not stop it', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-git-'));
  try {
    assert.equal(savePrivate('demo', 'x', repo).ok, false, 'nothing to save');
    const git = (...args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).stdout.trim();
    git('init', '-q');
    fs.copyFileSync(path.join(project, '.gitignore'), path.join(repo, '.gitignore'));
    const files = {
      'videos/demo/brief.md': 'a', 'videos/demo/audio/vo.mp3': 'a', 'videos/demo/out/demo.mp4': 'big', 'videos/demo/review/frames/ar/1.png': 'big', 'videos/demo/hf/.env': 'KEY=1',
      'videos/other/brief.md': 'b', 'brand/tokens.json': '{}', 'docs/lessons.md': 'c', '.env': 'KEY=1', 'tools/x.mjs': 'd',
    };
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
      fs.writeFileSync(path.join(repo, name), text);
    }
    const saved = savePrivate('demo', 'video(demo): script approved', repo);
    assert.equal(saved.ok, true, saved.message);
    const own = (...args) => privateGit(repo, ...args).stdout.trim();
    assert.equal(own('log', '-1', '--format=%s'), 'video(demo): script approved');
    assert.deepEqual(own('ls-tree', '-r', '--name-only', 'HEAD').split('\n'), ['brand/tokens.json', 'docs/lessons.md', 'videos/demo/audio/vo.mp3', 'videos/demo/brief.md']);
    assert.equal(savePrivate('demo', 'again', repo).ok, false, 'nothing new');
    git('add', '-A');
    assert.deepEqual(git('ls-files').split('\n'), ['.gitignore', 'tools/x.mjs'], 'nothing of the producer can get into the public project');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('missing own files are made from the templates, and existing ones stay as they are', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-own-'));
  try {
    fs.mkdirSync(path.join(dir, 'brand'));
    fs.writeFileSync(path.join(dir, 'brand/voices.json'), '{"mine":true}');
    const made = ensureWorkspace(dir, project);
    assert.ok(made.includes('brand/tokens.json') && made.includes('components/shared/theme.css') && !made.includes('brand/voices.json'));
    assert.equal(fs.readFileSync(path.join(dir, 'brand/voices.json'), 'utf8'), '{"mine":true}');
    assert.deepEqual(ensureWorkspace(dir, project), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
