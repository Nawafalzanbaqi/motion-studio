// For whoever maintains the project: uploads it to GitHub, after a look at everything that is about to become public.
// People who only use the studio never need this.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioError, isMain, runCli } from './lib/common.mjs';
import { cli, oneOf } from './lib/video.mjs';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NONE = /^0+$/;
const MARK = '# Made by tools/publish.mjs';

const SECRETS = [
  ['an ElevenLabs key', /\bsk_[0-9a-f]{40,}\b/],
  ['a Claude key', /\bsk-ant-[\w-]{20,}/],
  ['a GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/],
  ['a cloud key', /\bAKIA[0-9A-Z]{16}\b/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
// Own work of the producer, and local files. See tools/lib/workspace.mjs.
const OWN = /^(videos\/(?!\.gitkeep$)|references\/(?!\.gitkeep$)|brand\/|\.studio\/|\.private\.git\/|docs\/(lessons|open-items)\.md$|libraries\.local\.json$|\.claude\/settings\.local\.json$|(.*\/)?\.env(?!\.example$))/;

function git(project, args, options = {}) {
  const result = spawnSync('git', ['-C', project, ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024, ...options });
  if (result.error) throw new StudioError(`git: ${result.error.message}`);
  return result;
}

/** The secret values in .env, to look for exactly those. They never leave this function's caller, and no message contains them. */
function ownSecrets(project) {
  const file = path.join(project, '.env');
  if (!fs.existsSync(file)) return [];
  return [...fs.readFileSync(file, 'utf8').matchAll(/^[ \t]*\w*(?:KEY|TOKEN|SECRET|PASSWORD)\w*[ \t]*=[ \t]*["']?([^\s"']{12,})/gim)].map(([, value]) => value);
}

/** What must not become public in these commits, as plain sentences. Empty means: go ahead. */
export function outgoingProblems(project, tip, known = []) {
  const problems = new Set();
  for (const name of git(project, ['-c', 'core.quotepath=off', 'ls-tree', '-r', '--name-only', tip]).stdout.split('\n')) if (OWN.test(name)) problems.add(`${name} is your own work or a local file`);
  const { status, stdout, stderr } = git(project, ['log', '-p', '--no-color', '--no-ext-diff', '--format=commit %h', tip, '--not', ...known]);
  if (status !== 0) throw new StudioError(`Could not read the commits: ${stderr.trim()}`);
  const secrets = ownSecrets(project);
  const { username } = os.userInfo();
  const folder = new RegExp(`(Users|home)[\\\\/]+${username.replace(/[^\w ]/g, '\\$&')}[\\\\/]`, 'i');
  let commit = '';
  let file = '';
  for (const line of stdout.split('\n')) {
    if (line.startsWith('commit ')) commit = line.slice(7);
    else if (line.startsWith('+++ ')) file = line.slice(6);
    else if (line.startsWith('+')) {
      const where = `${file} (commit ${commit})`;
      if (secrets.some((secret) => line.includes(secret))) problems.add(`${where} contains a key from .env`);
      for (const [what, pattern] of SECRETS) if (pattern.test(line)) problems.add(`${where} contains ${what}`);
      if (folder.test(line)) problems.add(`${where} contains a folder path of this PC`);
    }
  }
  return [...problems];
}

const stop = (problems) => new StudioError(`Nothing was uploaded. This must not become public:\n${problems.map((problem) => `  ${problem}`).join('\n')}\nTake it out of the commit first. A key that was committed should also be replaced with a new one`);

/** git calls this before every upload, with one line for each branch. */
export function beforePush(project, input) {
  for (const line of input.split('\n').filter(Boolean)) {
    const [, tip, , remote] = line.split(' ');
    if (NONE.test(tip)) continue; // a branch is being deleted
    const known = NONE.test(remote) || git(project, ['cat-file', '-e', remote]).status !== 0 ? ['--remotes'] : [remote];
    const problems = outgoingProblems(project, tip, known);
    if (problems.length) throw stop(problems);
  }
}

/** git calls this after every commit. A commit always counts, even when the upload fails. */
export function afterCommit(project) {
  const branch = git(project, ['symbolic-ref', '--short', '-q', 'HEAD']).stdout.trim();
  if (branch !== 'main' || git(project, ['remote', 'get-url', 'origin']).status !== 0) return 'skipped';
  const { status, stderr } = git(project, ['push', '-q', 'origin', 'main'], { timeout: 90_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (status === 0) return 'uploaded';
  return `NOT uploaded, the commit is safe on this PC. ${stderr.trim().split('\n').slice(0, 6).join('\n')}\nTry again: npm run publish`;
}

/** Uploads by itself after every commit, on this PC only. The hooks are not part of the project, so nobody else gets them. */
export function setAutomatic(project, on, tool = 'tools/publish.mjs') {
  const dir = path.resolve(project, git(project, ['rev-parse', '--git-path', 'hooks']).stdout.trim());
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, command] of [['pre-push', 'before-push'], ['post-commit', 'after-commit']]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(MARK)) throw new StudioError(`There is already a "${name}" hook that is not from this studio. It was left alone`);
    if (on || name === 'pre-push') fs.writeFileSync(file, `#!/bin/sh\n${MARK}\nexec node "${tool}" ${command}\n`, { mode: 0o755 }); // the safety look stays
    else fs.rmSync(file, { force: true });
  }
}

const HELP = `Usage: npm run publish [-- auto on|off | check]

  (nothing)     Uploads the commits of "main" to GitHub, after the safety look
  auto on|off   Uploads by itself after every commit, on this PC only
  check         Only the safety look: keys, own work, folder paths of this PC

A new version for everyone: see docs/publishing.md. Exit code: 0 ok, 1 stopped.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['push'], HELP);
  if (!args) return;
  const [command = 'push', value] = args.positionals;
  oneOf(command, ['push', 'auto', 'check', 'before-push', 'after-commit'], 'command');
  if (command === 'before-push') {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    return beforePush(process.cwd(), input);
  }
  if (command === 'after-commit') {
    const result = afterCommit(process.cwd());
    return result === 'skipped' ? undefined : console.log(`GitHub: ${result}`);
  }
  if (command === 'auto') {
    setAutomatic(home, oneOf(value, ['on', 'off'], 'auto') === 'on');
    return console.log(value === 'on' ? 'Every commit on "main" is uploaded from now on. Stop: npm run publish -- auto off' : 'Nothing is uploaded by itself any more');
  }
  const problems = outgoingProblems(home, 'HEAD', ['--remotes']);
  if (problems.length) throw stop(problems);
  if (command === 'check') return console.log('Safe to upload');
  const { status, stderr } = git(home, ['push', 'origin', 'main']);
  if (status !== 0) throw new StudioError(stderr.trim());
  console.log('Uploaded');
}

if (isMain(import.meta.url)) await runCli(main);
