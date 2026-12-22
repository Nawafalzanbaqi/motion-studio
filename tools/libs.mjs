// Shows, updates and changes the libraries of the studio: HyperFrames, GSAP and the skills Claude reads.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, projectRoot, readJson, runCli, writeFile, writeJson } from './lib/common.mjs';
import { compareVersions, isVersion, libraryVersions, localFile, sharedFile } from './lib/libraries.mjs';
import { cli, hyperframes, hyperframesJson, oneOf } from './lib/video.mjs';

const PACKAGES = ['hyperframes', 'gsap'];
const registry = () => process.env.MOTION_STUDIO_NPM ?? 'https://registry.npmjs.org';

async function published(name, version = 'latest') {
  let response;
  try {
    response = await fetch(`${registry()}/${name}/${version}`, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new StudioError('Could not reach the npm library list. Check the internet connection');
  }
  if (response.status === 404) throw new StudioError(`${name} has no version ${version}`);
  if (!response.ok) throw new StudioError(`The npm library list answered ${response.status}. Try again later`);
  return (await response.json()).version;
}

/** The "skills" program from npm looks after .claude/skills and skills-lock.json. Every value is checked first, because Windows needs the shell here. */
function skills(args, options = {}) {
  for (const arg of args) if (!/^[\w./:@*-]+$/.test(arg)) throw new StudioError(`"${arg}" is not a name that can be used here`);
  return spawnSync(`npx --yes skills@1 ${args.join(' ')}`, { shell: true, encoding: 'utf8', windowsHide: true, cwd: projectRoot(), timeout: 5 * 60_000, env: { ...process.env, DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' }, ...options });
}

function skillList() {
  const { stdout } = skills(['check', '-p', '--json']);
  let own = [];
  try {
    own = JSON.parse(stdout.slice(stdout.indexOf('['))).map(({ name, source, status }) => ({ name, source, current: status === 'up_to_date' }));
  } catch { /* offline */ }
  let shipped = [];
  try {
    shipped = hyperframesJson(['skills', 'check']).skills.filter((skill) => skill.status !== 'missing').map((skill) => ({ name: skill.name, source: 'HyperFrames', current: skill.status === 'current' }));
  } catch { /* offline */ }
  return [...own, ...shipped];
}

export async function overview(root = projectRoot()) {
  const packages = await Promise.all(Object.entries(libraryVersions(root)).map(async ([name, info]) => {
    const latest = await published(name).catch(() => null);
    return { name, ...info, latest, update: Boolean(latest && compareVersions(latest, info.version) > 0) };
  }));
  return { packages };
}

export async function setVersion(name, version, { root = projectRoot(), shared = false } = {}) {
  oneOf(name, PACKAGES, 'Library');
  if (version !== 'latest' && !isVersion(version)) throw new StudioError(`"${version ?? ''}" is not a version. Write it like 1.2.3`);
  const found = await published(name, version);
  const before = libraryVersions(root)[name].version;
  const file = shared ? sharedFile : localFile(root);
  writeJson(file, { ...readJson(file, {}), [name]: { version: found } });
  return { name, before, version: found };
}

/** docs/cli holds the help texts Claude looks options up in. They must belong to the version in use. */
function refreshHelp(root) {
  const dir = path.join(root, 'docs', 'cli');
  for (const file of fs.readdirSync(dir)) {
    const [, command] = /^hyperframes-([\w-]+)\.txt$/.exec(file) ?? [];
    if (command) writeFile(path.join(dir, file), hyperframes([command, '--help']).stdout);
  }
}

const HELP = `Usage: npm run libs [-- <command>]

  list                              Every library: version in use, newest version (the default)
  update [hyperframes|gsap|skills]  Newest version of one of them, or of all
  set <hyperframes|gsap> <version>  Another version, older ones too
  add-skill <owner/repo> <skill>    Adds a skill from GitHub for Claude. Read what it says before you use it
  remove-skill <skill>              Removes a skill
  reset                             Back to the versions the project was tested with

  --shared   Changes libraries.json, the set for everyone who uses the project, instead of only this PC
  --json     For programs

After a change: npm run smoke. Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['list'], HELP, { shared: 'boolean' });
  if (!args) return;
  const { positionals: [command = 'list', name, extra], values: { shared }, print } = args;
  const root = projectRoot();
  oneOf(command, ['list', 'update', 'set', 'add-skill', 'remove-skill', 'reset'], 'command');
  const changed = ({ name: library, before, version }) => (before === version ? `${library} ${version}: already in use` : `${library}: ${before} -> ${version}. Undo: npm run libs -- set ${library} ${before}`);

  if (command === 'list') {
    const { packages } = await overview(root);
    const list = skillList();
    return print({ packages, skills: list }, [
      ...packages.map((p) => `${p.name} ${p.version}${p.own ? ` (your choice, tested: ${p.tested})` : ''}  ${p.latest ? (p.update ? `newest: ${p.latest}` : 'newest version') : 'newest version unknown, no connection'}`),
      ...list.map((skill) => `skill ${skill.name} (${skill.source})  ${skill.current ? 'newest version' : 'update available'}`),
      '', 'Update: npm run libs -- update. Other commands: npm run libs -- --help',
    ].join('\n'));
  }
  if (command === 'reset') {
    fs.rmSync(localFile(root), { force: true });
    return print(libraryVersions(root), 'Back to the versions the project was tested with');
  }
  if (command === 'set') {
    const result = await setVersion(name, extra, { root, shared });
    if (name === 'hyperframes') hyperframes(['--version']); // downloads it now, not in the middle of a video
    if (shared && name === 'hyperframes') refreshHelp(root);
    return print(result, `${changed(result)}\nNow run: npm run smoke`);
  }
  if (command === 'update') {
    if (name) oneOf(name, [...PACKAGES, 'skills'], 'Library');
    const results = [];
    for (const library of PACKAGES) if (!name || name === library) results.push(await setVersion(library, 'latest', { root, shared }));
    if (results.some((r) => r.name === 'hyperframes')) {
      hyperframes(['--version']);
      if (shared) refreshHelp(root);
    }
    let failed = false;
    if (!name || name === 'skills') failed = [skills(['update', '-p', '-y'], { stdio: 'inherit' }).status, hyperframes(['skills', 'update'], undefined, { stdio: 'inherit' }).status].some(Boolean);
    print(results, [...results.map(changed), 'Now run: npm run smoke'].join('\n'));
    if (failed) throw new StudioError('A skill could not be updated. See above');
    return;
  }
  if (command === 'add-skill' && (!/^[\w.-]+\/[\w.-]+$/.test(name ?? '') || !extra)) throw new StudioError('Write it like: npm run libs -- add-skill greensock/gsap-skills gsap-core');
  if (command === 'remove-skill' && !fs.existsSync(path.join(root, '.claude', 'skills', path.basename(name ?? '-')))) throw new StudioError(`There is no skill called "${name ?? ''}" in this project`);
  const { status } = skills(command === 'add-skill' ? ['add', name, '--skill', extra, '-a', 'claude-code', '-p', '--copy', '-y'] : ['remove', name, '-a', 'claude-code', '-y'], { stdio: 'inherit' });
  if (status !== 0) throw new StudioError('That did not work. See above');
  print({ command, name, skill: extra }, 'Done');
}

if (isMain(import.meta.url)) await runCli(main);
