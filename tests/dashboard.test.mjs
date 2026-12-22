import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEMO_CREDITS, DEMO_NOW, writeDemo } from '../dashboard/demo.mjs';
import { createDashboard } from '../dashboard/server.mjs';
import { ROLES, buildState } from '../dashboard/state.mjs';
import { STRINGS } from '../dashboard/strings.mjs';
import { clock, render, short } from '../dashboard/view.mjs';
import { STAGES } from '../tools/lib/video.mjs';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-board-'));
const servers = [];
after(() => {
  for (const server of servers) server.close();
  fs.rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  for (const name of fs.readdirSync(root)) fs.rmSync(path.join(root, name), { recursive: true, force: true });
});

const SECRET = 'sk_test_only_0123456789abcdef';
const NOW = DEMO_NOW;
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString();
const write = (name, content, at) => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  if (at) fs.utimesSync(file, new Date(at), new Date(at));
  return file;
};
const videoState = (slug, extra = {}) => write(`videos/${slug}/state.json`, {
  slug, title: slug, preset: 'social', lane: 'fast', languages: ['ar', 'en'], aspects: ['9x16', '16x9'], duration_seconds: 8, stage: 'scenes', status: 'running',
  approvals: {}, rounds: { qa: 0 }, fixes: [], outputs: [], stages: { scenes: { started: ago(60) } }, history: [], created: ago(600), updated: ago(60), ...extra,
});
const state = (options) => buildState(root, { now: NOW, home: project, ...options });

async function start(options) {
  const server = createDashboard({ root, check: async () => 'missing', claude: { status: async () => 'ready', open: () => true }, updates: async () => null, ...options });
  servers.push(server);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  /** Sends the path exactly as written. fetch would tidy up "../" first. */
  return (name, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const own = headers.origin === 'own' ? { origin: `http://127.0.0.1:${port}` } : {};
    const req = http.request({ host: '127.0.0.1', port, path: name, method, headers: { ...headers, ...own } }, (res) => {
      let text = '';
      res.setEncoding('latin1').on('data', (chunk) => { text += chunk; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(Buffer.from(text, 'latin1')) }));
    });
    req.on('error', reject).end(body);
  });
}

// ---------- T7.1 ----------

test('T7.1 the server answers with the page and with valid data from the example studio', async () => {
  const get = await start({ demo: true });
  for (const [name, type] of [['/', 'text/html'], ['/app.mjs', 'text/javascript'], ['/view.mjs', 'text/javascript'], ['/strings.mjs', 'text/javascript'], ['/style.css', 'text/css']]) {
    const page = await get(name);
    assert.deepEqual([page.status, page.headers['content-type'].split(';')[0]], [200, type], name);
  }
  const data = (await get('/api/state')).json();
  assert.equal(data.demo, true);
  assert.deepEqual([data.kpis.active, data.kpis.open, data.kpis.tokens_today, data.kpis.tokens_video, data.kpis.first_pass.percent], [2, 3, 412000, 265800, 71]);
  assert.deepEqual(data.video.stages.map((s) => s.status), [...Array(6).fill('done'), 'running', ...Array(3).fill('waiting')]);
  assert.deepEqual(data.video.review.frames.map((f) => f.verdict), ['pass', 'pass', 'pass', 'pass', 'issue', 'checking', 'pass', 'pass']);
  assert.deepEqual(data.agents.map((a) => a.type), ROLES);
  assert.equal(data.video.outputs.length, 4);
  assert.deepEqual(data.queue.map((q) => q.status), ['running', 'approval', 'waiting', 'done', 'done', 'done']);
  assert.ok(data.log.some((entry) => entry.code === 'compact'), 'T6.5: compacting shows in the activity list');
});

test('T7.1 an empty studio is a normal state, and ?demo works on a running board', async () => {
  const get = await start();
  const empty = (await get('/api/state')).json();
  assert.deepEqual([empty.demo, empty.video, empty.queue, empty.log, empty.kpis.tokens_today, empty.kpis.eta_seconds], [false, null, [], [], 0, null]);
  assert.equal((await get('/api/state?demo')).json().video.slug, 'qahwati-launch');
});

test('T7.1 the command prints the address, and a second start says that the port is taken', async () => {
  const run = (port) => spawn(process.execPath, ['dashboard/server.mjs', '--port', port], { cwd: project, env: { ...process.env, MOTION_STUDIO_ROOT: root } });
  const said = (child, stream) => new Promise((resolve) => { child[stream].setEncoding('utf8').once('data', resolve); });
  const free = await new Promise((resolve) => {
    const probe = http.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(String(port))); });
  });
  const first = run(free);
  try {
    assert.match(await said(first, 'stdout'), new RegExp(`http://localhost:${free}`));
    const second = run(free);
    assert.match(await said(second, 'stderr'), /is taken/);
    assert.equal(await new Promise((resolve) => { second.on('exit', resolve); }), 1);
  } finally {
    first.kill();
  }
});

// ---------- T7.2 ----------

test('T7.2 .env, ../ and everything outside the review and output folders are not found', async () => {
  write('.env', `ELEVENLABS_API_KEY=${SECRET}\n`);
  write('.studio/credits.json', { remaining: 5, limit: 10, checked_at: new Date().toISOString() });
  videoState('demo');
  write('videos/demo/out/demo_ar_9x16.mp4', 'x');
  write('videos/demo/out/notes.txt', 'x');
  write('videos/demo/hf/index.html', 'x');
  write('private/secret.png', SECRET);
  fs.symlinkSync(path.join(root, 'private'), path.join(root, 'videos', 'demo', 'review'), 'junction');
  const get = await start();
  assert.equal((await get('/files/demo/out/demo_ar_9x16.mp4')).status, 200, 'the test looks in the right place');
  for (const name of [
    '/.env', '/../.env', '/../../.env', '/%2e%2e/.env', '/..%2f.env', '/..%5c.env', '/.env.example', '//.env', '//localhost/.env', '/files/.env', '/files/../.env',
    '/files/demo/out/../../../.env', '/files/demo/out/..%2f..%2f..%2f.env', '/files/demo/out/%2e%2e/%2e%2e/%2e%2e/.env', '/files/demo/out/..\\..\\..\\.env', '/files/demo/out/.env', '/files/../../.env', '/files/demo/out/%00.mp4',
    '/files/demo/state.json', '/files/demo/out/notes.txt', '/files/demo/hf/index.html', '/files/demo/review/secret.png', '/files/none/out/a.mp4', '/files/demo/out/',
    '/package.json', '/server.mjs', '/state.mjs', '/demo.mjs', '/.studio/credits.json', '/.studio/agents.json', '/tools/elevenlabs.mjs', '/dashboard/server.mjs', '/constructor',
  ]) {
    const answer = await get(name);
    assert.equal(answer.status, 404, name);
    assert.ok(!answer.text.includes(SECRET), name);
  }
  const data = await get('/api/state');
  assert.equal(data.status, 200);
  assert.ok(!data.text.includes(SECRET) && !data.text.includes(root.replaceAll('\\', '\\\\')), 'neither the key nor a folder of this PC');
});

test('T7.2 only this PC may ask, and nothing can be changed', async () => {
  const get = await start();
  assert.equal((await get('/api/state', { headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await get('/api/state', { headers: { host: 'localhost.evil.example' } })).status, 403);
  assert.equal((await get('/api/state', { headers: { host: 'localhost:4317' } })).status, 200);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await get('/api/state', { method })).status, 405, method);
  const page = await get('/');
  assert.match(page.headers['content-security-policy'], /default-src 'none'; script-src 'self'/);
  assert.equal(page.headers['access-control-allow-origin'], undefined);
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(page.text), 'the page loads nothing from the internet');
});

test('a video player can ask for a part of a file', async () => {
  videoState('demo');
  write('videos/demo/out/demo_ar_9x16.mp4', '0123456789');
  const get = await start();
  const part = (range) => get('/files/demo/out/demo_ar_9x16.mp4?v=1', { headers: { range } });
  const answers = [await part('bytes=2-4'), await part('bytes=7-'), await part('bytes=-2'), await part('bytes=5-99')];
  assert.deepEqual(answers.map((a) => [a.status, a.text, a.headers['content-range']]), [[206, '234', 'bytes 2-4/10'], [206, '789', 'bytes 7-9/10'], [206, '89', 'bytes 8-9/10'], [206, '56789', 'bytes 5-9/10']]);
  assert.equal((await part('bytes=50-')).status, 416);
  const head = await get('/files/demo/out/demo_ar_9x16.mp4', { method: 'HEAD' });
  assert.deepEqual([head.status, head.text, head.headers['content-length'], head.headers['content-type']], [200, '', '10', 'video/mp4']);
});

// ---------- T7.3 ----------

const shape = (table) => Object.fromEntries(Object.entries(table).map(([key, value]) => [key, typeof value === 'object' ? shape(value) : typeof value]));

test('T7.3 both languages have the same words, and a word for everything that can appear', () => {
  const { ar, en } = STRINGS;
  assert.deepEqual(shape(ar), shape(en));
  assert.deepEqual([ar.dir, en.dir], ['rtl', 'ltr']);
  for (const t of [ar, en]) {
    assert.deepEqual(Object.keys(t.stage), STAGES);
    assert.deepEqual(Object.keys(t.agent), ROLES);
    for (const role of ROLES) assert.ok(t.task[role], role);
    for (const file of fs.readdirSync(path.join(project, 'presets'))) assert.ok(t.preset[file.replace('.json', '')], file);
  }
  const codes = [...fs.readFileSync(path.join(project, 'dashboard/state.mjs'), 'utf8').matchAll(/code: (.+?), kind:/g)].flatMap(([, code]) => [...code.replace(/=== '\w+'/g, '').matchAll(/'(\w+)'/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(codes)].sort(), Object.keys(ar.event).sort());
  const page = fs.readFileSync(path.join(project, 'dashboard/index.html'), 'utf8');
  for (const [, key] of page.matchAll(/data-(?:t|label)="(\w+)"/g)) assert.equal(typeof ar[key], 'string', key);
});

test('T7.3 the board in Arabic and in English', () => {
  writeDemo(root);
  const data = state({ credits: DEMO_CREDITS });
  const [ar, en] = ['ar', 'en'].map((lang) => Object.values(render(data, lang)).join('\n'));
  assert.match(ar, /خط الإنتاج[\s\S]*تنتظر|خط الإنتاج[\s\S]*في الانتظار/);
  assert.match(ar, /المشهد 5: سطر العنوان/);
  assert.match(en, /Pipeline[\s\S]*Waiting/);
  assert.match(en, /Scene 5: the headline/);
  for (const html of [ar, en]) assert.doesNotMatch(html, /undefined|NaN|\[object|null/);
  const own = /<bdi>[\s\S]*?<\/bdi>/g;
  assert.doesNotMatch(en.replace(own, ''), /[\u0600-\u06ff]/, 'no Arabic word is left in the English board');
});

test('T7.3 every state of a video can be drawn in both languages', () => {
  for (const [stage, status] of [...STAGES.map((name) => [name, 'running']), ['script', 'waiting_approval'], ['storyboard', 'waiting_hook'], ['qa', 'needs_producer'], ['deliver', 'done']]) {
    videoState('demo', { stage, status, stages: { [stage]: { started: ago(30) } } });
    for (const lang of ['ar', 'en']) assert.doesNotMatch(Object.values(render(state(), lang)).join(''), /undefined|NaN|\[object/, `${stage} ${status} ${lang}`);
  }
  videoState('demo', { stage: 'storyboard', status: 'waiting_approval' });
  assert.match(render(state(), 'ar').current, /ينتظر اعتمادك: الستوريبورد[\s\S]*\/approve storyboard/);
});

test('T7.3 text from files is shown as text, never as code', () => {
  const bad = '<img src=x onerror=alert(1)>"\'';
  videoState('demo', { title: bad, preset: bad, fixes: [{ at: ago(5), stage: 'scenes', note: bad, open: true }] });
  write('.studio/agents.json', { agents: [{ id: 'a', type: bad, model: bad, status: 'running', task: bad, slug: 'demo', started: ago(5) }] });
  write('videos/demo/review/report.json', { variant: 'ar_9x16', verdict: 'fail', issues: [{ scene: bad, severity: 'major', issue: bad }] });
  const html = Object.values(render(state(), 'en')).join('');
  assert.ok(html.includes('&lt;img') && !html.includes('<img src=x'));
});

test('numbers and times', () => {
  assert.deepEqual([0, 999, 1000, 48200, 999_940, 999_960, 1_250_000].map(short), ['0', '999', '1K', '48.2K', '999.9K', '1M', '1.3M']);
  assert.deepEqual([0, 59.6, 400, 3725].map(clock), ['0:00', '1:00', '6:40', '1:02:05']);
  const { ar } = STRINGS;
  assert.deepEqual([1, 2, 8, 15, 100, 103].map(ar.seconds), ['ثانية واحدة', 'ثانيتان', '8 ثوانٍ', '15 ثانية', '100 ثانية', '103 ثوانٍ']);
});

// ---------- What the data means ----------

test('the time left: the first guess of the preset, then real averages; waiting for the producer is not counted', () => {
  const guess = JSON.parse(fs.readFileSync(path.join(project, 'presets/social.json'))).stage_seconds;
  assert.deepEqual(Object.keys(guess), STAGES);
  const rest = ['check', 'qa', 'render', 'adapt', 'deliver'].reduce((total, stage) => total + guess[stage], 0);
  videoState('demo');
  let { video } = state();
  assert.deepEqual([video.eta_from, video.eta_seconds, video.progress], ['preset', guess.scenes - 60 + rest, 42]);
  videoState('old', { status: 'done', stage: 'deliver', updated: ago(9000), history: STAGES.map((stage) => ({ stage, started: ago(9999), ready: ago(9989), finished: ago(9000) })) });
  ({ video } = state());
  assert.deepEqual([video.slug, video.eta_from, video.eta_seconds, video.progress], ['demo', 'history', 50, 49]);
  videoState('demo', { stage: 'storyboard', status: 'waiting_approval', stages: { storyboard: { started: ago(9000) } } });
  assert.equal(state().video.eta_seconds, 70);
});

test('a finished video stays on the board until the next one starts', () => {
  videoState('demo', { status: 'done', stage: 'deliver' });
  const { video, kpis } = state();
  assert.deepEqual([video.slug, video.progress, video.eta_seconds, kpis.active, kpis.open], ['demo', 100, null, 0, 0]);
  assert.ok(video.stages.every((stage) => stage.status === 'done'));
});

test('agents: parallel work, interrupted agents and guests', () => {
  videoState('demo');
  const agent = (id, type, extra) => ({ id, type, model: 'claude-sonnet-5-6', status: 'running', task: id, slug: 'demo', started: ago(40), finished: null, ...extra });
  const quiet = write('log/quiet.jsonl', '', NOW - 20 * 60_000);
  const busy = write('log/busy.jsonl', '', NOW - 60_000);
  write('.studio/agents.json', { agents: [
    agent('s1', 'scene-builder', { started: ago(90) }), agent('s2', 'scene-builder'), agent('s3', 'scene-builder', { status: 'done', finished: ago(10) }),
    agent('q1', 'qa-reviewer', { started: ago(3000), log: quiet }), agent('r1', 'renderer', { started: ago(3000), log: busy }), agent('old', 'audio', { started: ago(8000) }), agent('x', 'Explore'),
    agent('d', 'director', { slug: null, status: 'idle', finished: ago(5) }), agent('other', 'adapter', { slug: 'another', status: 'done', finished: ago(5) }),
  ] });
  const of = (type) => state().agents.find((item) => item.type === type);
  assert.deepEqual([of('scene-builder').running, of('scene-builder').since], [2, ago(90)]);
  assert.deepEqual(['qa-reviewer', 'renderer', 'audio', 'Explore', 'director', 'adapter', 'assets'].map((type) => of(type).status), ['stopped', 'running', 'stopped', 'running', 'idle', 'waiting', 'waiting']);
  assert.equal(of('assets').model, 'haiku', 'from the agent file');
  assert.match(render(state(), 'en').agents, /Scene builder <span class="num" dir="ltr">×2/);
});

test('review frames: one a scene when there are many, and ready files can be opened', () => {
  videoState('demo', { stage: 'qa' });
  const scenes = Object.fromEntries([...Array(6)].map((_, i) => [`s0${i + 1}`, { start: i * 4, duration: 4 }]));
  write('videos/demo/storyboard.json', { timing: { ar: { scenes } } });
  for (let i = 0; i < 12; i++) write(`videos/demo/review/frames/ar_9x16/beat-${String(i + 1).padStart(2, '0')}-at-${Math.floor(i / 2) * 4 + (i % 2 ? 2 : 0.3)}s.png`, 'png');
  write('videos/demo/review/frames/ar_9x16/seam-01-1-at-2.8s.png', 'png');
  write('videos/demo/out/demo_ar_9x16.mp4', 'done', NOW - 60_000);
  write('videos/demo/out/demo_en_9x16.mp4', 'half', NOW - 1000);
  const { video } = state();
  assert.deepEqual(video.review.frames.map((f) => [f.scene, f.time, f.verdict]), [...Array(6)].map((_, i) => [`s0${i + 1}`, i * 4 + 2, 'checking']));
  assert.match(video.review.frames[0].url, /^\/files\/demo\/review\/frames\/ar_9x16\/beat-02-at-2s\.png\?v=\d+$/);
  assert.deepEqual(video.outputs.map((o) => Boolean(o.url)), [true, false, false, false], 'a file that is still being written is not offered');
});

test('a file that is half written keeps its last good content', () => {
  const file = videoState('demo');
  assert.equal(state().video.slug, 'demo');
  fs.writeFileSync(file, '{"slug":"de');
  assert.equal(state().video.slug, 'demo');
  write('videos/broken/state.json', '{');
  write('.studio/events.jsonl', `${JSON.stringify({ at: ago(3), event: 'compact', slug: 'demo' })}\n{"at":`);
  assert.deepEqual(state().log.filter((e) => e.code === 'compact').length, 1);
});

// ---------- Credits and the key ----------

test('credits are asked for at most every 5 minutes', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  t.after(() => mock.timers.reset());
  let asked = 0;
  const get = await start({ check: async () => { asked += 1; write('.studio/credits.json', { plan: 'creator', remaining: 90 - asked, limit: 100, checked_at: new Date().toISOString() }); return null; } });
  const read = async () => (await get('/api/state')).json().credits;
  await read();
  assert.deepEqual([(await read()).status, (await read()).remaining, asked], ['ok', 89, 1]);
  mock.timers.setTime(NOW + 4 * 60_000);
  await read();
  assert.equal(asked, 1);
  mock.timers.setTime(NOW + 5 * 60_000 + 1);
  await read();
  await read();
  assert.equal(asked, 2);
});

test('the key: saved once, never sent back, only from this page', async () => {
  let answer = 'missing';
  const get = await start({ check: async () => answer });
  await get('/api/state');
  const headers = { origin: 'own', 'content-type': 'application/json' };
  const post = (key, extra = {}) => get('/api/key', { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify({ key }) });
  const env = path.join(root, '.env');

  assert.equal((await post(SECRET, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(SECRET, { origin: '' })).status, 403);
  assert.equal((await post(SECRET, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await get('/api/key')).status, 405);
  assert.equal((await get('/api/key?demo', { method: 'POST', headers, body: '{}' })).status, 403);
  for (const key of ['', 'short', `${SECRET} ${SECRET}`, undefined]) assert.equal((await post(key)).status, 400);
  assert.equal((await post('k'.repeat(5000))).status, 400);
  assert.ok(!fs.existsSync(env), 'nothing was saved by a wrong request');

  write('.env', '# mine\nELEVENLABS_API_KEY=\nELEVENLABS_BASE_URL=https://api.elevenlabs.io\n');
  answer = 'refused';
  const refused = await post(SECRET);
  assert.deepEqual([refused.status, refused.json()], [200, { status: 'refused' }]);
  assert.equal(fs.readFileSync(env, 'utf8'), `# mine\nELEVENLABS_API_KEY=${SECRET}\nELEVENLABS_BASE_URL=https://api.elevenlabs.io\n`);

  answer = null;
  write('.studio/credits.json', { remaining: 5, limit: 10, checked_at: ago(0) });
  assert.deepEqual((await post(`${SECRET}2`)).json(), { status: 'ok' });
  assert.equal((await post(SECRET)).status, 409, 'a working key is not replaced from the page');
  assert.ok(!(await get('/api/state')).text.includes(SECRET));
});

// ---------- Claude and updates ----------

test('Claude: the board shows the status and only opens the sign-in window', async () => {
  let status = 'signed_out';
  let opened = 0;
  const get = await start({ claude: { status: async () => status, open: () => { opened += 1; return true; } } });
  const post = (headers) => get('/api/claude', { method: 'POST', headers: { origin: 'own', 'content-type': 'application/json', ...headers }, body: '{}' });
  await get('/api/state');
  assert.equal((await get('/api/state')).json().claude, 'signed_out');
  assert.match(render({ ...state({ claude: 'signed_out' }) }, 'en').accounts, /data-do="claude"/);
  assert.deepEqual([(await post({ origin: 'https://evil.example' })).status, (await post({ 'content-type': 'text/plain' })).status, (await get('/api/claude')).status, opened], [403, 403, 405, 0]);
  assert.deepEqual((await post()).json(), { opened: true });
  assert.equal((await post()).status, 409, 'a second click does not open a second window');
  assert.equal(opened, 1);
  status = 'ready';
  const other = await start({ claude: { status: async () => 'ready', open: () => assert.fail('nothing to open') } });
  await other('/api/state');
  assert.equal((await other('/api/claude', { method: 'POST', headers: { origin: 'own', 'content-type': 'application/json' }, body: '{}' })).status, 409);
  assert.doesNotMatch(render(state({ claude: 'ready' }), 'en').accounts, /data-do="claude"/);
});

test('an update is announced in the language of the board, and its text is never code', () => {
  const update = { current: '0.2.0', latest: '0.3.0', news: { ar: ['ميزة <b>جديدة</b>'], en: ['A new feature'] } };
  const [ar, en, none] = [render(state({ update }), 'ar').accounts, render(state({ update }), 'en').accounts, render(state(), 'ar').accounts];
  assert.ok(ar.includes('يوجد تحديث') && ar.includes('ميزة &lt;b&gt;') && ar.includes('/update') && !ar.includes('A new feature'));
  assert.ok(en.includes('0.3.0') && en.includes('A new feature'));
  assert.ok(!none.includes('/update'));
});
