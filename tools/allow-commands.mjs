// Run by the producer, never by Claude: lets Claude use the commands of this studio without asking each time.
import path from 'node:path';
import { isMain, projectRoot, readJson, runCli, writeJson } from './lib/common.mjs';

export const COMMANDS = ['node tools/*', 'npx hyperframes *', 'ffmpeg *', 'ffprobe *', 'npm run *', 'git *'];

/** Adds the allow rules. Everything else in the settings, the deny rules included, stays as it is. */
export function withCommands(settings) {
  const allow = [...new Set([...(settings.permissions?.allow ?? []), ...COMMANDS.map((command) => `Bash(${command})`)])];
  return { ...settings, permissions: { ...settings.permissions, allow } };
}

if (isMain(import.meta.url)) await runCli(async () => {
  const file = path.join(projectRoot(), '.claude', 'settings.json');
  writeJson(file, withCommands(readJson(file)));
  console.log(`Claude may now run these without asking:\n${COMMANDS.map((command) => `  ${command}`).join('\n')}\nTo undo: remove "allow" from .claude/settings.json`);
});
