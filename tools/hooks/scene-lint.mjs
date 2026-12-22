// PostToolUse hook for Write and Edit: checks a scene file right after it was written.
// Exit code 2 sends the message to the agent that wrote it, so it fixes the scene at once.
import fs from 'node:fs';
import path from 'node:path';
import { sceneProblems } from '../check.mjs';
import { isMain, projectRoot, readJson, readText } from '../lib/common.mjs';
import { hyperframesJson } from '../lib/video.mjs';

const LINT_SECONDS = 25;
// Without hf/index.html the lint takes a scene for a whole video and asks for these. A scene must not have them.
const WHOLE_VIDEO_ONLY = ['root_missing_dimensions', 'missing_gsap_script'];

/** The scene file a tool call wrote, or null when the call is none of our business. */
export function sceneFile({ tool_input: input = {}, cwd } = {}, root = projectRoot()) {
  if (!input.file_path) return null;
  const file = path.resolve(cwd ?? root, input.file_path);
  const relative = path.relative(root, file).replaceAll('\\', '/');
  return /^videos\/[^/]+\/hf\/.+\.html$/i.test(relative) && fs.existsSync(file) ? { file, relative } : null;
}

const lintFile = (file) => hyperframesJson(['lint', file], LINT_SECONDS * 1000).findings.filter((finding) => finding.severity === 'error');

/** Message for the agent, or null when the scene is fine. */
export function lintScene(payload, { root = projectRoot(), lint = lintFile } = {}) {
  const scene = sceneFile(payload, root);
  if (!scene) return null;
  const { fonts } = readJson(path.join(root, 'brand', 'tokens.json'));
  const problems = sceneProblems(readText(scene.file), { families: [fonts.ar.family, fonts.en.family] });
  try {
    problems.push(...lint(scene.file).filter(({ code }) => !(WHOLE_VIDEO_ONLY.includes(code) && scene.relative.includes('/compositions/'))));
  } catch (error) {
    // A lint that cannot run is not the fault of the scene. The gate of the stage runs it again.
    console.error(`Lint was skipped: ${error.message}`);
  }
  if (!problems.length) return null;
  const lines = problems.slice(0, 5).map(({ code, message, fixHint }) => `- ${code}: ${String(message).slice(0, 240)}${fixHint ? ` Fix: ${String(fixHint).slice(0, 160)}` : ''}`);
  return `${scene.relative} has ${problems.length} ${problems.length === 1 ? 'error' : 'errors'}. Fix now:\n${lines.join('\n')}`;
}

if (isMain(import.meta.url)) {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  const message = lintScene(JSON.parse(text));
  if (message) {
    console.error(message);
    process.exitCode = 2;
  }
}
