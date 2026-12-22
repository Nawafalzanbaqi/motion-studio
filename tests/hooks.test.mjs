import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMMANDS, withCommands } from '../tools/allow-commands.mjs';
import { compactNote, readLines, record, resumeInfo, sumUsage } from '../tools/hooks/event.mjs';
import { lintScene, sceneFile } from '../tools/hooks/scene-lint.mjs';

const project = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-hooks-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const T = (seconds) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();
const write = (name, content) => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
};
const studio = (name) => JSON.parse(fs.readFileSync(path.join(root, '.studio', name), 'utf8'));
const jsonl = (name) => fs.readFileSync(path.join(root, '.studio', name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const answer = (id, output, extra = {}) => JSON.stringify({ type: 'assistant', message: { id, model: 'claude-sonnet-5-6', usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: output }, ...extra } }) + '\n';
const videoState = (slug, extra = {}) => write(`videos/${slug}/state.json`, { slug, stage: 'scenes', status: 'running', lane: 'fast', approvals: { script: {}, storyboard: {} }, rounds: { qa: 0 }, fixes: [], history: [], updated: T(0), ...extra });

const main = write('log/session-1.jsonl', '');
const base = { session_id: 'session-1', transcript_path: main, cwd: root };
const send = (hook_event_name, extra, at) => record({ ...base, hook_event_name, ...extra }, { root, now: T(at) });

beforeEach(() => {
  for (const dir of ['.studio', 'videos']) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  fs.writeFileSync(main, '');
});

test('T6.1 a subagent from start to stop: status, task, model, video, tokens', async () => {
  videoState('demo');
  videoState('demo-two', { updated: T(5) });
  await send('SessionStart', { source: 'startup', model: 'claude-opus-5-6' }, 0);
  await send('UserPromptSubmit', { prompt: 'a private sentence' }, 1);
  write('log/session-1/subagents/agent-a1.meta.json', { agentType: 'scene-builder', description: 'Build s01', model: 'claude-sonnet-5-6' });
  await send('SubagentStart', { agent_id: 'a1', agent_type: 'scene-builder' }, 2);
  let agent = studio('agents.json').agents.find((item) => item.id === 'a1');
  assert.deepEqual([agent.type, agent.status, agent.task, agent.model], ['scene-builder', 'running', 'Build s01', 'claude-sonnet-5-6']);
  assert.ok(agent.log.endsWith('agent-a1.jsonl') && studio('agents.json').agents.find((item) => item.type === 'director').log === main, 'the dashboard sees from the log file whether the agent still works');

  const user = JSON.stringify({ type: 'user', message: { content: 'Build s01 of the video demo in ar' } }) + '\n';
  const file = write('log/session-1/subagents/agent-a1.jsonl', user + answer('m1', 10) + answer('m1', 10) + answer('m2', 20));
  await send('SubagentStop', { agent_id: 'a1', agent_type: 'scene-builder', agent_transcript_path: file, last_assistant_message: 'DONE secret text' }, 62);
  agent = studio('agents.json').agents.find((item) => item.id === 'a1');
  assert.deepEqual([agent.status, agent.tokens, agent.cache_read, agent.slug, agent.finished], ['done', 234, 2000, 'demo', T(62)], 'an answer on two lines counts once, and the video in the task wins');
  assert.deepEqual(jsonl('events.jsonl').map((e) => e.event), ['session_start', 'prompt', 'agent_start', 'agent_stop']);
  const { seconds, tokens, slug, stage } = jsonl('events.jsonl').at(-1);
  assert.deepEqual({ seconds, tokens, slug, stage }, { seconds: 60, tokens: 234, slug: 'demo', stage: 'scenes' });
  assert.ok(!/private|secret/.test(fs.readFileSync(path.join(root, '.studio/events.jsonl'), 'utf8')), 'nothing that was said is logged');

  fs.appendFileSync(file, answer('m3', 5));
  await send('SubagentStop', { agent_id: 'a1', agent_type: 'scene-builder', agent_transcript_path: file }, 90);
  assert.deepEqual(jsonl('cost-log.jsonl').map((c) => [c.slug, c.agent, c.tokens, c.model]), [['demo', 'scene-builder', 234, 'claude-sonnet-5-6'], ['demo', 'scene-builder', 107, 'claude-sonnet-5-6']], 'a second stop adds only what is new');
});

test('T6.1 a start that is logged after the stop does not bring the agent back', async () => {
  await send('SubagentStop', { agent_id: 'a1', agent_type: 'audio' }, 5);
  await send('SubagentStart', { agent_id: 'a1', agent_type: 'audio' }, 3);
  assert.equal(studio('agents.json').agents[0].status, 'done');
  await send('SubagentStart', { agent_id: 'a1', agent_type: 'audio' }, 9);
  assert.equal(studio('agents.json').agents[0].status, 'running', 'a new message wakes it up');
});

test('T6.1 nameless helpers of the app are not part of the team', async () => {
  await send('UserPromptSubmit', {}, 1);
  await send('SubagentStop', { agent_id: 'x1', agent_type: '' }, 2);
  assert.deepEqual([jsonl('events.jsonl').length, studio('agents.json').agents.map((a) => a.type)], [1, ['director']]);
});

test('T6.1 the main session: every turn counts once, unfinished lines wait', async () => {
  await send('SessionStart', { source: 'startup', model: 'claude-opus-5-6' }, 0);
  await send('UserPromptSubmit', {}, 1);
  assert.equal(studio('agents.json').agents[0].status, 'running');
  fs.appendFileSync(main, answer('m1', 1) + answer('m2', 1).slice(0, 40));
  await send('Stop', {}, 5);
  assert.deepEqual([studio('agents.json').agents[0].status, jsonl('events.jsonl').at(-1).tokens], ['idle', 103]);
  fs.appendFileSync(main, answer('m2', 1).slice(40));
  await send('Stop', {}, 9);
  assert.deepEqual(jsonl('cost-log.jsonl').map((c) => [c.slug, c.agent, c.tokens]), [[null, 'director', 103], [null, 'director', 103]]);
  await send('Stop', {}, 10);
  assert.equal(jsonl('cost-log.jsonl').length, 2, 'no new answer, no cost line');
});

test('T6.1 a session older than the hooks is counted from now on', async () => {
  fs.appendFileSync(main, answer('old', 9999));
  await send('Stop', {}, 1);
  fs.appendFileSync(main, answer('new', 1));
  await send('Stop', {}, 2);
  assert.deepEqual(jsonl('cost-log.jsonl').map((c) => c.tokens), [103]);
});

test('T6.1 the turn that finishes a video still belongs to it', async () => {
  await send('UserPromptSubmit', {}, 1);
  await send('Stop', {}, 2);
  await send('UserPromptSubmit', {}, 10);
  videoState('demo', { status: 'done', stage: 'deliver', updated: T(12) });
  fs.appendFileSync(main, answer('m1', 1));
  await send('Stop', {}, 15);
  assert.equal(jsonl('cost-log.jsonl')[0].slug, 'demo');
});

test('T6.1 a restart marks lost agents as stopped', async () => {
  await send('SubagentStart', { agent_id: 'a1', agent_type: 'audio' }, 1);
  await send('SessionStart', { source: 'compact' }, 2);
  assert.equal(studio('agents.json').agents.find((a) => a.id === 'a1').status, 'running', 'compacting stops nothing');
  await send('SessionStart', { source: 'resume' }, 3);
  assert.equal(studio('agents.json').agents.find((a) => a.id === 'a1').status, 'stopped');
});

test('T6.1 hooks at the same moment lose nothing', async () => {
  const run = (payload) => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(project, 'tools/hooks/event.mjs')], { env: { ...process.env, MOTION_STUDIO_ROOT: root } });
    child.on('close', resolve);
    child.stdin.end(JSON.stringify(payload));
  });
  const codes = await Promise.all(Array.from({ length: 10 }, (_, i) => run({ ...base, hook_event_name: 'SubagentStart', agent_id: `a${i}`, agent_type: 'scene-builder' })));
  assert.deepEqual([...new Set(codes)], [0]);
  assert.equal(jsonl('events.jsonl').length, 10);
  assert.equal(studio('agents.json').agents.length, 10);
  assert.equal(fs.existsSync(path.join(root, '.studio/events.lock')), false);
});

test('T6.1 a broken or unknown call never blocks the work', () => {
  const run = (input) => spawnSync(process.execPath, [path.join(project, 'tools/hooks/event.mjs')], { input, encoding: 'utf8', env: { ...process.env, MOTION_STUDIO_ROOT: root } });
  assert.equal(run('not json').status, 1, 'exit code 2 would block');
  const unknown = run(JSON.stringify({ hook_event_name: 'Notification' }));
  assert.deepEqual([unknown.status, unknown.stdout], [0, '']);
});

test('T6.5 compacting saves where the work stands and tells the Director to read it', async () => {
  videoState('older', { stage: 'storyboard', status: 'waiting_approval', updated: T(1) });
  videoState('demo', { stage: 'scenes', updated: T(9), rounds: { qa: 1 }, fixes: [{ stage: 'script', note: 'shorter', open: false }, { stage: 'scenes', note: 'calmer', open: true }] });
  videoState('finished', { status: 'done', updated: T(20) });
  write('videos/demo/review/report.json', { verdict: 'fail', issues: [{ scene: 's02', severity: 'major', issue: 'text is cut' }] });
  assert.equal(await send('PreCompact', { trigger: 'auto', custom_instructions: null }, 30), '', 'anything printed here would change the summary');

  const event = jsonl('events.jsonl').at(-1);
  assert.deepEqual([event.event, event.trigger, event.slug, event.stage], ['compact', 'auto', 'demo', 'scenes']);
  const resume = studio('resume.json');
  assert.deepEqual([resume.active.slug, resume.active.stage, resume.active.fix_round, resume.active.approved], ['demo', 'scenes', 1, ['script', 'storyboard']]);
  assert.deepEqual(resume.pending_approvals, [{ slug: 'older', approval: 'storyboard' }]);
  assert.deepEqual(resume.open_fixes.map((fix) => fix.note), ['calmer', 'text is cut']);

  const note = await send('SessionStart', { source: 'compact' }, 31);
  assert.ok(note.split('\n').length < 10);
  assert.ok(note.includes('.studio/resume.json') && note.includes('videos/demo/state.json') && !note.includes('text is cut'), 'paths only, no contents');
  for (const source of ['startup', 'clear', 'resume']) assert.equal(await send('SessionStart', { source }, 40), '', source);
});

test('compacting without a video says nothing', () => {
  assert.equal(compactNote(resumeInfo(root, { now: T(0) })), '');
});

test('reading a log: broken lines and invented models are skipped', () => {
  const file = write('log/x.jsonl', 'garbage\n' + answer('m1', 1) + answer('m2', 0, { model: '<synthetic>' }));
  assert.equal(sumUsage(readLines(file).lines).model, 'claude-sonnet-5-6');
  assert.deepEqual(readLines(path.join(root, 'none.jsonl')), { lines: [], end: 0 });
});

test('T6.3 a broken scene comes back with a clear message, everything else passes', () => {
  write('brand/tokens.json', fs.readFileSync(path.join(project, 'templates/brand/tokens.json'), 'utf8'));
  const good = write('videos/demo/hf/compositions/ar/s01.html', '<template><div id="root" dir="rtl"><p>مرحبا</p></div></template>');
  const bad = write('videos/demo/hf/compositions/ar/s02.html', '<template><div id="root" dir="rtl"><p id="t">مرحبا</p></div><script>new SplitText("#t", { type: "chars" })</script></template>');
  const call = (file_path, lint = () => []) => lintScene({ tool_input: { file_path }, cwd: root }, { root, lint });
  assert.equal(call(good), null);
  assert.match(call(bad), /^videos\/demo\/hf\/compositions\/ar\/s02\.html has 1 error\. Fix now:\n- arabic_split_by_character/);
  assert.match(call('videos/demo/hf/compositions/ar/s01.html', () => [{ code: 'x', message: 'broken', fixHint: 'do y' }]), /- x: broken Fix: do y/);
  assert.equal(call(good, () => [{ code: 'root_missing_dimensions', message: 'm' }, { code: 'missing_gsap_script', message: 'm' }]), null, 'a scene is not a whole video');
  assert.equal(call(good, () => { throw new Error('not installed'); }), null, 'a lint that cannot run is not an error of the scene');
  for (const file of ['docs/x.html', 'videos/demo/storyboard.json', '../videos/demo/hf/a.html', 'videos/demo/hf/missing.html', undefined]) assert.equal(sceneFile({ tool_input: { file_path: file }, cwd: root }, root), null, String(file));
});

test('the settings connect every hook, protect the key, and keep the rest', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8'));
  assert.equal(settings.model, 'opus');
  for (const rule of ['Read(./.env)', 'Read(./.env.*)', 'Read(!.env.example)']) assert.ok(settings.permissions.deny.includes(rule), rule);
  assert.ok(settings.permissions.deny.indexOf('Read(!.env.example)') > settings.permissions.deny.indexOf('Read(./.env.*)'), 'an exception works only after the rule');
  const all = Object.entries(settings.hooks).flatMap(([event, groups]) => groups.flatMap((group) => group.hooks.map((hook) => ({ event, matcher: group.matcher, ...hook }))));
  for (const hook of all) {
    assert.equal(hook.command, 'node');
    assert.ok(fs.existsSync(hook.args[0].replace('${CLAUDE_PROJECT_DIR}', project)), hook.args[0]);
    const mustWait = hook.event === 'PreCompact' || hook.event === 'PostToolUse' || hook.matcher === 'compact' || /update-notice/.test(hook.args[0]);
    assert.equal(Boolean(hook.async), !mustWait, `${hook.event} ${hook.matcher ?? ''}`);
  }
  assert.deepEqual([...new Set(all.map((hook) => hook.event))].sort(), ['PostToolUse', 'PreCompact', 'SessionStart', 'Stop', 'SubagentStart', 'SubagentStop', 'UserPromptSubmit']);
  const allowed = withCommands(settings);
  assert.deepEqual(allowed.permissions.deny, settings.permissions.deny);
  assert.equal(withCommands(allowed).permissions.allow.length, allowed.permissions.allow.length, 'running it twice adds nothing');
  assert.ok(COMMANDS.every((command) => allowed.permissions.allow.includes(`Bash(${command})`)));
});
