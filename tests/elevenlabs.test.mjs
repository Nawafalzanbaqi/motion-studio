// Runs the real CLIs against a local mock of ElevenLabs. No network, no credits, no real key.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toCues, toSrt, toWords, validateSrt } from '../tools/captions.mjs';

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools');
const KEY = 'sk_mock_0123456789abcdef';
const AUDIO = Buffer.from('ID3 mock audio');
const RLM = '\u200F';

/** One character every 0.1 s, like the API returns it. */
const align = (text) => {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, i) => i / 10),
    character_end_times_seconds: characters.map((_, i) => (i + 1) / 10),
  };
};

/** Each test gets its own server and project folder, so tests can run side by side. */
async function studio(t, handler, { voices, rules, env } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'motion-studio-'));
  const calls = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://mock');
    const call = { method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), key: req.headers['xi-api-key'], body: raw ? JSON.parse(raw) : null };
    calls.push(call);
    const { status = 200, json, binary, headers = {} } = handler(call, calls.length);
    res.writeHead(status, { 'content-type': binary ? 'audio/mpeg' : 'application/json', connection: 'close', ...headers });
    res.end(binary ?? JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });

  mkdirSync(path.join(root, 'brand'));
  if (voices) writeFileSync(path.join(root, 'brand', 'voices.json'), JSON.stringify(voices));
  writeFileSync(path.join(root, 'brand', 'pronunciation.json'), JSON.stringify({ name: 'test', rules: rules ?? [] }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const childEnv = { ...process.env, MOTION_STUDIO_ROOT: root, ELEVENLABS_BASE_URL: base, ELEVENLABS_API_KEY: KEY, EL_RETRY_BASE_MS: '5', ...env };

  const run = (tool, ...args) => new Promise((resolve) => {
    const input = typeof args.at(-1) === 'object' ? args.pop().input : '';
    const child = execFile(process.execPath, [path.join(TOOLS, tool), ...args], { cwd: root, env: childEnv, timeout: 30_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
    child.stdin.end(input);
  });
  return {
    root, base, calls, run,
    el: (...args) => run('elevenlabs.mjs', ...args),
    captions: (...args) => run('captions.mjs', ...args),
    write: (name, text) => writeFileSync(path.join(root, name), text),
    json: (...parts) => JSON.parse(readFileSync(path.join(root, ...parts), 'utf8')),
    has: (...parts) => existsSync(path.join(root, ...parts)),
  };
}

const subscription = { tier: 'creator', status: 'active', character_count: 12_000, character_limit: 100_000, next_character_count_reset_unix: 1_800_000_000 };
const speech = (call) => ({ json: { audio_base64: AUDIO.toString('base64'), alignment: align(call.body.text) }, headers: { 'character-cost': '12' } });
const fail = (status, code, message = 'mock') => ({ status, json: { detail: { code, status: code, message } } });

describe('elevenlabs.mjs', { concurrency: 3 }, () => {
  test('check prints the plan and saves remaining credits', async (t) => {
    const s = await studio(t, () => ({ json: subscription }));
    const { code, stdout } = await s.el('check');
    assert.equal(code, 0);
    assert.match(stdout, /creator/);
    assert.match(stdout, /88,000 left of 100,000/);
    assert.equal(s.calls[0].path, '/v1/user/subscription');
    assert.equal(s.calls[0].key, KEY);
    assert.equal(s.json('.studio', 'credits.json').remaining, 88_000);
  });

  test('voices reads every page and marks Arabic and English', async (t) => {
    const s = await studio(t, (call) => ({
      json: call.query.next_page_token
        ? { voices: [{ voice_id: 'b2', name: 'Sam', category: 'premade', labels: { language: 'en' }, verified_languages: [{ language: 'ar' }] }], has_more: false }
        : { voices: [{ voice_id: 'a1', name: 'سارة', category: 'professional', labels: { language: 'Arabic' } }], has_more: true, next_page_token: 'p2' },
    }));
    const { stdout } = await s.el('voices', '--json');
    const result = JSON.parse(stdout);
    assert.deepEqual([result.total, result.arabic, result.english], [2, 2, 1]);
    assert.equal(s.json('.studio', 'voices.json').voices[0].name, 'سارة');
  });

  test('tts saves audio and timestamps with the default model', async (t) => {
    const s = await studio(t, speech);
    s.write('script.txt', '\uFEFFاختبار الصوت\n');
    const { code, stdout } = await s.el('tts', '--text-file', 'script.txt', '--voice', 'abc123', '--lang', 'ar', '--out', 'audio/vo.ar.mp3', '--json');
    assert.equal(code, 0);
    assert.equal(JSON.parse(stdout).credits, 12);
    const [call] = s.calls;
    assert.equal(call.path, '/v1/text-to-speech/abc123/with-timestamps');
    assert.deepEqual(call.body, { text: 'اختبار الصوت', model_id: 'eleven_multilingual_v2' });
    assert.deepEqual(readFileSync(path.join(s.root, 'audio', 'vo.ar.mp3')), AUDIO);
    assert.equal(s.json('audio', 'vo.ar.alignment.json').alignment.characters.length, 12);
  });

  test('tts takes voice, model and settings from brand/voices.json', async (t) => {
    const s = await studio(t, speech, { voices: { models: { tts: 'eleven_v4' }, en: { voice_id: 'eng1', settings: { stability: 0.4 } } } });
    s.write('script.txt', 'Start now');
    assert.equal((await s.el('tts', '--text-file', 'script.txt', '--lang', 'en', '--out', 'vo.mp3')).code, 0);
    assert.match(s.calls[0].path, /\/eng1\//);
    assert.deepEqual(s.calls[0].body, { text: 'Start now', model_id: 'eleven_v4', language_code: 'en', voice_settings: { stability: 0.4 } });
  });

  test('nothing is sent when the request would waste credits', async (t) => {
    const s = await studio(t, speech);
    s.write('script.txt', 'hello');
    s.write('long.txt', 'a'.repeat(10_001));
    s.write('done.mp3', 'x');
    const base = ['--voice', 'v1', '--lang', 'en'];
    const cases = [
      [['tts', '--text-file', 'script.txt', ...base, '--out', 'done.mp3'], /already exists/],
      [['tts', '--text-file', 'long.txt', ...base, '--out', 'a.mp3'], /over the 10000 limit/],
      [['tts', '--text-file', 'script.txt', ...base, '--out', 'a.wav'], /must end in \.mp3/],
      [['tts', '--text-file', 'script.txt', '--lang', 'en', '--out', 'a.mp3'], /No en voice/],
      [['music', '--prompt', 'calm', '--bpm', '120', '--ms', '2000', '--out', 'a.mp3'], /between 3000 and 600000/],
      [['sfx', '--prompt', 'whoosh', '--seconds', '31', '--out', 'a.mp3'], /between 0.5 and 30/],
    ];
    for (const [args, message] of cases) {
      const { code, stderr } = await s.el(...args);
      assert.equal(code, 1, args.join(' '));
      assert.match(stderr, message);
    }
    assert.equal(s.calls.length, 0);
  });

  test('--force replaces an existing file', async (t) => {
    const s = await studio(t, speech);
    s.write('script.txt', 'hello');
    s.write('vo.mp3', 'old');
    assert.equal((await s.el('tts', '--text-file', 'script.txt', '--voice', 'v1', '--lang', 'en', '--out', 'vo.mp3', '--force')).code, 0);
    assert.deepEqual(readFileSync(path.join(s.root, 'vo.mp3')), AUDIO);
  });

  test('music puts the BPM in the prompt and stays instrumental', async (t) => {
    const s = await studio(t, () => ({ binary: AUDIO }));
    assert.equal((await s.el('music', '--prompt', 'Warm oud and soft drums.', '--bpm', '120', '--ms', '8000', '--out', 'music.mp3')).code, 0);
    const { path: route, body } = s.calls[0];
    assert.equal(route, '/v1/music');
    assert.match(body.prompt, /^Warm oud and soft drums\. .*120 BPM/);
    assert.deepEqual([body.music_length_ms, body.model_id, body.force_instrumental], [8000, 'music_v2_5', true]);
    assert.ok(s.has('music.mp3'));
  });

  test('sfx sends the length and reports credits', async (t) => {
    const s = await studio(t, () => ({ binary: AUDIO, headers: { 'character-cost': '40' } }));
    const { stdout } = await s.el('sfx', '--prompt', 'soft whoosh', '--seconds', '1.5', '--out', 'fx/whoosh.mp3', '--json');
    assert.equal(JSON.parse(stdout).credits, 40);
    assert.deepEqual(s.calls[0].body, { text: 'soft whoosh', duration_seconds: 1.5, model_id: 'eleven_text_to_sound_v3', loop: false });
  });

  test('dict creates, then updates, and tts sends its locator', async (t) => {
    const rules = [{ string_to_replace: 'HyperFrames', type: 'alias', alias: 'هايبر فريمز' }];
    let version = 0;
    const s = await studio(t, (call) => (call.path.includes('pronunciation') ? { json: { id: 'dict1', version_id: `v${++version}`, version_rules_num: 1 } } : speech(call)), { rules });
    s.write('script.txt', 'مرحبا');
    const tts = () => s.el('tts', '--text-file', 'script.txt', '--voice', 'v1', '--lang', 'ar', '--out', 'vo.mp3', '--force');

    assert.match((await tts()).stderr, /Run: node tools\/elevenlabs\.mjs dict/);
    assert.match((await s.el('dict', '--rules', 'brand/pronunciation.json')).stdout, /created: 1 rules/);
    assert.match((await s.el('dict', '--rules', 'brand/pronunciation.json')).stdout, /updated: 1 rules/);
    assert.equal((await tts()).code, 0);
    assert.deepEqual(s.calls.map((call) => call.path), [
      '/v1/pronunciation-dictionaries/add-from-rules',
      '/v1/pronunciation-dictionaries/dict1/set-rules',
      '/v1/text-to-speech/v1/with-timestamps',
    ]);
    assert.deepEqual(s.calls[2].body.pronunciation_dictionary_locators, [{ pronunciation_dictionary_id: 'dict1', version_id: 'v2' }]);
  });

  test('estimate counts characters without any request', async (t) => {
    const s = await studio(t, () => assert.fail('no request expected'));
    s.write('script.txt', 'اختبار الصوت');
    const { characters, words, lang } = JSON.parse((await s.el('estimate', '--text-file', 'script.txt', '--json')).stdout);
    assert.deepEqual([characters, words, lang], [12, 2, 'ar']);
    assert.equal(s.calls.length, 0);
  });

  test('401, 402 and quota errors are clear and never show the key', async (t) => {
    const cases = [
      [fail(401, 'invalid_api_key', `Invalid key ${KEY}`), /rejected the key/],
      [fail(401, 'missing_permissions'), /lacks a permission/],
      [fail(402, 'insufficient_credits'), /not enough ElevenLabs credits/],
      [fail(401, 'quota_exceeded'), /not enough ElevenLabs credits/],
    ];
    let current;
    const s = await studio(t, () => current);
    for (const [response, message] of cases) {
      current = response;
      const { code, stdout, stderr } = await s.el('check');
      assert.equal(code, 1);
      assert.match(stderr, message);
      assert.ok(!(stdout + stderr).includes(KEY), 'the key was printed');
    }
    assert.equal(s.calls.length, cases.length, 'these errors must not be retried');
  });

  test('429 is retried, then succeeds', async (t) => {
    const s = await studio(t, (_, n) => (n < 3 ? fail(429, 'concurrent_limit_exceeded') : { json: subscription }));
    assert.equal((await s.el('check')).code, 0);
    assert.equal(s.calls.length, 3);
  });

  test('429 gives up after 5 tries, and a daily limit is not retried', async (t) => {
    let code = 'rate_limit_exceeded';
    const s = await studio(t, () => fail(429, code));
    assert.match((await s.el('check')).stderr, /too many requests/);
    assert.equal(s.calls.length, 5);
    code = 'daily_generation_limit_reached';
    assert.equal((await s.el('check')).code, 1);
    assert.equal(s.calls.length, 6);
  });

  test('the key loads from .env, and a missing or unsafe setup is explained', async (t) => {
    const s = await studio(t, () => ({ json: subscription }), { env: { ELEVENLABS_API_KEY: '', ELEVENLABS_BASE_URL: '' } });
    assert.match((await s.el('check')).stderr, /Run: npm run el:key/);
    s.write('.env.txt', 'x');
    assert.match((await s.el('check')).stderr, /hidden extension/);
    s.write('.env', `\uFEFFELEVENLABS_API_KEY=${KEY}\r\nELEVENLABS_BASE_URL=${s.base}\r\n`);
    assert.equal((await s.el('check')).code, 0);
    assert.equal(s.calls[0].key, KEY);
    s.write('.env', `ELEVENLABS_API_KEY=${KEY}\nELEVENLABS_BASE_URL=http://example.com\n`);
    assert.match((await s.el('check')).stderr, /must use https/);
  });

  test('el:key saves the pasted key, tests it and never shows it', async (t) => {
    const s = await studio(t, () => ({ json: subscription }), { env: { ELEVENLABS_API_KEY: '', ELEVENLABS_BASE_URL: '' } });
    s.write('.env.example', `# note\nELEVENLABS_API_KEY=\nELEVENLABS_BASE_URL=${s.base}\n`);
    const paste = (text) => s.run('set-key.mjs', { input: text });

    assert.match((await paste('\n')).stderr, /nothing was saved/);
    assert.match((await paste('too short\n')).stderr, /does not look like an API key/);
    assert.equal(s.has('.env'), false);

    const { code, stdout, stderr } = await paste(`ELEVENLABS_API_KEY="${KEY}"\r\n`);
    assert.equal(code, 0);
    assert.match(stdout, /88,000 left/);
    assert.ok(!(stdout + stderr).includes(KEY), 'the key was printed');
    assert.equal(readFileSync(path.join(s.root, '.env'), 'utf8'), `# note\nELEVENLABS_API_KEY=${KEY}\nELEVENLABS_BASE_URL=${s.base}\n`);
  });

  test('captions CLI turns a tts result into words and a valid SRT', async (t) => {
    const s = await studio(t, speech);
    s.write('script.txt', 'اختبار الصوت');
    await s.el('tts', '--text-file', 'script.txt', '--voice', 'v1', '--lang', 'ar', '--out', 'audio/vo.ar.mp3');
    assert.equal((await s.captions('--alignment', 'audio/vo.ar.alignment.json', '--lang', 'ar', '--out-dir', 'audio')).code, 0);
    assert.deepEqual(s.json('audio', 'words.ar.json').words.map((item) => item.word), ['اختبار', 'الصوت']);
    assert.match((await s.captions('--validate', 'audio/captions.ar.srt')).stdout, /Valid SRT: 1 cues/);
  });
});

describe('captions.mjs', () => {
  const wordsOf = (text) => toWords(align(text)).map((item) => item.word);

  test('Arabic words keep tashkeel and punctuation, and lose invisible marks', () => {
    assert.deepEqual(wordsOf('مَرحبًا، \u200Fبكم في الاستوديو !'), ['مَرحبًا،', 'بكم', 'في', 'الاستوديو!']);
    assert.deepEqual(wordsOf('هل أنت جاهز ؟'), ['هل', 'أنت', 'جاهز؟']);
  });

  test('word times come from the first and last letter', () => {
    assert.deepEqual(toWords(align('ابدأ الآن')), [{ word: 'ابدأ', start: 0, end: 0.4 }, { word: 'الآن', start: 0.5, end: 0.9 }]);
  });

  test('voice tags are dropped, ordinary symbols are kept', () => {
    assert.deepEqual(wordsOf('[laughs] Hi <break time="1s" /> there'), ['Hi', 'there']);
    assert.deepEqual(wordsOf('5 < 10 [2026]'), ['5 <', '10', '[2026]']);
  });

  test('cues break at sentence ends and length limits, without overlap', () => {
    const text = 'جاهز الآن. ابدأ مشروعك الأول معنا اليوم بكل سهولة وسرعة وبدون أي تعقيد';
    const cues = toCues(toWords(align(text)));
    assert.equal(cues[0].text, 'جاهز الآن.');
    assert.ok(cues.every((cue) => cue.text.length <= 38 && cue.text.split(' ').length <= 7));
    assert.equal(cues.map((cue) => cue.text).join(' '), text);
    assert.deepEqual(validateSrt(toSrt(cues, 'ar')), { ok: true, cues: cues.length, errors: [] });
  });

  test('only Arabic lines get RTL marks', () => {
    const cues = [{ start: 0, end: 3661.5, text: 'Motion Studio جاهز' }];
    assert.equal(toSrt(cues, 'ar'), `1\n00:00:00,000 --> 01:01:01,500\n${RLM}Motion Studio جاهز${RLM}\n`);
    assert.ok(!toSrt(cues, 'en').includes(RLM));
  });

  test('damaged input is rejected', () => {
    assert.throws(() => toWords({ characters: [] }), /empty/);
    assert.throws(() => toWords({ characters: ['a'], character_start_times_seconds: [], character_end_times_seconds: [] }), /damaged/);
    assert.equal(validateSrt('1\n00:00:02,000 --> 00:00:01,000\nHi').ok, false);
    assert.equal(validateSrt('').ok, false);
  });
});
