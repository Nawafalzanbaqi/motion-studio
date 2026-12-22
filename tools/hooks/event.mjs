// Logs what Claude Code does, for the dashboard and the cost log. Called by the hooks in .claude/settings.json.
// Writes only to .studio/: events.jsonl, agents.json, sessions.json, resume.json, cost-log.jsonl.
// It never logs what was said, and it never blocks: a problem here must not stop the work.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { addCost } from '../cost-log.mjs';
import { isMain, projectRoot, readJson } from '../lib/common.mjs';
import { allVideos, video } from '../lib/video.mjs';
import { nextStep } from '../state.mjs';

const KEEP_AGENTS = 60;
const EVENTS = { SessionStart: 'session_start', UserPromptSubmit: 'prompt', SubagentStart: 'agent_start', SubagentStop: 'agent_stop', Stop: 'stop', PreCompact: 'compact' };

/** Parsed lines of a transcript from a byte offset on. A line that is still being written is left for next time. */
export function readLines(file, offset = 0) {
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (size <= offset) return { lines: [], end: offset };
  const buffer = Buffer.alloc(size - offset);
  const handle = fs.openSync(file, 'r');
  try {
    fs.readSync(handle, buffer, 0, buffer.length, offset);
  } finally {
    fs.closeSync(handle);
  }
  const complete = buffer.lastIndexOf(10) + 1;
  const lines = buffer.subarray(0, complete).toString('utf8').split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
  return { lines, end: offset + complete };
}

/** One answer is spread over several lines with the same id and usage, so every id counts once. */
export function sumUsage(lines) {
  const answers = new Map();
  for (const { type, message } of lines) if (type === 'assistant' && message?.usage) answers.set(message.id, message);
  const total = { tokens: 0, cache_read: 0, model: null };
  for (const { usage, model } of answers.values()) {
    total.tokens += (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0);
    total.cache_read += usage.cache_read_input_tokens ?? 0;
    if (model && !model.startsWith('<')) total.model = model;
  }
  return total;
}

/** The video being worked on: the newest unfinished one, or one that was finished since the work began. */
export function activeVideo(root, since) {
  return allVideos(root).find((state) => state.status !== 'done' || (since && state.updated >= since)) ?? null;
}

/** What has to survive a compacted conversation. */
export function resumeInfo(root, { now, trigger = null }) {
  const states = allVideos(root).filter((state) => state.status !== 'done');
  const [active] = states;
  if (!active) return { saved: now, trigger, active: null, pending_approvals: [], open_fixes: [], read_first: [] };
  const fixes = active.fixes.filter((fix) => fix.open).map(({ stage, note }) => ({ stage, note }));
  const report = readJson(video(active.slug, root).at('review', 'report.json'), null);
  if (report?.verdict === 'fail' && ['scenes', 'check', 'qa'].includes(active.stage)) {
    fixes.push(...report.issues.map(({ scene, severity, issue }) => ({ stage: 'qa', scene, severity, note: issue })));
  }
  return {
    saved: now, trigger,
    active: { slug: active.slug, stage: active.stage, status: active.status, lane: active.lane, approved: Object.keys(active.approvals), fix_round: active.rounds.qa, next: nextStep(active) },
    pending_approvals: states.filter((state) => state.status.startsWith('waiting')).map((state) => ({ slug: state.slug, approval: state.status === 'waiting_hook' ? 'hook' : state.stage })),
    open_fixes: fixes,
    read_first: [`videos/${active.slug}/state.json`],
  };
}

export const compactNote = ({ active }) => (active ? [
  'The conversation was just compacted. Before anything else:',
  '1. Read `.studio/resume.json`.',
  `2. Read \`videos/${active.slug}/state.json\`. It is right where it differs from the summary.`,
  '3. Start your next message with the name of the video and its stage, in the language of the producer. Then go on with `next`.',
  'Only the approvals in `state.json` count. Never assume another one.',
].join('\n') : '');

/** Several hooks may run at the same moment, so changes to the shared files wait for each other. */
async function locked(dir, work) {
  const lock = path.join(dir, 'events.lock');
  for (let attempt = 0; ; attempt++) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      break;
    } catch (error) {
      if (!['EEXIST', 'EPERM', 'EBUSY'].includes(error.code) || attempt > 200) throw error;
      const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > 10_000) fs.rmSync(lock, { force: true }); // left behind by a crash
      await sleep(25);
    }
  }
  try {
    return work();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

/** Written beside the file and renamed, so the dashboard never reads half a file. */
function replaceJson(file, data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(`${file}.tmp`, text);
  try {
    fs.renameSync(`${file}.tmp`, file);
  } catch { // Windows refuses while another program has the file open
    fs.writeFileSync(file, text);
  }
}

function agentDetails(payload) {
  const file = payload.agent_transcript_path ?? path.join(payload.transcript_path?.replace(/\.jsonl$/, '') ?? '', 'subagents', `agent-${payload.agent_id}.jsonl`);
  let meta = {};
  try {
    meta = readJson(file.replace(/\.jsonl$/, '.meta.json'), {});
  } catch { /* being written right now */ }
  return { file, task: meta.description, model: meta.model };
}

/** The video a subagent was told about, when its instructions name one. */
function videoInTask(lines, root) {
  const text = JSON.stringify(lines.filter((line) => line.type === 'user').slice(0, 3).map((line) => line.message?.content) ?? '');
  return allVideos(root).filter((state) => new RegExp(`(?<![\\w-])${state.slug}(?![\\w-])`).test(text)).sort((a, b) => b.slug.length - a.slug.length)[0];
}

/** Handles one hook call. Returns the text Claude should see, which is empty for everything but a compacted session. */
export async function record(payload, { root = projectRoot(), now = new Date().toISOString() } = {}) {
  const event = EVENTS[payload.hook_event_name];
  if (!event) return '';
  if (event.startsWith('agent_') && !payload.agent_type) return ''; // small helpers of the app itself, not of the team
  const dir = path.join(root, '.studio');
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => path.join(dir, name);
  const session = payload.session_id;

  return locked(dir, () => {
    const { agents } = readJson(file('agents.json'), { agents: [] });
    const sessions = readJson(file('sessions.json'), {});
    const entry = { at: now, event, session };
    const agentOf = (id, type) => {
      let agent = agents.find((item) => item.id === id);
      if (!agent) agents.push((agent = { id, type, model: null, status: 'idle', task: null, slug: null, session, started: now, finished: null, tokens: 0, cache_read: 0 }));
      return agent;
    };
    const logSize = () => fs.statSync(payload.transcript_path ?? '', { throwIfNoEntry: false })?.size ?? 0;
    let output = '';

    if (event === 'session_start') {
      entry.source = payload.source;
      sessions[session] ??= { offset: ['startup', 'clear'].includes(payload.source) ? 0 : logSize() };
      // After a restart nothing of this session can still be running.
      if (['startup', 'resume'].includes(payload.source)) for (const agent of agents) if (agent.session === session && agent.status === 'running') Object.assign(agent, { status: 'stopped', finished: now });
      if (payload.source === 'compact') output = compactNote(resumeInfo(root, { now }));
      else agentOf(session, 'director').model ??= payload.model ?? null;
    }

    // A session that began before the hooks existed is counted from now on.
    if (event === 'prompt' || event === 'stop') sessions[session] ??= { offset: logSize() };
    if (event === 'prompt') Object.assign(agentOf(session, 'director'), { status: 'running', started: now, finished: null, log: payload.transcript_path });

    if (event === 'agent_start') {
      const { task, model, file: log } = agentDetails(payload);
      const agent = agentOf(payload.agent_id, payload.agent_type);
      const slug = activeVideo(root)?.slug ?? null;
      const isOver = agent.finished && agent.finished >= now; // its stop was logged while this call waited
      if (!isOver) Object.assign(agent, { status: 'running', started: now, finished: null });
      Object.assign(agent, { task: task ?? agent.task, model: agent.model ?? model ?? null, slug: agent.slug ?? slug, log });
      Object.assign(entry, { agent: agent.type, agent_id: agent.id, task: agent.task, model: agent.model, slug });
    }

    if (event === 'agent_stop' || event === 'stop') {
      const isAgent = event === 'agent_stop';
      const agent = agentOf(isAgent ? payload.agent_id : session, isAgent ? payload.agent_type : 'director');
      const details = isAgent ? agentDetails(payload) : { file: payload.transcript_path };
      const { lines, end } = readLines(details.file, isAgent ? 0 : sessions[session].offset);
      const usage = sumUsage(lines);
      // A subagent may stop more than once. Its transcript holds everything, so only the new part is added.
      const before = isAgent ? agent : { tokens: 0, cache_read: 0 };
      const added = { tokens: Math.max(0, usage.tokens - before.tokens), cache_read: Math.max(0, usage.cache_read - before.cache_read) };
      if (!isAgent) sessions[session] = { offset: end };
      const state = (isAgent && videoInTask(lines, root)) || activeVideo(root, agent.started);
      Object.assign(agent, {
        status: isAgent ? 'done' : 'idle', finished: now, task: details.task ?? agent.task, model: usage.model ?? details.model ?? agent.model,
        slug: state?.slug ?? null, tokens: agent.tokens + added.tokens, cache_read: agent.cache_read + added.cache_read,
      });
      Object.assign(entry, { agent: agent.type, agent_id: agent.id, task: agent.task, model: agent.model, slug: agent.slug, stage: state?.stage ?? null, seconds: Math.max(0, Math.round((Date.parse(now) - Date.parse(agent.started)) / 1000)), tokens: added.tokens });
      if (added.tokens) addCost({ slug: agent.slug, agent: agent.type, stage: state?.stage, model: agent.model ?? undefined, ...added }, root, now);
    }

    if (event === 'compact') {
      const info = resumeInfo(root, { now, trigger: payload.trigger });
      replaceJson(file('resume.json'), info);
      Object.assign(entry, { trigger: payload.trigger, slug: info.active?.slug ?? null, stage: info.active?.stage ?? null });
    }

    fs.appendFileSync(file('events.jsonl'), JSON.stringify(entry) + '\n');
    const recent = agents.filter((agent) => agent.type).sort((a, b) => (a.started < b.started ? 1 : -1)).slice(0, KEEP_AGENTS);
    replaceJson(file('agents.json'), { updated: now, agents: recent });
    replaceJson(file('sessions.json'), Object.fromEntries(Object.entries(sessions).slice(-KEEP_AGENTS)));
    return output;
  });
}

if (isMain(import.meta.url)) {
  try {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    const payload = JSON.parse(text);
    // The last answer may reach the transcript a moment after the hook starts.
    const now = new Date().toISOString();
    if (/Stop$/.test(payload.hook_event_name)) await sleep(400);
    // The task of a subagent is written just after it starts.
    for (let i = 0; payload.hook_event_name === 'SubagentStart' && i < 30 && !agentDetails(payload).task; i++) await sleep(100);
    const output = await record(payload, { now });
    if (output) console.log(output);
  } catch (error) {
    // Exit code 1 is shown as a hook error and does not block. Exit code 2 would.
    console.error(`event.mjs: ${error.message}`);
    process.exitCode = 1;
  }
}
