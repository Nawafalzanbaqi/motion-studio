// Everything the dashboard shows, read from the files of the studio. It only reads, and it never opens .env.
import fs from 'node:fs';
import path from 'node:path';
import { averageStageSeconds, summary } from '../tools/cost-log.mjs';
import { STAGES } from '../tools/lib/video.mjs';
import { MAX_ROUNDS, approvalStages } from '../tools/state.mjs';

export const ROLES = ['director', 'scriptwriter', 'storyboarder', 'scene-builder', 'audio', 'assets', 'qa-reviewer', 'adapter', 'renderer'];
const LOG_LINES = 12;
const MAX_FRAMES = 12;
const MINUTE = 60_000;

const cache = new Map();
/** Reads a file only when it changed. While it is being written, the last good content stays. */
function read(file, parse, fallback = null) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) {
    cache.delete(file);
    return fallback;
  }
  const stamp = `${stat.mtimeMs} ${stat.size}`;
  const old = cache.get(file);
  if (old?.stamp === stamp) return old.value;
  try {
    const value = parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    cache.set(file, { stamp, value });
    return value;
  } catch {
    return old?.value ?? fallback;
  }
}

const json = (file, fallback) => read(file, JSON.parse, fallback);
const lines = (file) => read(file, (text) => text.split('\n').filter(Boolean).flatMap((line) => {
  try {
    return [JSON.parse(line)];
  } catch {
    return []; // a half-written line
  }
}), []);

const folder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []);
const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0);
const secondsBetween = (from, to) => Math.max(0, Math.round((to - Date.parse(from)) / 1000));
const byTime = (key) => (a, b) => (a[key] < b[key] ? 1 : -1);

function readVideos(root) {
  return folder(path.join(root, 'videos'))
    .filter((entry) => entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name))
    .map((entry) => [entry.name, json(path.join(root, 'videos', entry.name, 'state.json'))])
    .filter(([, state]) => STAGES.includes(state?.stage) && Array.isArray(state.history))
    .map(([slug, state]) => ({ ...state, slug }))
    .sort(byTime('updated'));
}

// ---------- Time ----------

/** Seconds a stage usually takes: this kind of video, then any video, then the first guess in the preset. */
function usualSeconds(state, states, preset) {
  const same = averageStageSeconds(states.filter((item) => item.preset === state.preset));
  const any = averageStageSeconds(states);
  const measured = (stage) => same[stage] ?? any[stage];
  return { measured, usual: (stage) => measured(stage) ?? preset?.stage_seconds?.[stage] ?? 0 };
}

function timing(state, states, preset, now) {
  if (state.status === 'done') return { progress: 100, eta_seconds: null, eta_from: null };
  const { measured, usual } = usualSeconds(state, states, preset);
  const at = STAGES.indexOf(state.stage);
  const rest = STAGES.slice(at);
  // Waiting for the producer: the work of this stage is done, and the wait itself cannot be estimated.
  const working = state.status === 'running';
  const elapsed = secondsBetween(state.stages[state.stage]?.started ?? state.updated, now);
  const left = working ? Math.max(0, usual(state.stage) - elapsed) : 0;
  const share = working && usual(state.stage) ? Math.min(0.9, elapsed / usual(state.stage)) : working ? 0 : 0.9;
  const eta = left + rest.slice(1).reduce((total, stage) => total + usual(stage), 0);
  return {
    progress: Math.round(((at + share) / STAGES.length) * 100),
    eta_seconds: eta ? Math.ceil(eta / 10) * 10 : null,
    eta_from: rest.every((stage) => measured(stage) !== null) ? 'history' : 'preset',
  };
}

// ---------- The video in work ----------

const fileUrl = (slug, name, stat) => `/files/${slug}/${name.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(stat.mtimeMs)}`;

function outputs(state, dir, now) {
  return state.languages.flatMap((lang) => state.aspects.map((aspect) => {
    const name = `out/${state.slug}_${lang}_${aspect}.mp4`;
    const stat = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
    const isReady = stat?.size > 0 && now - stat.mtimeMs > 5000; // not while ffmpeg still writes it
    return { lang, aspect, url: isReady ? fileUrl(state.slug, name, stat) : null, bytes: isReady ? stat.size : null };
  }));
}

function review(state, dir) {
  const report = json(path.join(dir, 'review', 'report.json'));
  const judged = fs.statSync(path.join(dir, 'review', 'report.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const [variant] = folder(path.join(dir, 'review', 'frames')).filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, at: fs.statSync(path.join(dir, 'review', 'frames', entry.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  const serious = (report?.issues ?? []).filter((issue) => issue.severity !== 'minor');
  const scenes = Object.entries(json(path.join(dir, 'storyboard.json'))?.timing?.[variant?.name.split('_')[0]]?.scenes ?? {}).sort(([, a], [, b]) => a.start - b.start);

  let frames = !variant ? [] : folder(path.join(dir, 'review', 'frames', variant.name)).flatMap((entry) => {
    const [, number, time] = /^beat-(\d+)-at-([\d.]+)s\.png$/.exec(entry.name) ?? [];
    const name = `review/frames/${variant.name}/${entry.name}`;
    const stat = number && fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
    if (!stat) return [];
    const scene = scenes.findLast(([, item]) => item.start <= Number(time) + 0.01)?.[0] ?? null;
    const isJudged = report?.variant === variant.name && stat.mtimeMs <= judged;
    const verdict = !isJudged ? 'checking' : serious.some((issue) => issue.scene === scene) ? 'issue' : 'pass';
    return [{ number: Number(number), time: Number(time), scene, verdict, url: stat.size ? fileUrl(state.slug, name, stat) : null }];
  }).sort((a, b) => a.number - b.number);
  // Two frames a scene come from the review. A long video shows the middle one only.
  if (frames.length > 8) frames = frames.filter((frame, i) => (frame.scene ? frame.scene !== frames[i + 1]?.scene : i % 2));

  return {
    variant: variant?.name ?? report?.variant ?? null, frames: frames.slice(0, MAX_FRAMES),
    verdict: report?.verdict ?? null, round: report?.round ?? null, note: report?.note ?? null,
    issues: serious.slice(0, 4).map(({ scene, severity, issue }) => ({ scene, severity, issue })),
  };
}

function stageList(state) {
  const at = state.status === 'done' ? STAGES.length : STAGES.indexOf(state.stage);
  const current = { running: 'running', needs_producer: 'issue' }[state.status] ?? 'approval';
  return STAGES.map((id, i) => ({ id, status: i < at ? 'done' : i === at ? current : 'waiting' }));
}

// ---------- The team ----------

const family = (model) => /fable|opus|sonnet|haiku/i.exec(model ?? '')?.[0].toLowerCase() ?? null;

/** An interrupted agent never says that it stopped. Its own log going quiet shows it. */
function isRunning(agent, now) {
  if (agent.status !== 'running') return false;
  const written = agent.log && fs.statSync(agent.log, { throwIfNoEntry: false })?.mtimeMs;
  return written ? now - Math.max(written, Date.parse(agent.started)) < 15 * MINUTE : now - Date.parse(agent.started) < 120 * MINUTE;
}

function roleModel(type, home) {
  if (type === 'director') return family(json(path.join(home, '.claude', 'settings.json'))?.model);
  return family(read(path.join(home, '.claude', 'agents', `${type}.md`), (text) => /^model:\s*(\S+)/m.exec(text)?.[1] ?? null));
}

function team(agents, current, usage, home, now) {
  const live = agents.filter((agent) => isRunning(agent, now));
  const guests = new Set(live.map((agent) => agent.type).filter((type) => !ROLES.includes(type)));
  return [...ROLES, ...guests].map((type) => {
    const running = live.filter((agent) => agent.type === type);
    const last = running[0] ?? agents.find((agent) => agent.type === type && (type === 'director' || (current && agent.slug === current.slug)));
    const finished = last?.finished && Date.parse(last.finished);
    return {
      type, model: family(last?.model) ?? roleModel(type, home), running: running.length, task: last?.task ?? null,
      status: running.length ? 'running' : type === 'director' ? 'idle' : !last ? 'waiting' : last.status === 'done' ? 'done' : 'stopped',
      since: running.map((agent) => agent.started).sort()[0] ?? null,
      seconds: finished ? secondsBetween(last.started, finished) : null,
      tokens: usage[type]?.tokens ?? 0,
    };
  });
}

// ---------- Activity ----------

function activity(events, states, costs) {
  const stopped = new Set(events.filter((event) => event.event === 'agent_stop').map((event) => event.agent_id));
  const items = events.flatMap(({ at, event, agent, agent_id, task, slug, seconds, source, trigger }) => {
    if (event === 'agent_start' && agent && !stopped.has(agent_id)) return [{ at, code: 'agent_start', kind: 'running', agent, task, slug }];
    if (event === 'agent_stop' && agent) return [{ at, code: 'agent_stop', kind: 'done', agent, task, slug, seconds }];
    if (event === 'compact') return [{ at, code: 'compact', kind: 'info', slug, trigger }];
    if (event === 'session_start' && source !== 'compact') return [{ at, code: 'session', kind: 'info' }];
    return [];
  });
  for (const state of states) {
    const { slug } = state;
    const asked = approvalStages(state);
    items.push({ at: state.created, code: 'created', kind: 'info', slug });
    for (const [stage, { at, pick }] of Object.entries(state.approvals)) {
      if (stage === 'hook' || asked.includes(stage)) items.push({ at, code: stage === 'hook' ? 'hook_picked' : 'approved', kind: 'approval', slug, stage, pick });
    }
    for (const { stage, finished, failed, rejected } of state.history) {
      if (failed) items.push({ at: finished, code: 'review_failed', kind: 'issue', slug, stage });
      else if (!rejected && !asked.includes(stage)) items.push({ at: finished, code: stage === 'deliver' ? 'finished' : 'stage_done', kind: 'done', slug, stage });
    }
    for (const { at, stage, note } of state.fixes ?? []) items.push({ at, code: 'sent_back', kind: 'issue', slug, stage, note });
  }
  for (const { at, slug, agent, credits } of costs) if (credits) items.push({ at, code: 'credits', kind: 'info', slug, agent, credits });
  return items.filter((item) => item.at).sort(byTime('at')).slice(0, LOG_LINES);
}

// ---------- All of it ----------

function firstPassRate(states) {
  const reviewed = states.filter((state) => state.history.some((entry) => entry.stage === 'qa' && !entry.rejected)).slice(0, 10);
  const first = reviewed.filter((state) => !state.history.some((entry) => entry.failed));
  return { videos: reviewed.length, percent: reviewed.length ? Math.round((first.length / reviewed.length) * 100) : null };
}

/**
 * @param root the studio to show: the project, or the demo folder
 * @param home the project, for the presets and the models of the agents
 */
export function buildState(root, { now = Date.now(), home = root, credits = { status: 'unknown' }, claude = 'unknown', update = null } = {}) {
  const states = readVideos(root);
  const agents = json(path.join(root, '.studio', 'agents.json'), { agents: [] }).agents.filter((agent) => agent.type).sort(byTime('started'));
  const events = lines(path.join(root, '.studio', 'events.jsonl'));
  const costs = lines(path.join(root, '.studio', 'cost-log.jsonl'));
  const day = new Date(now).toDateString();
  const today = costs.filter((entry) => new Date(entry.at).toDateString() === day);

  const open = states.filter((state) => state.status !== 'done');
  const current = open[0] ?? states[0] ?? null;
  // A video that has not left the brief waits in the queue, unless it is the one in work.
  const place = (state) => (state.status === 'done' ? 'done' : state.status !== 'running' ? 'approval' : state === current ? 'running' : 'waiting');

  const usage = {};
  for (const type of new Set((current ? costs : today).map((entry) => entry.agent))) {
    const own = (current ? costs : today).filter((entry) => entry.agent === type && (!current || entry.slug === current.slug));
    usage[type] = { tokens: sum(own, 'tokens'), credits: sum(own, 'credits') };
  }
  const total = sum(Object.values(usage), 'tokens');
  const crew = team(agents, current, usage, home, now);
  const finishedAlike = current ? states.filter((state) => state.status === 'done' && state.preset === current.preset && state !== current).map((state) => summary(state, costs).tokens).filter(Boolean) : [];

  let video = null;
  if (current) {
    const dir = path.join(root, 'videos', current.slug);
    const preset = json(path.join(home, 'presets', `${current.preset}.json`));
    const { slug, title, lane, languages, aspects, duration_seconds, stage, status, rounds } = current;
    video = {
      slug, title, preset: current.preset, lane, languages, aspects, duration_seconds, stage, status,
      stage_number: STAGES.indexOf(stage) + 1, stage_count: STAGES.length, fix_round: rounds?.qa ?? 0, max_fix_rounds: MAX_ROUNDS,
      ...timing(current, states, preset, now), stages: stageList(current), outputs: outputs(current, dir, now), review: review(current, dir),
    };
  }

  return {
    now: new Date(now).toISOString(),
    kpis: {
      active: open.filter((state) => place(state) !== 'waiting').length, open: open.length,
      eta_seconds: video?.eta_seconds ?? null, eta_from: video?.eta_from ?? null,
      tokens_today: sum(today, 'tokens'), tokens_video: current ? total : null, first_pass: firstPassRate(states),
    },
    credits, claude, update, video, agents: crew,
    tokens: {
      scope: current ? 'video' : 'today', total,
      rows: [...crew.map(({ type, model }) => ({ type, model })), ...Object.keys(usage).filter((type) => !crew.some((agent) => agent.type === type)).map((type) => ({ type, model: null }))]
        .map((row) => ({ ...row, tokens: usage[row.type]?.tokens ?? 0, percent: total ? Math.round(((usage[row.type]?.tokens ?? 0) / total) * 100) : 0 })),
      usual_total: finishedAlike.length ? Math.round(sum(finishedAlike.map((tokens) => ({ tokens })), 'tokens') / finishedAlike.length) : null,
    },
    log: activity(events, states, costs),
    queue: [...open.slice(0, 10), ...states.filter((state) => state.status === 'done').slice(0, 3)].map((state) => ({
      slug: state.slug, title: state.title, preset: state.preset, lane: state.lane, stage: state.stage, stage_number: STAGES.indexOf(state.stage) + 1, status: place(state),
    })),
  };
}
