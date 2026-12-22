// Asks for the ElevenLabs key without showing it, saves it to .env, then tests it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { main as elevenlabs } from './elevenlabs.mjs';
import { StudioError, isMain, projectRoot, readText, runCli, writeFile } from './lib/common.mjs';

const TEMPLATE = 'ELEVENLABS_API_KEY=\nELEVENLABS_BASE_URL=https://api.elevenlabs.io\n';

/** Reads one line. In a terminal each character shows as *, so you can see that a paste arrived. */
function readHidden() {
  const { stdin } = process;
  const show = (text) => stdin.isTTY && process.stdout.write(text);
  return new Promise((resolve, reject) => {
    let text = '';
    const finish = (error) => {
      stdin.off('data', onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      show('\n');
      if (error) reject(error);
      else resolve(text);
    };
    const onData = (chunk) => {
      for (const character of chunk.replace(/\x1b\[\d*~/g, '')) {
        if (character === '\r' || character === '\n') return finish();
        if (character === '\x03') return finish(new StudioError('Cancelled, nothing was saved'));
        if (character === '\b' || character === '\x7f') {
          if (text) show('\b \b');
          text = text.slice(0, -1);
        } else {
          text += character;
          show('*');
        }
      }
    };
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.setEncoding('utf8').on('data', onData).once('end', () => finish());
    stdin.resume();
  });
}

/** Checks and saves a pasted key. Every other line of .env stays as it is. Returns the length, never the key. */
export function saveKey(text, root = projectRoot()) {
  const key = String(text ?? '').trim().replace(/^ELEVENLABS_API_KEY\s*=\s*/i, '').replace(/^(["'])(.*)\1$/, '$2');
  if (!key) throw new StudioError('Nothing was pasted, so nothing was saved. Run it again and paste with Ctrl+V or right-click');
  if (!/^[\x21-\x7e]{20,200}$/.test(key)) throw new StudioError(`That does not look like an API key (${key.length} characters), so nothing was saved`);
  const file = path.join(root, '.env');
  const source = [file, `${file}.example`].find((name) => existsSync(name) && readFileSync(name).length);
  const current = source ? readText(source) : TEMPLATE;
  const line = /^[ \t]*ELEVENLABS_API_KEY[ \t]*=.*$/m;
  writeFile(file, line.test(current) ? current.replace(line, () => `ELEVENLABS_API_KEY=${key}`) : `ELEVENLABS_API_KEY=${key}\n${current}`);
  return key.length;
}

export async function main(argv) {
  if (argv.length) return console.log('Usage: npm run el:key\n\nAsks for the ElevenLabs API key, saves it to .env and tests it. The key is never shown.');
  console.log('Paste your ElevenLabs API key, then press Enter. It shows as *** so nobody can read it.');
  console.log(`Saved to .env (${saveKey(await readHidden())} characters). Testing it...`);
  await elevenlabs(['check']);
}

if (isMain(import.meta.url)) await runCli(main);
