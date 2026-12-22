// The live dashboard. It watches the studio's files and shows them on http://localhost:4317. It uses no Claude tokens.
// Read-only, with one exception the producer asked for: saving a missing ElevenLabs key. The key is never shown or sent back.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StudioError, isMain, projectRoot, readJson, runCli } from '../tools/lib/common.mjs';
import { saveKey } from '../tools/set-key.mjs';
import { DEMO_CREDITS, DEMO_NOW, writeDemo } from './demo.mjs';
import { buildState } from './state.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PORT = 4317;
const CREDITS_EVERY_MS = 5 * 60_000;

// Only what is listed here can leave this PC's disk.
const PAGE = { '/': 'index.html', '/app.mjs': 'app.mjs', '/view.mjs': 'view.mjs', '/strings.mjs': 'strings.mjs', '/style.css': 'style.css' };
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4' };
const REVIEW_FILE = /^\/files\/([a-z0-9-]+)\/((?:review(?:\/[\w-][\w.-]*){1,4}\.(?:png|jpe?g))|(?:out\/[\w-][\w.-]*\.(?:mp4|png|jpe?g)))$/;

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
};

/** The file behind an address, or null. Links that lead out of the video's folder count as missing. */
export function fileFor(pathname, root) {
  if (Object.hasOwn(PAGE, pathname)) return path.join(here, PAGE[pathname]);
  const [, slug, name] = REVIEW_FILE.exec(pathname) ?? [];
  if (!slug) return null;
  const dir = path.join(root, 'videos', slug);
  const file = path.join(dir, ...name.split('/'));
  try {
    return fs.statSync(file).isFile() && fs.realpathSync(file).startsWith(fs.realpathSync(dir) + path.sep) ? file : null;
  } catch {
    return null;
  }
}

/** Asks ElevenLabs through the audio tool, which loads the key itself. Resolves to null, or to the reason there is no answer. */
function runCheck(root) {
  return new Promise((resolve) => {
    const tool = path.join(here, '..', 'tools', 'elevenlabs.mjs');
    execFile(process.execPath, [tool, 'check', '--json'], { env: { ...process.env, MOTION_STUDIO_ROOT: root }, timeout: 60_000, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) return resolve(null);
      if (/No ElevenLabs key|\.env\.txt/.test(stderr)) return resolve('missing');
      if (/401: ElevenLabs rejected|unexpected character/.test(stderr)) return resolve('refused');
      if (/401: the key works/.test(stderr)) return resolve('hidden');
      resolve('offline');
    });
  });
}

/** Remaining credits, asked for at most every 5 minutes and only while someone looks at the board. */
function creditsReader(root, check) {
  const file = path.join(root, '.studio', 'credits.json');
  let asked = 0;
  let problem = null;
  let last = Promise.resolve();
  const saved = () => {
    try {
      return readJson(file, null);
    } catch {
      return null; // being written
    }
  };
  const refresh = () => {
    asked = Date.now();
    last = last.then(() => check(root)).then((reason) => { problem = reason; }); // one after the other: a new key is never judged by an older check
    return last;
  };
  const current = () => {
    const known = saved();
    const savedAt = Date.parse(known?.checked_at) || 0;
    if (Date.now() - Math.max(asked, savedAt) >= CREDITS_EVERY_MS) refresh();
    const status = problem && savedAt < asked ? problem : known ? 'ok' : 'unknown';
    return { status, plan: known?.plan ?? null, remaining: known?.remaining ?? null, limit: known?.limit ?? null, resets_at: known?.resets_at ?? null, checked_at: known?.checked_at ?? null };
  };
  return { current, refresh };
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** Sends a file. Video players ask for parts of it. */
function sendFile(req, res, file) {
  const { size } = fs.statSync(file);
  const headers = { ...HEADERS, 'content-type': TYPES[path.extname(file).toLowerCase()], 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
  if (/^text\//.test(headers['content-type'])) headers['content-type'] += '; charset=utf-8';
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
  let start = 0;
  let end = size - 1;
  if (from || to) {
    start = from ? Number(from) : Math.max(0, size - Number(to));
    if (from && to) end = Math.min(end, Number(to));
    if (start > end) {
      res.writeHead(416, { ...HEADERS, 'content-range': `bytes */${size}` });
      return res.end();
    }
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(headers['content-range'] ? 206 : 200, { ...headers, 'content-length': size ? end - start + 1 : 0 });
  if (req.method === 'HEAD' || !size) return res.end();
  pipeline(fs.createReadStream(file, { start, end }), res, () => {}); // a closed tab is not an error
}

async function readBody(req, limit = 2048) {
  let text = '';
  for await (const chunk of req.setEncoding('utf8')) if ((text += chunk).length > limit) throw new StudioError('Too long');
  return JSON.parse(text);
}

export function createDashboard({ root = projectRoot(), demo = false, check = runCheck } = {}) {
  const credits = creditsReader(root, check);
  const started = Date.now();
  let demoRoot = null;
  const demoState = () => {
    if (!demoRoot) {
      demoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-demo-'));
      process.on('exit', () => fs.rmSync(demoRoot, { recursive: true, force: true }));
      writeDemo(demoRoot);
    }
    // The clock of the demo runs for ten minutes, then starts again.
    return { demo: true, ...buildState(demoRoot, { now: DEMO_NOW + ((Date.now() - started) % 600_000), home: root, credits: DEMO_CREDITS }) };
  };

  async function handle(req, res) {
    // A web page elsewhere may point its own name at this PC. Only the local names are answered.
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return send(res, 403, { error: 'local only' });
    // Joined, not resolved: "//name/path" stays an odd path here and does not become another host.
    const url = req.url.startsWith('/') && URL.parse(`http://localhost${req.url}`);
    if (!url) return send(res, 404, { error: 'not found' });
    const isDemo = demo || url.searchParams.has('demo');

    if (url.pathname === '/api/key') {
      if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' });
      const isOwnPage = req.headers.origin === `http://${req.headers.host}` && /^application\/json\b/.test(req.headers['content-type'] ?? '');
      if (!isOwnPage || isDemo) return send(res, 403, { error: 'not allowed' });
      if (!['missing', 'refused'].includes(credits.current().status)) return send(res, 409, { error: 'a key is already saved' });
      try {
        saveKey((await readBody(req)).key, root);
      } catch {
        return send(res, 400, { error: 'invalid' }); // says nothing about what was typed
      }
      await credits.refresh();
      return send(res, 200, { status: credits.current().status });
    }

    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, { error: 'not allowed' });
    if (url.pathname === '/api/state') return send(res, 200, isDemo ? demoState() : { demo: false, ...buildState(root, { credits: credits.current() }) });
    const file = fileFor(url.pathname, root);
    return file ? sendFile(req, res, file) : send(res, 404, { error: 'not found' });
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(`${new Date().toLocaleTimeString()} ${req.method} ${error.message}`);
      if (!res.headersSent) send(res, 500, { error: 'The studio files could not be read. See the terminal.' });
      else res.destroy();
    });
  });
}

const HELP = `Usage: npm run dashboard [-- --port <n>] [--demo]

Shows the studio live on http://localhost:${PORT}. Uses no tokens. Stop it with Ctrl+C.
  --port   another port. DASHBOARD_PORT works too
  --demo   example data. On a running board: http://localhost:${PORT}/?demo`;

export async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { port: { type: 'string' }, demo: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) return console.log(HELP);
  const port = Number(values.port ?? process.env.DASHBOARD_PORT ?? PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new StudioError('--port must be a number from 1 to 65535');
  const server = createDashboard({ demo: values.demo });
  await new Promise((resolve, reject) => {
    server.once('error', (error) => reject(error.code === 'EADDRINUSE'
      ? new StudioError(`Port ${port} is taken. The board may be open already: http://localhost:${port}\nFor a second one: npm run dashboard -- --port ${port + 1}`)
      : error));
    server.listen(port, '127.0.0.1', resolve);
  });
  console.log(`Motion Studio dashboard: http://localhost:${port}${values.demo ? '  (demo data)' : ''}\nIn VS Code: Ctrl+Shift+P, "Simple Browser: Show", then paste the address. Stop with Ctrl+C.`);
}

if (isMain(import.meta.url)) await runCli(main);
