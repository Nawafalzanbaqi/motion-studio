// Shared helpers for every tool in tools/.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** An expected failure: the message is written for the producer, no stack trace is shown. */
export class StudioError extends Error {}

/** Project folder. Tests point MOTION_STUDIO_ROOT at a temp folder. */
export const projectRoot = () =>
  path.resolve(process.env.MOTION_STUDIO_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));

const stripBom = (text) => text.replace(/^\uFEFF/, '');

export function readText(file) {
  if (!existsSync(file)) throw new StudioError(`File not found: ${file}`);
  return stripBom(readFileSync(file, 'utf8'));
}

export function readJson(file, fallback) {
  if (!existsSync(file) && fallback !== undefined) return fallback;
  const text = readText(file);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new StudioError(`Invalid JSON in ${file}: ${error.message}`);
  }
}

export function writeFile(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export const writeJson = (file, data) => writeFile(file, JSON.stringify(data, null, 2) + '\n');

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(path.resolve(process.argv[1]));
  } catch {
    return false;
  }
}

/** Runs a CLI: exit 0 on success, 1 on failure. Uses exitCode so open sockets close cleanly on Windows. */
export async function runCli(main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    const expected = error instanceof StudioError || String(error.code).startsWith('ERR_PARSE_ARGS');
    console.error(`Error: ${expected ? error.message : error.stack}`);
    process.exitCode = 1;
  }
}
