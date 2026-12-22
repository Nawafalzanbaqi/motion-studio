// Keeps two things apart: the project, which is public and gets updates, and the producer's own work, which stays on this PC.
// Own work: videos, brand, references, saved presets, lessons, open items. The project's .gitignore leaves all of it out.
// Its history lives in a second git folder, .private.git, which is never uploaded.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot, readJson, writeFile } from './common.mjs';
import { themeCss } from '../theme.mjs';

/** The template of each own file. */
export const OWN_FILES = {
  'brand/tokens.json': 'templates/brand/tokens.json',
  'brand/voices.json': 'templates/brand/voices.json',
  'brand/pronunciation.json': 'templates/brand/pronunciation.json',
  'docs/lessons.md': 'templates/lessons.md',
  'docs/open-items.md': 'templates/open-items.md',
};
const OWN_FOLDERS = ['videos', 'references', 'brand/logo', 'brand/fonts'];
const THEME = 'components/shared/theme.css';

/** Makes the own files that are missing. It never changes one that exists. Returns what it made. */
export function ensureWorkspace(root = projectRoot(), source = root) {
  const at = (name) => path.join(root, name);
  for (const folder of OWN_FOLDERS) fs.mkdirSync(at(folder), { recursive: true });
  const made = Object.keys(OWN_FILES).filter((name) => !fs.existsSync(at(name)));
  for (const name of made) writeFile(at(name), fs.readFileSync(path.join(source, OWN_FILES[name])));
  if (!fs.existsSync(at(THEME))) {
    writeFile(at(THEME), themeCss(readJson(at('brand/tokens.json'))));
    made.push(THEME);
  }
  return made;
}

// Large files that can be made again, and anything that could hold a key.
const NOT_SAVED = ['**/.env*', '**/node_modules/**', '**/.hyperframes/**', 'videos/*/out/**', 'videos/*/hf/renders/**', 'videos/*/review/*.png', 'videos/*/review/*.jpg', ...['frames', 'build', 'draft', 'cover'].map((name) => `videos/*/review/${name}/**`)];
const AUTHOR = ['-c', 'user.name=Motion Studio', '-c', 'user.email=motion-studio@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true'];

export function privateGit(root, ...args) {
  const result = spawnSync('git', [...AUTHOR, `--git-dir=${path.join(root, '.private.git')}`, `--work-tree=${root}`, ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.error) throw new Error(result.error.code === 'ENOENT' ? 'git is not installed' : result.error.message);
  return result;
}

/** Saves one video, the brand, the references and the lessons in the private history. Never throws: an approval counts even when git has a problem. */
export function savePrivate(slug, message, root = projectRoot()) {
  try {
    if (!fs.existsSync(path.join(root, '.private.git'))) privateGit(root, 'init', '-q');
    const left = NOT_SAVED.map((item) => `:(exclude,glob)${item}`);
    // git stops at a folder without files, so those are left out.
    const paths = [`videos/${slug}`, 'brand', 'references', 'docs/lessons.md', 'docs/open-items.md'].filter((item) => privateGit(root, 'ls-files', '--cached', '--others', '--', item, ...left).stdout);
    if (!paths.length) return { ok: false, message: 'there is nothing to save' };
    // -f, because the project's own .gitignore leaves all of this out.
    for (const args of [['add', '-f', '-A', '--', ...paths, ...left], ['commit', '-q', '-m', message]]) {
      const { status, stdout, stderr } = privateGit(root, ...args);
      if (status !== 0) return { ok: false, message: (stderr || stdout).trim().split('\n').at(-1) };
    }
    return { ok: true, message, commit: privateGit(root, 'rev-parse', '--short', 'HEAD').stdout.trim() };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}
