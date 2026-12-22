import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ensureWorkspace } from '../tools/lib/workspace.mjs';
import { themeCss } from '../tools/theme.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...parts) => path.join(root, ...parts);
const read = (file) => fs.readFileSync(at(file), 'utf8');
ensureWorkspace(root); // a fresh copy of the project has no own files yet

test('T3.1 the project tree exists', () => {
  const expected = [
    'CLAUDE.md', '.env.example', '.gitignore', '.mcp.json', 'package.json', '.claude/settings.json', '.claude/agents', '.claude/commands',
    'docs/pipeline.md', 'docs/rules-ar.md', 'docs/platforms.md', 'docs/tokens.md', 'docs/lessons.md', 'docs/cli',
    'brand/tokens.json', 'brand/voices.json', 'brand/pronunciation.json', 'brand/logo', 'brand/fonts',
    'presets/ad.json', 'presets/explainer.json', 'presets/social.json', 'presets/product.json',
    'components/captions-ar', 'components/captions-en', 'components/logo-reveal', 'components/lower-third', 'components/cta',
    'templates/brand/tokens.json', 'templates/lessons.md', 'references', 'tools', 'dashboard', 'tests', 'videos',
  ];
  assert.deepEqual(expected.filter((entry) => !fs.existsSync(at(entry))), []);
});

test('T3.2 CLAUDE.md has at most 150 lines', () => {
  assert.ok(read('CLAUDE.md').trimEnd().split('\n').length <= 150);
});

test('T3.3 every JSON file parses', () => {
  const skip = new Set(['node_modules', '.git', '.private.git', '.studio', '.hyperframes', 'videos', 'references']);
  const find = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (skip.has(entry.name)) return [];
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? find(file) : entry.name.endsWith('.json') ? [file] : [];
  });
  const files = find(root);
  assert.ok(files.length >= 10);
  for (const file of files) assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')), file);
});

test('theme.css matches brand/tokens.json', () => {
  assert.equal(read('components/shared/theme.css').replaceAll('\r\n', '\n'), themeCss(JSON.parse(read('brand/tokens.json'))), 'run: npm run theme');
});

test('Arabic components are right to left and never split by character', () => {
  assert.match(read('components/captions-ar/captions-ar.html'), /dir="rtl" lang="ar"/);
  for (const name of ['captions-ar', 'logo-reveal', 'lower-third', 'cta']) {
    const html = read(`components/${name}/${name}.html`);
    assert.doesNotMatch(html, /SplitText|letter-spacing|dir="auto"/, name);
    assert.doesNotMatch(html, /id="root"[^>]*data-(width|height)=/, `${name}: a fixed size breaks the other aspect`);
  }
});

test('git ignores the key file and private settings', { skip: !fs.existsSync(at('.git')) }, () => {
  for (const file of ['.env', '.claude/settings.local.json', '.studio/events.jsonl', '.private.git/HEAD', 'videos/x/brief.md', 'references/x/brief.md', 'brand/tokens.json', 'brand/logo/logo.svg', 'docs/lessons.md', 'docs/open-items.md', 'presets/my-own.json', 'libraries.local.json']) {
    assert.doesNotThrow(() => execFileSync('git', ['check-ignore', '-q', file], { cwd: root }), file);
  }
  assert.equal(execFileSync('git', ['ls-files', '.env', '.claude/settings.local.json', 'brand', 'docs/lessons.md', 'docs/open-items.md', 'components/shared/theme.css'], { cwd: root, encoding: 'utf8' }), '');
});
