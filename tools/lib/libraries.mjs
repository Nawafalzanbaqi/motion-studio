// Which version of each library the studio uses. libraries.json comes with the project and is the tested set.
// libraries.local.json is this PC's own choice. It wins, and an update of the project leaves it alone.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioError, projectRoot, readJson } from './common.mjs';

const shipped = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'libraries.json');
export const isVersion = (text) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(text ?? '');

export const localFile = (root = projectRoot()) => path.join(root, 'libraries.local.json');
export const sharedFile = shipped;

export function libraryVersions(root = projectRoot()) {
  const tested = readJson(shipped);
  const own = readJson(localFile(root), {});
  return Object.fromEntries(Object.keys(tested).map((name) => {
    const version = own[name]?.version ?? tested[name].version;
    if (!isVersion(version)) throw new StudioError(`"${version}" is not a version of ${name}. Fix libraries.local.json, or run: npm run libs -- reset`);
    return [name, { version, tested: tested[name].version, own: Boolean(own[name]) }];
  }));
}

/** 1 when a is newer, -1 when b is newer, 0 when equal. A test version (1.0.0-beta) comes before 1.0.0. */
export function compareVersions(a, b) {
  const [mainA, testA] = a.split(/-(.*)/);
  const [mainB, testB] = b.split(/-(.*)/);
  const order = mainA.localeCompare(mainB, 'en', { numeric: true });
  if (order || testA === testB) return Math.sign(order);
  if (!testA || !testB) return testA ? -1 : 1;
  return Math.sign(testA.localeCompare(testB, 'en', { numeric: true }));
}
