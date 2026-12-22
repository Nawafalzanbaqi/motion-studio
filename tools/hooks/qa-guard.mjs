// PreToolUse guard for the qa-reviewer agent (set in .claude/agents/qa-reviewer.md).
// The reviewer judges pictures only: no scene code, no edits outside review/, no other commands.
// Exit code 2 blocks the call and shows the message to the agent.
import path from 'node:path';
import { isMain, projectRoot } from '../lib/common.mjs';

const READABLE = /\.(png|jpe?g|webp|json|md|srt|txt)$/i;
const SAFE_COMMAND = /^(npx (--yes )?hyperframes(@[\d.]+)? snapshot|node (\.\/)?tools\/check\.mjs)( |$)/;

/** Returns the reason to block, or null to allow. */
export function verdict({ tool_name: tool, tool_input: input = {}, cwd } = {}, root = projectRoot()) {
  if (tool === 'Read') {
    const file = String(input.file_path ?? '');
    return READABLE.test(file) && !path.basename(file).startsWith('.env')
      ? null
      : 'The reviewer opens pictures, JSON and notes only. Judge the frames, not the code.';
  }
  if (tool === 'Write') {
    const file = path.relative(root, path.resolve(cwd ?? root, String(input.file_path ?? ''))).replaceAll('\\', '/');
    return /^videos\/[^/]+\/review\/.+\.(json|md)$/.test(file) ? null : 'The reviewer writes only reports inside videos/<slug>/review/.';
  }
  if (tool === 'Bash') {
    const command = String(input.command ?? '').trim();
    if (/[;&|<>`$(){}\r\n]/.test(command)) return 'Run one plain command, without cd, pipes, && or redirects.';
    if (/--describe\b/.test(command)) return 'Do not send frames to an outside service.';
    return SAFE_COMMAND.test(command) ? null : 'The reviewer may run only "npx hyperframes snapshot" and "node tools/check.mjs".';
  }
  return `The reviewer does not use ${tool ?? 'this tool'}.`;
}

if (isMain(import.meta.url)) {
  let reason;
  try {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    reason = verdict(JSON.parse(text));
  } catch (error) {
    reason = `The review guard could not read the request: ${error.message}`;
  }
  if (reason) {
    console.error(reason);
    process.exitCode = 2;
  }
}
