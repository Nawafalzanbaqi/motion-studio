// Checks everything the studio needs on this PC. It changes nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeStatus, elevenlabsProblem } from './connect.mjs';
import { isMain, projectRoot, readJson, runCli } from './lib/common.mjs';
import { compareVersions, libraryVersions } from './lib/libraries.mjs';
import { cli, hyperframesJson } from './lib/video.mjs';
import { OWN_FILES } from './lib/workspace.mjs';
import { checkForUpdate } from './update.mjs';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4317;
const hasProgram = (name, ...args) => {
  const { status, stdout } = spawnSync(name, args, { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  return status === 0 ? stdout.split('\n')[0].trim() : null;
};

/** "free", "board" when our own dashboard is there, or "taken". */
function portState(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => {
      http.get({ host: '127.0.0.1', port, path: '/api/state?demo', timeout: 3000 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200 && /default-src 'none'/.test(res.headers['content-security-policy'] ?? '') ? 'board' : 'taken');
      }).on('error', () => resolve('taken')).on('timeout', function timeout() { this.destroy(); });
    });
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve('free')));
  });
}

const attempt = (work) => {
  try {
    return work();
  } catch (error) {
    return { error: error.message };
  }
};

/** Every check: { name, ok, detail, fix }. `ok` is null for something that is good to know but stops nothing. */
export async function checkup(root = projectRoot()) {
  const needed = readJson(path.join(home, 'package.json')).engines.node.replace('>=', '');
  const node = process.versions.node;
  const git = hasProgram('git', '--version');
  const ffmpeg = hasProgram('ffmpeg', '-version');
  const ffprobe = hasProgram('ffprobe', '-version');
  const engine = attempt(() => hyperframesJson(['doctor'], 90_000));
  const part = (name) => engine.checks?.find((check) => check.name === name);
  const skills = attempt(() => hyperframesJson(['skills', 'check'], 60_000));
  const [claude, elevenlabs, port, update] = await Promise.all([claudeStatus(root), elevenlabsProblem(root), portState(PORT), checkForUpdate({ root })]);
  const mcp = attempt(() => readJson(path.join(home, '.mcp.json')).mcpServers?.elevenlabs?.url);
  const credits = attempt(() => readJson(path.join(root, '.studio', 'credits.json'), {}));
  const missing = Object.keys(OWN_FILES).filter((name) => !fs.existsSync(path.join(root, name)));
  const memory = part('Memory');
  const chrome = part('Chrome');

  return [
    { name: 'Node.js', ok: compareVersions(node, needed) >= 0, detail: node, fix: `Install version ${needed} or newer from https://nodejs.org` },
    { name: 'Git', ok: Boolean(git), detail: git ?? 'not found', fix: 'Install it from https://git-scm.com' },
    { name: 'FFmpeg', ok: Boolean(ffmpeg && ffprobe), detail: ffmpeg?.replace(/ Copyright.*/, '') ?? 'not found', fix: process.platform === 'win32' ? 'winget install Gyan.FFmpeg, then open a new terminal' : 'Install ffmpeg with your package manager' },
    { name: 'HyperFrames', ok: !engine.error, detail: engine.error ?? libraryVersions(root).hyperframes.version, fix: 'npm run setup' },
    { name: 'Browser for rendering', ok: Boolean(chrome?.ok), detail: chrome?.ok ? 'ready' : chrome?.detail ?? 'unknown', fix: 'node tools/hf.mjs browser ensure' },
    { name: 'Memory', ok: memory?.ok ?? false, detail: memory?.detail ?? 'unknown', fix: 'Close other programs before a render. HyperFrames wants 2 GB free' },
    { name: 'HyperFrames skills', ok: skills.summary?.coreMissing === 0, detail: skills.error ?? (skills.summary.outdated ? `${skills.summary.outdated} can be updated: npm run libs -- update skills` : 'installed'), fix: 'npm run setup' },
    { name: 'Own files', ok: missing.length === 0, detail: missing.length ? `missing: ${missing.join(', ')}` : 'brand, lessons and lists are there', fix: 'npm run setup' },
    { name: 'Claude', ok: ['ready', 'app'].includes(claude), detail: { ready: 'signed in', app: 'works in the app or editor', signed_out: 'not signed in', missing: 'Claude Code is not installed' }[claude], fix: 'npm run connect -- claude' },
    { name: 'ElevenLabs key', ok: !['missing', 'refused'].includes(elevenlabs), detail: { missing: 'no key in .env', refused: 'refused by ElevenLabs' }[elevenlabs] ?? 'saved in .env', fix: 'npm run connect -- elevenlabs' },
    { name: 'ElevenLabs credits', ok: elevenlabs === null, detail: elevenlabs === null ? `${credits.remaining?.toLocaleString('en-US')} left of ${credits.limit?.toLocaleString('en-US')}` : { hidden: 'the key may not read the balance', offline: 'could not be reached' }[elevenlabs] ?? 'needs a working key', fix: elevenlabs === 'hidden' ? 'Give the key the right "User: read" in ElevenLabs' : 'npm run connect -- elevenlabs' },
    { name: 'ElevenLabs pictures and video', ok: /^https:\/\/api\.elevenlabs\.io\//.test(mcp), detail: typeof mcp === 'string' ? 'set up in .mcp.json' : 'missing in .mcp.json', fix: 'npm run connect -- media' },
    { name: 'Dashboard port', ok: port !== 'taken', detail: { free: `${PORT} is free`, board: 'the dashboard is open', taken: `${PORT} is used by another program` }[port], fix: 'npm run dashboard -- --port 4400' },
    { name: 'Studio version', ok: update ? null : true, detail: update ? `${update.latest} is out, you have ${update.current}` : readJson(path.join(home, 'package.json')).version, fix: 'npm run update' },
  ];
}

export const report = (checks) => checks.map(({ name, ok, detail, fix }) => `${ok ? '✅' : ok === null ? '🔔' : '❌'} ${name}: ${detail}${ok ? '' : `\n     ${fix}`}`).join('\n');

const HELP = `Usage: npm run doctor [-- --json]

Checks Node.js, FFmpeg, HyperFrames, memory, skills, accounts, credits and the dashboard port. It changes nothing and never shows the key.

Exit code: 0 all good, 1 something is missing.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['check'], HELP);
  if (!args) return;
  const checks = await checkup();
  args.print(checks, report(checks));
  if (checks.some(({ ok }) => ok === false)) process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
