// Signs in to the two services the studio needs, from inside the project: Claude and ElevenLabs.
// Claude's own program handles its sign-in in the browser. This tool never sees a password.
import { execFile, spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { StudioError, isMain, projectRoot, readJson, runCli } from './lib/common.mjs';
import { cli, oneOf } from './lib/video.mjs';
import { main as askForKey } from './set-key.mjs';

const WEEK_MS = 7 * 24 * 3600_000;
export const INSTALL_CLAUDE = 'https://code.claude.com/docs/en/setup';

const quiet = (command, args, options = {}) => new Promise((resolve) => {
  execFile(command, args, { timeout: 60_000, windowsHide: true, encoding: 'utf8', ...options }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
});

/** "ready", "app" (Claude Code works on this project, its terminal program is not signed in), "signed_out" or "missing". */
export async function claudeStatus(root = projectRoot(), now = Date.now()) {
  const { error, stdout } = await quiet('claude', ['auth', 'status', '--json']);
  try {
    if (JSON.parse(stdout).loggedIn) return 'ready';
  } catch { /* not installed, or an old version */ }
  // The desktop app and the editors have their own sign-in. The studio's hooks only run where that works.
  const { agents = [] } = (() => { try { return readJson(path.join(root, '.studio', 'agents.json'), {}); } catch { return {}; } })();
  if (agents.some((agent) => agent.type === 'director' && now - Date.parse(agent.started) < WEEK_MS)) return 'app';
  return error?.code === 'ENOENT' ? 'missing' : 'signed_out';
}

/** Why there is no answer from ElevenLabs, or null when the key works. The audio tool loads the key itself. */
export async function elevenlabsProblem(root = projectRoot()) {
  const { error, stderr } = await quiet(process.execPath, [path.join(import.meta.dirname, 'elevenlabs.mjs'), 'check', '--json'], { env: { ...process.env, MOTION_STUDIO_ROOT: root } });
  if (!error) return null;
  if (/No ElevenLabs key|\.env\.txt/.test(stderr)) return 'missing';
  if (/401: ElevenLabs rejected|unexpected character/.test(stderr)) return 'refused';
  if (/401: the key works/.test(stderr)) return 'hidden';
  return 'offline';
}

/** Opens a terminal window with the sign-in, for the dashboard. Returns false where that is not possible. */
export function openClaudeSignIn(root = projectRoot(), platform = process.platform) {
  if (platform !== 'win32') return false;
  spawn('cmd.exe', ['/d', '/c', 'start "Claude" cmd.exe /k node tools\\connect.mjs claude'], { cwd: root, detached: true, stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true }).unref();
  return true;
}

const TEXT = {
  claude: { ready: 'signed in', app: 'works in the app or editor. Its terminal program is not signed in', signed_out: 'not signed in', missing: `Claude Code is not installed. Get it here: ${INSTALL_CLAUDE}` },
  elevenlabs: { ok: 'the key works', missing: 'no key yet', refused: 'ElevenLabs refused the key', hidden: 'the key is saved, but may not read the balance', offline: 'could not be reached' },
};

async function connectClaude(root) {
  const status = await claudeStatus(root);
  if (status === 'ready') return console.log('Claude: already signed in');
  if (status === 'missing' || spawnSync('claude', ['--version'], { windowsHide: true }).error) throw new StudioError(TEXT.claude.missing);
  console.log('Claude: your browser opens now. Sign in there, then come back here.');
  if (spawnSync('claude', ['auth', 'login'], { stdio: 'inherit' }).status !== 0) throw new StudioError('The sign-in was not finished. Run it again: npm run connect -- claude');
  console.log('Claude: signed in');
}

async function connectElevenlabs(root) {
  const problem = await elevenlabsProblem(root);
  if (!problem || problem === 'hidden') return console.log(`ElevenLabs: ${TEXT.elevenlabs[problem ?? 'ok']}`);
  if (problem === 'offline') throw new StudioError('ElevenLabs could not be reached. Check the internet connection');
  console.log(`ElevenLabs: ${TEXT.elevenlabs[problem]}. Make one at elevenlabs.io -> Developers -> API Keys`);
  await askForKey([]);
}

function connectMedia(root) {
  console.log('Pictures and video from ElevenLabs inside Claude Code: your browser opens now.');
  if (spawnSync('claude', ['mcp', 'login', 'elevenlabs'], { stdio: 'inherit', cwd: root }).status !== 0) throw new StudioError('That did not work. Inside Claude Code in the terminal, type /mcp and choose elevenlabs');
}

const HELP = `Usage: npm run connect [-- <account>]

  all           Claude, then ElevenLabs. Skips what already works (the default)
  claude        Signs in to Claude in the browser
  elevenlabs    Asks for the ElevenLabs key for voice, music and effects. Saved to .env on this PC only
  media         Signs in to ElevenLabs pictures and video inside Claude Code. Only needed when a video uses them
  status        Shows both and changes nothing. With --json for programs

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['all'], HELP);
  if (!args) return;
  const [account = 'all'] = args.positionals;
  oneOf(account, ['all', 'claude', 'elevenlabs', 'media', 'status'], 'Account');
  const root = projectRoot();
  if (account === 'status') {
    const [claude, problem] = await Promise.all([claudeStatus(root), elevenlabsProblem(root)]);
    const elevenlabs = problem ?? 'ok';
    return args.print({ claude, elevenlabs }, `Claude: ${TEXT.claude[claude]}\nElevenLabs: ${TEXT.elevenlabs[elevenlabs]}`);
  }
  if (account === 'media') return connectMedia(root);
  if (['all', 'claude'].includes(account)) await connectClaude(root);
  if (['all', 'elevenlabs'].includes(account)) await connectElevenlabs(root);
}

if (isMain(import.meta.url)) await runCli(main);
