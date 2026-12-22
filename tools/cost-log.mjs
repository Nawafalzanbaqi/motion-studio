// What a video costs: tokens per agent (written by tools/hooks/event.mjs: input, output and new cache, without cache reads), ElevenLabs credits, time per stage, fix rounds. One line per entry in .studio/cost-log.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, projectRoot, runCli } from './lib/common.mjs';
import { STAGES, allVideos, checkSlug, cli, oneOf } from './lib/video.mjs';

const logFile = (root) => path.join(root, '.studio', 'cost-log.jsonl');
const seconds = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

function amount(value, name) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new StudioError(`--${name} must be a number of 0 or more`);
  return number;
}

export function addCost(entry, root = projectRoot(), now = new Date().toISOString()) {
  const { slug, agent, stage, tokens, credits, note, model, cache_read } = entry;
  if (slug !== null) checkSlug(slug); // null: work outside any video, written by the hooks
  if (!agent) throw new StudioError('--agent is missing');
  if (tokens === undefined && credits === undefined) throw new StudioError('Give --tokens or --credits');
  const line = { at: now, slug, agent, stage, tokens: amount(tokens, 'tokens'), cache_read: amount(cache_read, 'cache_read'), credits: amount(credits, 'credits'), model, note };
  fs.mkdirSync(path.dirname(logFile(root)), { recursive: true });
  fs.appendFileSync(logFile(root), JSON.stringify(line) + '\n');
  return line;
}

/** Reads the log. A half-written last line (crash) is skipped. */
export function readCosts(root = projectRoot()) {
  if (!fs.existsSync(logFile(root))) return [];
  return fs.readFileSync(logFile(root), 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/** Working time per stage. Time spent waiting for the producer is not counted. */
export function stageSeconds(state) {
  const totals = {};
  for (const { stage, started, ready, finished } of state.history) if (started) totals[stage] = (totals[stage] ?? 0) + seconds(started, ready ?? finished);
  return totals;
}

export function summary(state, costs) {
  const own = costs.filter((entry) => entry.slug === state.slug);
  const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0);
  const agents = {};
  for (const name of new Set(own.map((entry) => entry.agent))) {
    const entries = own.filter((entry) => entry.agent === name);
    agents[name] = { tokens: sum(entries, 'tokens'), credits: sum(entries, 'credits') };
  }
  return { slug: state.slug, preset: state.preset, tokens: sum(own, 'tokens'), credits: sum(own, 'credits'), agents, stage_seconds: stageSeconds(state), fix_rounds: state.history.filter((h) => h.failed).length };
}

/** Average working time per stage over all videos, for the time estimate on the dashboard. */
export function averageStageSeconds(states) {
  const all = states.map(stageSeconds);
  return Object.fromEntries(STAGES.map((stage) => {
    const values = all.map((item) => item[stage]).filter((value) => value !== undefined);
    return [stage, values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null];
  }));
}

const HELP = `Usage: node tools/cost-log.mjs add <slug> --agent <name> [--credits <n>] [--tokens <n>] [--stage <stage>] [--note <text>] [--json]
       node tools/cost-log.mjs show [slug] [--json]

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP, { agent: 'string', credits: 'string', tokens: 'string', stage: 'string', note: 'string' });
  if (!args) return;
  const { values: { json, help, ...values }, positionals: [command, slug], print } = args;
  oneOf(command, ['add', 'show'], 'command');
  if (command === 'add') {
    const line = addCost({ slug, ...values });
    return print(line, `Logged for ${slug}: ${line.agent}${line.credits !== undefined ? `, ${line.credits} credits` : ''}${line.tokens !== undefined ? `, ${line.tokens} tokens` : ''}`);
  }
  const states = allVideos();
  const costs = readCosts();
  const wanted = slug ? states.filter((state) => state.slug === checkSlug(slug)) : states;
  if (slug && !wanted.length) throw new StudioError(`No video called "${slug}"`);
  const videos = wanted.map((state) => summary(state, costs));
  print({ videos, average_stage_seconds: averageStageSeconds(states) }, videos.map((item) => [
    `${item.slug}: ${item.tokens.toLocaleString('en')} tokens, ${item.credits} credits, ${item.fix_rounds} fix rounds`,
    ...Object.entries(item.agents).map(([name, use]) => `  ${name}: ${use.tokens.toLocaleString('en')} tokens, ${use.credits} credits`),
    `  time: ${Object.entries(item.stage_seconds).map(([stage, value]) => `${stage} ${Math.round(value / 6) / 10} min`).join(', ') || 'no finished stage yet'}`,
  ].join('\n')).join('\n\n') || 'No videos yet');
}

if (isMain(import.meta.url)) await runCli(main);
