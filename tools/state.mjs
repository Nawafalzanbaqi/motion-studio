// Where a video stands: stage, approvals, fix rounds, times. Saved after every step, so work survives a crash or /clear.
import fs from 'node:fs';
import path from 'node:path';
import { BRIEF_SECTIONS, failures, runGate } from './gate.mjs';
import { StudioError, isMain, projectRoot, readJson, runCli, writeFile, writeJson } from './lib/common.mjs';
import { HOOKS, LANGUAGES, SIZES, STAGES, allVideos, cli, listOf, oneOf, video } from './lib/video.mjs';
import { savePrivate } from './lib/workspace.mjs';
import { addLesson } from './lessons.mjs';

export const MAX_ROUNDS = 2;
const index = (stage) => STAGES.indexOf(stage);
/** Fast lane: one approval, given on the storyboard, covers the script too. */
export const approvalStages = (state) => (state.lane === 'fast' ? ['storyboard'] : ['script', 'storyboard']);

const NEXT = {
  brief: 'Fill in brief.md with the producer, then advance.',
  script: 'Run the scriptwriter, then advance.',
  storyboard: 'Run the storyboarder, then advance.',
  audio: 'Run the audio and assets agents at the same time, then advance.',
  scenes: 'Write index.html with assemble.mjs root (master version) first. Then run one scene-builder per scene and advance.',
  check: 'Run check.mjs, fix what it finds, then advance.',
  qa: 'Run the qa-reviewer. Pass: advance. Fail: state.mjs fix-round, then fix the named scenes.',
  render: 'Run the renderer for the master version, then advance.',
  adapt: 'Run the adapter and the renderer for every other version, then advance.',
  deliver: 'Run the renderer for covers and SRT files, then advance.',
};

export function nextStep(state) {
  if (state.status === 'done') return 'Finished. The files are in out/.';
  if (state.status === 'waiting_approval') return `Waiting for the producer: /approve ${state.stage} or /reject ${state.stage} <note>`;
  if (state.status === 'waiting_hook') return `Waiting for the producer to pick a hook: /approve hook ${HOOKS.join(' | ')}`;
  if (state.status === 'needs_producer') return `Two fix rounds are used up. Show the producer the open issues in review/report.json and ask.`;
  return NEXT[state.stage];
}

export function createState({ slug, preset, lane, languages, aspects, duration, title }, presetData, now = new Date().toISOString()) {
  const seconds = Number(duration ?? presetData.duration_seconds.default);
  if (!(seconds > 0)) throw new StudioError('--duration must be a number of seconds');
  if (presetData.lane === 'fast' && !lane) lane = seconds <= (presetData.fast_lane_max_seconds ?? 30) ? 'fast' : 'full';
  return {
    version: 1, slug, title: title ?? slug, preset, lane: oneOf(lane ?? presetData.lane, ['full', 'fast'], '--lane'),
    languages, aspects, duration_seconds: seconds, hook_test: Boolean(presetData.hook_test?.enabled), hook: null,
    stage: 'brief', status: 'running', approvals: {}, rounds: { qa: 0 }, fixes: [], outputs: [],
    stages: { brief: { started: now } }, history: [], created: now, updated: now,
  };
}

function enter(state, stage, now) {
  state.stage = stage;
  state.status = 'running';
  state.stages[stage] = { started: now };
}

function leave(state, now) {
  const entry = { ...state.stages[state.stage], finished: now };
  state.stages[state.stage] = entry;
  state.history.push({ stage: state.stage, ...entry });
  for (const fix of state.fixes) if (fix.stage === state.stage) fix.open = false;
}

/** Moves on after a passed gate, or stops at the producer's approval. */
export function advance(state, gate, now = new Date().toISOString()) {
  if (state.status === 'done') throw new StudioError('This video is already finished');
  if (!gate.ok) throw new StudioError(`The ${gate.stage} stage is not finished: ${failures(gate).join('; ')}`);
  const { stage } = state;
  const wait = (status) => {
    state.status = status;
    state.stages[stage].ready ??= now;
  };
  if (approvalStages(state).includes(stage) && !state.approvals[stage]) wait('waiting_approval');
  else if (stage === 'storyboard' && state.hook_test && !state.hook) wait('waiting_hook');
  else {
    leave(state, now);
    const next = STAGES[index(stage) + 1];
    if (next) enter(state, next, now);
    else state.status = 'done';
  }
  state.updated = now;
  return state;
}

/** Puts the chosen hook in the place of the first scene. The three hooks stay in the file. */
export function useHook(sb, pick) {
  const hook = sb.hooks?.find((item) => item.id === pick);
  if (!hook) throw new StudioError(`There is no ${pick} in the storyboard`);
  sb.scenes[0] = { ...hook, id: sb.scenes[0].id };
  return sb;
}

export function approve(state, stage, gate, { note = '', pick, now = new Date().toISOString() } = {}) {
  if (stage === 'hook') {
    if (state.status !== 'waiting_hook') throw new StudioError('No hook test is waiting for a choice');
    state.hook = oneOf(pick, HOOKS, 'The hook');
    state.approvals.hook = { at: now, note, pick };
    return advance(state, gate, now);
  }
  const allowed = approvalStages(state);
  if (state.lane === 'fast' && stage === 'script') throw new StudioError('In the fast lane, script and storyboard are approved together: /approve storyboard');
  if (!allowed.includes(stage)) throw new StudioError(`Only these stages need approval: ${allowed.join(', ')}`);
  if (state.stage !== stage) throw new StudioError(`The video is at "${state.stage}", not at "${stage}"`);
  if (state.approvals[stage]) throw new StudioError(`"${stage}" is already approved`);
  if (!gate.ok) throw new StudioError(`The ${stage} is not ready for approval: ${failures(gate).join('; ')}`);
  for (const name of state.lane === 'fast' ? ['script', 'storyboard'] : [stage]) state.approvals[name] = { at: now, note };
  return advance(state, gate, now);
}

/** Sends the video back to a stage. Approvals from there on are void. */
export function reject(state, stage, note, now = new Date().toISOString()) {
  oneOf(stage, STAGES, 'stage');
  if (!note?.trim()) throw new StudioError('Say what should change: /reject <stage> <note>');
  if (index(stage) > index(state.stage)) throw new StudioError(`The video is at "${state.stage}" and has not reached "${stage}" yet`);
  for (const later of STAGES.slice(index(stage))) {
    delete state.approvals[later];
    if (later !== state.stage) delete state.stages[later];
  }
  if (index(stage) <= index('storyboard')) {
    state.hook = null;
    delete state.approvals.hook;
  }
  state.history.push({ stage: state.stage, ...state.stages[state.stage], finished: now, rejected: true });
  if (state.stage !== stage) delete state.stages[state.stage];
  state.rounds.qa = 0;
  state.fixes.push({ at: now, stage, note: note.trim(), open: true });
  enter(state, stage, now);
  state.updated = now;
  return state;
}

/** After a failed visual review: back to the scenes, at most twice. */
export function fixRound(state, now = new Date().toISOString()) {
  if (state.stage !== 'qa') throw new StudioError(`Fix rounds start from the qa stage. The video is at "${state.stage}"`);
  state.updated = now;
  if (state.rounds.qa >= MAX_ROUNDS) {
    state.status = 'needs_producer';
    return state;
  }
  state.rounds.qa += 1;
  state.history.push({ stage: 'qa', ...state.stages.qa, finished: now, failed: true });
  for (const stage of ['scenes', 'check', 'qa']) delete state.stages[stage];
  enter(state, 'scenes', now);
  return state;
}

const briefTemplate = (state) => {
  const known = { Duration: `${state.duration_seconds} s`, Languages: state.languages.join(', '), Aspects: state.aspects.join(', ') };
  return `# ${state.title}\n\nType: ${state.preset}\n\n${BRIEF_SECTIONS.map((name) => `## ${name}\n${known[name] ?? 'TODO'}\n`).join('\n')}\n## Notes\n`;
};

/** Creates the folders, state.json and an empty brief. */
export function createVideo(options, root = projectRoot()) {
  const v = video(options.slug, root);
  if (fs.existsSync(v.dir)) throw new StudioError(`A video called "${options.slug}" already exists`);
  const presets = fs.readdirSync(path.join(root, 'presets')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  oneOf(options.preset, presets, '--preset');
  const preset = readJson(path.join(root, 'presets', `${options.preset}.json`));
  const state = createState({
    ...options,
    languages: listOf(options.languages ?? preset.outputs.languages.join(), LANGUAGES, '--languages'),
    aspects: listOf(options.aspects ?? preset.outputs.aspects.join(), Object.keys(SIZES), '--aspects'),
  }, preset);
  for (const folder of ['audio', 'assets', 'hf/compositions', 'review', 'out']) fs.mkdirSync(v.at(folder), { recursive: true });
  writeFile(v.at('brief.md'), briefTemplate(state));
  writeJson(v.at('state.json'), state);
  return state;
}

export function describe(state) {
  const done = state.status === 'done' ? STAGES.length : index(state.stage);
  const bar = STAGES.map((stage, i) => (i < done ? '■' : i === done ? '▶' : '·')).join('');
  const open = state.fixes.filter((fix) => fix.open).map((fix) => `  to change (${fix.stage}): ${fix.note}`);
  return [
    `${state.slug}  ${bar}  ${state.status === 'done' ? 'done' : `stage ${done + 1}/10: ${state.stage}`} (${state.status})`,
    `  ${state.preset}, ${state.lane} lane, ${state.duration_seconds} s, ${state.languages.join('+')}, ${state.aspects.join('+')}`,
    `  approved: ${Object.keys(state.approvals).join(', ') || 'nothing yet'}. Fix rounds: ${state.rounds.qa}/${MAX_ROUNDS}`,
    ...open, `  next: ${nextStep(state)}`,
  ].join('\n');
}

const HELP = `Usage: node tools/state.mjs <command> [--json]

  init <slug> --preset <type> [--title] [--duration <s>] [--languages ar,en] [--aspects 9x16,16x9] [--lane full|fast]
  status [slug]                       All videos, newest first
  advance <slug>                      Runs the gate of the current stage and moves on
  approve <slug> <stage> [--note]     The producer said yes: script or storyboard. Also saves the video in your private history
  approve <slug> hook --pick hook-a   The producer picked a hook (ads)
  reject <slug> <stage> --note <text> Back to that stage. The note also goes to docs/lessons.md
  fix-round <slug>                    The visual review failed: back to the scenes, at most ${MAX_ROUNDS} times

Exit code: 0 ok, 1 failed or not ready.`;

export async function main(argv) {
  const args = cli(argv, HELP, { preset: 'string', title: 'string', duration: 'string', languages: 'string', aspects: 'string', lane: 'string', note: 'string', pick: 'string' });
  if (!args) return;
  const { values, positionals: [command, slug, stage], print } = args;
  oneOf(command, ['init', 'status', 'advance', 'approve', 'reject', 'fix-round'], 'command');
  const show = (state, saved) => print({ ...state, next: nextStep(state), ...(saved && { saved }) },
    describe(state) + (saved ? `\n  private history: ${saved.ok ? `saved as "${saved.message}" (${saved.commit})` : `NOT saved: ${saved.message}`}` : ''));

  if (command === 'init') return show(createVideo({ ...values, slug }));
  if (command === 'status' && !slug) {
    const states = allVideos();
    return print(states.map((state) => ({ ...state, next: nextStep(state) })), states.map(describe).join('\n\n') || 'No videos yet. Start one with /new-video');
  }
  const v = video(slug);
  const state = v.state();
  if (command === 'status') return show(state);

  if (command === 'advance') advance(state, runGate(slug, state.stage));
  if (command === 'approve') {
    approve(state, stage, runGate(slug, state.stage), { note: values.note, pick: values.pick });
    if (stage === 'hook') writeJson(v.at('storyboard.json'), useHook(v.storyboard(), values.pick));
  }
  if (command === 'reject') {
    reject(state, stage, values.note);
    addLesson({ slug, stage, verdict: 'rejected', note: values.note });
  }
  if (command === 'fix-round') fixRound(state);
  state.outputs = fs.existsSync(v.at('out')) ? fs.readdirSync(v.at('out')).filter((name) => !name.startsWith('raw_') && !name.startsWith('.')).sort() : [];
  writeJson(v.at('state.json'), state);
  show(state, command === 'approve' ? savePrivate(slug, `video(${slug}): ${stage} approved`) : undefined);
  if (state.status === 'needs_producer') process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
