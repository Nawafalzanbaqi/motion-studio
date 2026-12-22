import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verdict } from '../tools/hooks/qa-guard.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.claude', 'agents');
const MODELS = {
  scriptwriter: 'opus', storyboarder: 'sonnet', 'scene-builder': 'sonnet', audio: 'haiku',
  assets: 'haiku', 'qa-reviewer': 'opus', adapter: 'sonnet', renderer: 'haiku',
};
const TOOLS = {
  scriptwriter: 'Read, Write, Glob', storyboarder: 'Read, Write', 'scene-builder': 'Read, Write, Edit, Bash', audio: 'Read, Write, Bash',
  'qa-reviewer': 'Read, Write, Bash, Glob', adapter: 'Read, Write, Edit, Bash', renderer: 'Read, Write, Bash',
};

function agent(name) {
  const [, head, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(fs.readFileSync(path.join(dir, `${name}.md`), 'utf8').replaceAll('\r\n', '\n'));
  return { body, field: (key) => new RegExp(`^${key}: (.+)$`, 'm').exec(head)?.[1] };
}

test('T4.1 there are exactly eight agents', () => {
  assert.deepEqual(fs.readdirSync(dir).sort(), Object.keys(MODELS).map((name) => `${name}.md`).sort());
});

for (const [name, model] of Object.entries(MODELS)) {
  test(`T4.1 ${name}: valid header, ${model}, minimal tools, full contract`, () => {
    const { field, body } = agent(name);
    assert.equal(field('name'), name);
    assert.ok(field('description')?.length > 60);
    assert.equal(field('model'), model);
    assert.equal(field('omitClaudeMd'), 'true', 'CLAUDE.md tells the reader to act as the Director');
    if (TOOLS[name]) assert.equal(field('tools'), TOOLS[name]);
    for (const heading of [/^## Inputs/m, /^## Outputs?/m, /^## Rules/m, /^## Return\nAt most 5 lines/m]) assert.match(body, heading);
    assert.match(body, /BLOCKED/);
  });
}

test('only the assets agent has MCP tools, and none that manage voice agents or the workspace', () => {
  for (const name of Object.keys(MODELS)) {
    const mcp = agent(name).field('tools').split(', ').filter((tool) => tool.startsWith('mcp__'));
    if (name !== 'assets') assert.deepEqual(mcp, [], name);
    else assert.ok(mcp.length && mcp.every((tool) => tool.startsWith('mcp__elevenlabs__creative_')));
  }
});

test('T4.3 the reviewer cannot read scene code, by any tool', () => {
  const read = (file) => verdict({ tool_name: 'Read', tool_input: { file_path: file } }, root);
  const bash = (command) => verdict({ tool_name: 'Bash', tool_input: { command } }, root);
  for (const file of ['videos/x/hf/compositions/ar/s01.html', 'C:\\p\\videos\\x\\hf\\index.HTML', 'videos/x/hf/index.html::$DATA', 'videos/x/hf/assets/theme.css', 'tools/theme.mjs', '.env', '.env.json', '']) assert.ok(read(file), file);
  for (const file of ['videos/x/storyboard.json', 'videos/x/review/frames/ar_9x16/review-beats.jpg', 'docs/rules-ar.md']) assert.equal(read(file), null, file);
  for (const command of ['cat videos/x/hf/index.html', 'node tools/hf.mjs snapshot videos/x/hf && cat a.html', 'node tools/hf.mjs snapshot $(cat a.html)', 'node tools/hf.mjs snapshot x\ncat a.html', 'node tools/hf.mjs render videos/x/hf', 'node -e 1', 'node tools/hf.mjs snapshot x --describe']) assert.ok(bash(command), command);
  for (const command of ['node tools/hf.mjs snapshot videos/x/hf --review --output videos/x/review/frames/ar_9x16', 'node tools/check.mjs x']) assert.equal(bash(command), null, command);
  for (const tool of ['Grep', 'Edit', 'PowerShell', undefined]) assert.ok(verdict({ tool_name: tool }, root), tool);
});

test('T4.3 the reviewer writes only reports', () => {
  const write = (file) => verdict({ tool_name: 'Write', tool_input: { file_path: file }, cwd: root }, root);
  assert.equal(write('videos/x/review/report.json'), null);
  assert.equal(write(path.join(root, 'videos', 'x', 'review', 'report.json')), null);
  for (const file of ['videos/x/hf/index.html', 'videos/x/review/../storyboard.json', 'videos/x/review/a.html', '../out/review/report.json']) assert.ok(write(file), file);
});

test('T4.3 the guard blocks with exit code 2, also on bad input', () => {
  const run = (input) => spawnSync(process.execPath, [path.join(root, 'tools', 'hooks', 'qa-guard.mjs')], { input, encoding: 'utf8' });
  assert.equal(run(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'a.html' } })).status, 2);
  assert.equal(run('not json').status, 2);
  assert.equal(run(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'a.png' } })).status, 0);
});
