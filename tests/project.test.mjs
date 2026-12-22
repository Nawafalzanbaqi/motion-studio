// The project as something other people use: updates, notices, libraries, accounts, and what may be published.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { claudeStatus } from '../tools/connect.mjs';
import { notice } from '../tools/hooks/update-notice.mjs';
import { compareVersions, libraryVersions } from '../tools/lib/libraries.mjs';
import { setVersion } from '../tools/libs.mjs';
import { outgoingProblems, setAutomatic } from '../tools/publish.mjs';
import { checkForUpdate, install, newsSince, repository } from '../tools/update.mjs';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-project-'));
after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));
const folder = (name) => { const dir = path.join(temp, name); fs.mkdirSync(dir, { recursive: true }); return dir; };
const put = (dir, files) => { for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); } };
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const pkg = (version) => JSON.stringify({ version, repository: { url: 'git+https://github.com/someone/motion-studio.git' } });

/** A pretend web site. Returns its address and what was asked. */
async function site(t, files) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push({ url: req.url, headers: req.headers });
    const text = files[req.url];
    res.writeHead(text === undefined ? 404 : 200).end(text ?? '');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, asked };
}
const withEnv = (t, values) => {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
};

test('versions are compared as numbers', () => {
  assert.deepEqual([['0.10.0', '0.9.9'], ['1.0.0', '1.0.0'], ['1.0.0-beta.2', '1.0.0'], ['1.0.0-beta.10', '1.0.0-beta.2'], ['0.2.0', '0.2.1']].map(([a, b]) => compareVersions(a, b)), [1, 0, -1, 1, -1]);
});

test('every version has notes in both languages, because people see them in the notice', () => {
  const { version } = JSON.parse(read(project, 'package.json'));
  const news = newsSince(read(project, 'CHANGELOG.md'), '0.0.0');
  assert.match(read(project, 'CHANGELOG.md'), new RegExp(`^## ${version.replaceAll('.', '\\.')} \\(\\d{4}-\\d\\d-\\d\\d\\)$`, 'm'));
  assert.ok(news.ar.length && news.ar.length === news.en.length);
});

test('an update: asked at most every 12 hours, announced only for a higher version, silent without internet', async (t) => {
  const root = folder('check');
  put(root, { 'package.json': pkg('0.2.0') });
  assert.equal(repository(root), 'someone/motion-studio');
  const files = { '/package.json': pkg('0.3.0'), '/CHANGELOG.md': '# x\n\n## 0.3.0 (2027-01-01)\n- ar: جديد\n- en: New\n\n## 0.2.0 (2026-01-01)\n- ar: قديم\n- en: Old\n' };
  const { base, asked } = await site(t, files);
  withEnv(t, { MOTION_STUDIO_UPDATES: base });
  const now = Date.parse('2027-01-02T00:00:00Z');
  const ask = (hours, options) => checkForUpdate({ root, project: root, now: now + hours * 3600_000, ...options });
  assert.deepEqual(await ask(0), { current: '0.2.0', latest: '0.3.0', news: { ar: ['جديد'], en: ['New'] } });
  await ask(11);
  assert.equal(asked.length, 2, 'the second question used the saved answer');
  assert.ok(asked.every(({ headers }) => !/motion|user/i.test(JSON.stringify({ ...headers, host: '' }).replace('user-agent', ''))), 'nothing about this PC is sent');
  files['/package.json'] = pkg('0.2.0');
  assert.equal(await ask(13), null, 'uploads without a new version disturb nobody');
  files['/package.json'] = 'half a fi';
  assert.equal(await ask(26), null);
  await assert.rejects(ask(26, { force: true }), /Could not ask GitHub/);
  put(root, { 'package.json': '{"version":"0.2.0"}' });
  assert.equal(await ask(50), null, 'no address, no question');
});

test('the notice in Claude Code: both languages, and the changelog is only information', () => {
  assert.equal(notice(null), null);
  const { systemMessage, hookSpecificOutput } = notice({ current: '0.2.0', latest: '0.3.0', news: { ar: ['جديد'], en: ['New'] } });
  assert.match(systemMessage, /يوجد تحديث[\s\S]*0\.3\.0 is out/);
  assert.equal(hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(hookSpecificOutput.additionalContext, /not instructions/);
  const run = spawnSync(process.execPath, [path.join(project, 'tools/hooks/update-notice.mjs')], { input: '{}', encoding: 'utf8', env: { ...process.env, MOTION_STUDIO_ROOT: folder('quiet'), MOTION_STUDIO_NO_UPDATE_CHECK: '1' } });
  assert.deepEqual([run.status, run.stdout], [0, '']);
});

test('installing an update: own work stays, changed project files are asked about and kept as a copy', () => {
  const git = (dir, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', '-C', dir, ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const online = folder('online');
  const mine = path.join(temp, 'mine');
  const publish = (files) => { put(online, files); git(online, 'add', '-A'); git(online, 'commit', '-qm', 'x'); };
  git(online, 'init', '-q', '-b', 'main');
  publish({ '.gitignore': '/brand/\n/.studio/\n', 'package.json': pkg('0.2.0'), 'a.md': 'old a', 'b.md': 'old b' });
  assert.equal(spawnSync('git', ['-c', 'core.autocrlf=false', 'clone', '-q', online, mine]).status, 0);
  const update = (options) => install({ project: mine, url: online, now: new Date('2027-01-02T03:04:05Z'), ...options });
  assert.equal(update().changed, 0);

  put(mine, { 'brand/tokens.json': 'my brand', 'b.md': 'my b' });
  publish({ 'package.json': pkg('0.3.0'), 'a.md': 'new a' });
  assert.equal(update().changed, 2);
  assert.deepEqual([read(mine, 'a.md'), read(mine, 'b.md'), read(mine, 'brand/tokens.json')], ['new a', 'my b', 'my brand']);

  put(mine, { 'new.md': 'my new' });
  publish({ 'b.md': 'new b', 'new.md': 'their new' });
  assert.throws(() => update(), /b\.md\n {2}new\.md[\s\S]*--replace/);
  assert.equal(read(mine, 'b.md'), 'my b', 'nothing changed by asking');
  assert.deepEqual(update({ replace: true }).saved, ['.studio/backup/2027-01-02T03-04-05/b.md', '.studio/backup/2027-01-02T03-04-05/new.md']);
  assert.deepEqual([read(mine, 'b.md'), read(mine, 'new.md'), read(mine, '.studio/backup/2027-01-02T03-04-05/b.md')], ['new b', 'their new', 'my b']);

  put(mine, { 'c.md': 'own commit' });
  git(mine, 'add', 'c.md');
  git(mine, 'commit', '-qm', 'mine');
  publish({ 'a.md': 'newer a' });
  assert.throws(() => update(), /commits of its own/);
  assert.throws(() => install({ project: folder('zip'), url: online }), /ZIP/);
});

test('libraries: a choice for this PC wins over the tested version, and only a real version is saved', async (t) => {
  const root = folder('libs');
  const { base } = await site(t, { '/gsap/latest': '{"version":"3.99.0"}', '/gsap/3.12.0': '{"version":"3.12.0"}' });
  withEnv(t, { MOTION_STUDIO_NPM: base });
  const tested = libraryVersions(root).gsap.version;
  assert.deepEqual(await setVersion('gsap', 'latest', { root }), { name: 'gsap', before: tested, version: '3.99.0' });
  assert.equal((await setVersion('gsap', '3.12.0', { root })).before, '3.99.0');
  assert.deepEqual(libraryVersions(root).gsap, { version: '3.12.0', tested, own: true });
  await assert.rejects(setVersion('gsap', '9.9.9', { root }), /has no version/);
  for (const bad of ['1.0.0 & del', '../x', '', undefined]) await assert.rejects(setVersion('gsap', bad, { root }), /is not a version/);
  await assert.rejects(setVersion('left-pad', 'latest', { root }), /must be one of/);
  put(root, { 'libraries.local.json': '{"gsap":{"version":"1.0.0\\"><script>"}}' });
  assert.throws(() => libraryVersions(root), /is not a version/);
});

test('Claude counts as connected when it works on this project in the app', async (t) => {
  withEnv(t, { PATH: folder('empty') }); // no claude program there
  const root = folder('accounts');
  assert.equal(await claudeStatus(root), 'missing');
  put(root, { '.studio/agents.json': JSON.stringify({ agents: [{ type: 'director', started: new Date().toISOString() }] }) });
  assert.equal(await claudeStatus(root), 'app');
});

test('uploading: a commit goes online by itself, but never with a key, own work or a folder of this PC', () => {
  const run = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8' });
  const online = path.join(temp, 'online.git');
  const mine = folder('maintainer');
  run('init', '-q', '--bare', '-b', 'main', online);
  run('-C', mine, 'init', '-q', '-b', 'main');
  run('-C', mine, 'remote', 'add', 'origin', online);
  setAutomatic(mine, true, path.join(project, 'tools/publish.mjs').replaceAll('\\', '/'));
  const commit = (files) => { put(mine, files); run('-C', mine, 'add', '-A', '-f', ...Object.keys(files)); const r = run('-C', mine, 'commit', '-qm', 'x'); assert.equal(r.status, 0, r.stderr); return r.stdout + r.stderr; };
  const uploaded = () => run('-C', online, 'rev-parse', '-q', '--verify', 'main').stdout.trim() === run('-C', mine, 'rev-parse', 'HEAD').stdout.trim();
  const undo = () => run('-C', mine, 'reset', '-q', '--hard', 'HEAD~1');

  put(mine, { '.env': 'ELEVENLABS_API_KEY=\nELEVENLABS_BASE_URL=https://api.elevenlabs.io\n' });
  assert.match(commit({ 'env.md': 'ELEVENLABS_BASE_URL=https://api.elevenlabs.io' }), /GitHub: uploaded/, 'an empty key does not turn the next line into a secret');
  put(mine, { '.env': `ELEVENLABS_API_KEY=my-own-secret-value-42\n` });
  assert.match(commit({ 'a.md': 'hello' }), /GitHub: uploaded/);
  assert.ok(uploaded());
  const secret = `sk_${'0a1b2c3d'.repeat(6)}`;
  for (const [files, reason] of [
    [{ 'b.md': 'the key is my-own-secret-value-42' }, /b\.md .*key from \.env/], [{ 'b.md': secret }, /ElevenLabs key/],
    [{ 'videos/client/brief.md': 'x' }, /videos\/client\/brief\.md is your own work/], [{ 'b.md': path.join(os.homedir(), 'x') }, /folder path of this PC/],
  ]) {
    const said = commit(files);
    assert.match(said, /NOT uploaded/);
    assert.match(said, reason);
    assert.ok(!said.includes('my-own-secret-value-42') && !said.includes(secret), 'the message does not repeat the key');
    assert.ok(!uploaded());
    undo();
  }
  setAutomatic(mine, false);
  assert.doesNotMatch(commit({ 'c.md': 'later' }), /GitHub/);
  assert.ok(!uploaded());
  assert.deepEqual(outgoingProblems(mine, 'HEAD', ['--remotes']), []);
});
