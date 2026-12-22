// Tells the producer when a newer version of the studio is on GitHub, and installs it.
// "Newer" means a higher version in package.json, so small uploads between two versions do not disturb anyone.
// The question to GitHub is a plain download of two public files. Nothing about this PC or its videos is sent.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioError, isMain, projectRoot, readJson, readText, runCli, writeJson } from './lib/common.mjs';
import { compareVersions, isVersion } from './lib/libraries.mjs';
import { cli } from './lib/video.mjs';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHECK_EVERY_MS = 12 * 3600_000;
const BRANCH = 'main';

/** "owner/name" from package.json, or null while the project has no address yet. */
export function repository(project = home) {
  const { repository: entry } = readJson(path.join(project, 'package.json'));
  return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(entry?.url ?? '')?.[1] ?? null;
}

/** What is new after `since`, by language. A line in CHANGELOG.md looks like "- ar: text". */
export function newsSince(changelog, since) {
  const news = { ar: [], en: [] };
  for (const part of changelog.replaceAll('\r\n', '\n').split(/^## /m).slice(1)) {
    const version = part.split(/[\s(]/)[0];
    if (!isVersion(version) || compareVersions(version, since) <= 0) continue;
    for (const [, lang, text] of part.matchAll(/^- (ar|en): (.+)$/gm)) news[lang].push(text.trim());
  }
  return news;
}

const cacheFile = (root) => path.join(root, '.studio', 'update.json');

/** The last answer, without asking. Null when there is nothing newer. */
export function knownUpdate(root = projectRoot(), project = home) {
  let known = null;
  try {
    known = readJson(cacheFile(root), null);
  } catch { /* being written */ }
  const { version: current } = readJson(path.join(project, 'package.json'));
  return known && isVersion(known.latest) && compareVersions(known.latest, current) > 0 ? { current, latest: known.latest, news: known.news } : null;
}

export function isStale(root = projectRoot(), now = Date.now()) {
  try {
    return now - (Date.parse(readJson(cacheFile(root), {}).checked_at) || 0) >= CHECK_EVERY_MS;
  } catch {
    return false;
  }
}

/** Asks GitHub, at most every 12 hours unless forced. Returns the update or null. It never throws: no internet is not a problem. */
export async function checkForUpdate({ root = projectRoot(), project = home, now = Date.now(), force = false } = {}) {
  const repo = repository(project);
  if (!repo || (process.env.MOTION_STUDIO_NO_UPDATE_CHECK && !force)) return null;
  if (!force && !isStale(root, now)) return knownUpdate(root, project);
  const base = process.env.MOTION_STUDIO_UPDATES ?? `https://raw.githubusercontent.com/${repo}/${BRANCH}`;
  const get = async (name) => {
    const response = await fetch(`${base}/${name}`, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.text();
  };
  try {
    const { version: latest } = JSON.parse(await get('package.json'));
    const { version: current } = readJson(path.join(project, 'package.json'));
    if (!isVersion(latest)) throw new Error('no version');
    const news = compareVersions(latest, current) > 0 ? newsSince(await get('CHANGELOG.md').catch(() => ''), current) : { ar: [], en: [] };
    writeJson(cacheFile(root), { latest, news, checked_at: new Date(now).toISOString() });
  } catch (error) {
    if (force) throw new StudioError(`Could not ask GitHub for a newer version (${error.message}). Check the internet connection`);
  }
  return knownUpdate(root, project);
}

/** Moves this copy to the newest version. Own work is not part of the project, so it cannot be touched. */
export function install({ project = home, url = `https://github.com/${repository(project)}.git`, replace = false, now = new Date() } = {}) {
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'core.longpaths=true', '-C', project, ...args], { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    if (result.error) throw new StudioError('git is not installed. Get it from https://git-scm.com');
    return { ok: result.status === 0, text: result.stdout.trim(), problem: result.stderr.trim() };
  };
  const list = (text) => text.split('\n').filter(Boolean);
  if (!fs.existsSync(path.join(project, '.git'))) throw new StudioError(`This copy was downloaded as a ZIP, so it cannot update itself. Get it with: git clone ${url}`);
  const fetched = git('fetch', '-q', url, BRANCH);
  if (!fetched.ok) throw new StudioError(`Could not download the update: ${fetched.problem.split('\n').at(-1)}`);
  if (git('merge-base', '--is-ancestor', 'FETCH_HEAD', 'HEAD').ok) return { changed: 0, saved: [] };
  if (!git('merge-base', '--is-ancestor', 'HEAD', 'FETCH_HEAD').ok) throw new StudioError('This copy has commits of its own, so the update needs a merge. Ask Claude: "merge the newest version of the studio"');

  const incoming = list(git('diff', '--name-only', 'HEAD', 'FETCH_HEAD').text);
  const mine = new Set([...list(git('diff', '--name-only', 'HEAD').text), ...list(git('ls-files', '--others', '--exclude-standard').text)]);
  const both = incoming.filter((name) => mine.has(name));
  const saved = [];
  if (both.length) {
    if (!replace) throw new StudioError(`You changed files that the update changes too:\n${both.map((name) => `  ${name}`).join('\n')}\nTo take the new ones and keep a copy of yours: npm run update -- --replace`);
    const backup = path.join(project, '.studio', 'backup', now.toISOString().slice(0, 19).replaceAll(':', '-'));
    for (const name of both) {
      const from = path.join(project, name);
      if (fs.existsSync(from)) {
        fs.mkdirSync(path.dirname(path.join(backup, name)), { recursive: true });
        fs.copyFileSync(from, path.join(backup, name));
        saved.push(path.relative(project, path.join(backup, name)).replaceAll('\\', '/'));
      }
      if (!git('checkout', '-q', 'HEAD', '--', name).ok) fs.rmSync(from, { force: true }); // a new file of the same name. Its copy is in the backup
    }
  }
  const merged = git('merge', '-q', '--ff-only', 'FETCH_HEAD');
  if (!merged.ok) throw new StudioError(`The update could not be installed: ${merged.problem}`);
  return { changed: incoming.length, saved };
}

const HELP = `Usage: npm run update [-- --check | --replace]

Installs the newest version of the studio from GitHub. Your videos, brand, voices, lessons and key stay as they are.
  --check     only asks if there is one
  --replace   when you changed files of the project itself: takes the new ones, your copies go to .studio/backup/
  --json      for programs

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['install'], HELP, { check: 'boolean', replace: 'boolean', quiet: 'boolean' });
  if (!args) return;
  const { check, replace, quiet } = args.values;
  if (quiet) return void (await checkForUpdate()); // started by the session hook
  const repo = repository();
  if (!repo) throw new StudioError('This project has no address on GitHub yet');
  const update = await checkForUpdate({ force: true });
  const { version } = readJson(path.join(home, 'package.json'));
  const news = update ? [...update.news.ar, ...update.news.en].map((line) => `  - ${line}`).join('\n') : '';
  if (check) return args.print({ version, update }, update ? `Version ${update.latest} is out, you have ${update.current}\n${news}\nInstall it: npm run update` : `You have the newest version: ${version}`);

  const { changed, saved } = install({ replace });
  if (!changed) return args.print({ version, changed }, `You have the newest version: ${version}`);
  // The files on disk are new now, so the rest runs in a fresh process.
  const after = spawnSync(process.execPath, [path.join(home, 'tools', 'setup.mjs'), 'files'], { stdio: 'inherit' });
  const { version: now } = JSON.parse(readText(path.join(home, 'package.json')));
  args.print({ version: now, changed, saved }, [version === now ? `Updated to the newest files of version ${now}` : `Updated: ${version} -> ${now}`, news, ...(saved.length ? ['Your copies:', ...saved.map((name) => `  ${name}`)] : []), 'Now restart the dashboard and start a new conversation in Claude Code.'].filter(Boolean).join('\n'));
  if (after.status !== 0) process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
