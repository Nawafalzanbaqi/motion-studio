// Adds what the producer approved, rejected or changed to docs/lessons.md, newest first.
import path from 'node:path';
import { StudioError, isMain, projectRoot, readText, runCli, writeFile } from './lib/common.mjs';
import { cli, oneOf } from './lib/video.mjs';

export function addLesson({ slug, stage, verdict, note, rule }, root = projectRoot(), now = new Date()) {
  oneOf(verdict, ['approved', 'rejected', 'changed'], '--verdict');
  const clean = (text) => String(text).replace(/\s+/g, ' ').trim();
  if (!clean(note ?? '')) throw new StudioError('A lesson needs --note');
  const file = path.join(root, 'docs', 'lessons.md');
  const line = `- ${now.toISOString().slice(0, 10)} ${slug} ${stage}: ${verdict}, ${clean(note)}${rule ? ` → ${clean(rule)}` : ''}`;
  const [head, ...rest] = readText(file).replaceAll('\r\n', '\n').split(/^(?=- \d{4}-\d\d-\d\d )/m);
  writeFile(file, `${head.replace(/No videos yet\.\s*$/, '').trimEnd()}\n\n${[line, ...rest.map((item) => item.trimEnd())].join('\n')}\n`);
  return line;
}

const HELP = `Usage: node tools/lessons.mjs add <slug> --stage <stage> --verdict approved|rejected|changed --note <text> [--rule <rule for next time>] [--json]

"state.mjs reject" adds its note by itself. Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP, { stage: 'string', verdict: 'string', note: 'string', rule: 'string' });
  if (!args) return;
  const [command, slug] = args.positionals;
  oneOf(command, ['add'], 'command');
  const line = addLesson({ slug, ...args.values });
  args.print({ line }, `Saved: ${line}`);
}

if (isMain(import.meta.url)) await runCli(main);
