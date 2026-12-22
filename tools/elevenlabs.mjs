// ElevenLabs audio CLI. Loads the key from .env itself and never prints it.
// Endpoints checked against https://api.elevenlabs.io/openapi.json on 2026-12-22.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, parseEnv } from 'node:util';
import { StudioError, isMain, projectRoot, readJson, readText, runCli, writeFile, writeJson } from './lib/common.mjs';

const DEFAULTS = {
  models: { tts: 'eleven_multilingual_v2', music: 'music_v2_5', sfx: 'eleven_text_to_sound_v3' },
  output_format: 'mp3_44100_128',
};
const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 300_000;

// From the ElevenLabs models page. Unknown models are not limited here; the API decides.
const TTS_CHAR_LIMITS = {
  eleven_v4: 100_000,
  eleven_v3: 5_000,
  eleven_multilingual_v2: 10_000,
  eleven_flash_v2_5: 40_000,
  eleven_flash_v2: 30_000,
};
const HALF_PRICE_MODELS = new Set(['eleven_v4_turbo', 'eleven_v3_conversational', 'eleven_flash_v2_5', 'eleven_flash_v2']);
const PHONEME_MODELS = new Set(['eleven_v4', 'eleven_v4_turbo', 'eleven_v3', 'eleven_flash_v2']);
const WORDS_PER_SECOND = { ar: 2.3, en: 2.5 };

const paths = () => {
  const root = projectRoot();
  return {
    env: path.join(root, '.env'),
    credits: path.join(root, '.studio', 'credits.json'),
    voices: path.join(root, '.studio', 'voices.json'),
    voiceConfig: path.join(root, 'brand', 'voices.json'),
    pronunciation: path.join(root, 'brand', 'pronunciation.json'),
  };
};
const lockFileFor = (rulesFile) => rulesFile.replace(/\.json$/i, '') + '.lock.json';

// ---------- HTTP ----------

function credentials() {
  const { env } = paths();
  const fromFile = existsSync(env) ? parseEnv(readText(env)) : {};
  const get = (name) => (process.env[name] || fromFile[name] || '').trim();

  const key = get('ELEVENLABS_API_KEY');
  if (!key) {
    if (!existsSync(env) && existsSync(`${env}.txt`)) {
      throw new StudioError('Found .env.txt, not .env. Windows added a hidden extension: rename the file to .env');
    }
    throw new StudioError('No ElevenLabs key. Run: npm run el:key');
  }
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new StudioError('ELEVENLABS_API_KEY contains a space or an unexpected character. Paste it again in .env');
  }

  let base;
  try {
    base = new URL(get('ELEVENLABS_BASE_URL') || 'https://api.elevenlabs.io');
  } catch {
    throw new StudioError('ELEVENLABS_BASE_URL is not a valid URL');
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.protocol !== 'https:' && !isLocal) {
    throw new StudioError('ELEVENLABS_BASE_URL must use https, so the key is never sent unencrypted');
  }
  return { key, base };
}

async function describeFailure(response, key) {
  const raw = await response.text().catch(() => '');
  let detail = {};
  try {
    detail = JSON.parse(raw).detail ?? {};
  } catch { /* not JSON: use the status alone */ }
  if (Array.isArray(detail)) detail = { message: detail.map((d) => `${(d.loc || []).join('.')}: ${d.msg}`).join('; ') };
  if (typeof detail === 'string') detail = { message: detail };

  const code = detail.code || detail.status || '';
  const said = [detail.message, detail.data?.prompt_suggestion && `Suggested prompt: ${detail.data.prompt_suggestion}`]
    .filter(Boolean).join(' ').replaceAll(key, '[key hidden]').slice(0, 600);
  const withDetail = (text) => (said ? `${text} (ElevenLabs: ${said})` : text);

  // Older responses report an empty balance as 401 quota_exceeded.
  if (response.status === 402 || code === 'quota_exceeded') {
    return { message: withDetail('402: not enough ElevenLabs credits, or the plan does not include this feature. Run: npm run el:check') };
  }
  if (response.status === 401) {
    return { message: withDetail(code === 'missing_permissions'
      ? '401: the key works but lacks a permission. Edit the key at elevenlabs.io > Developers > API Keys'
      : '401: ElevenLabs rejected the key. Check ELEVENLABS_API_KEY in .env') };
  }
  if (response.status === 429) {
    return {
      message: withDetail('429: too many requests to ElevenLabs. Wait a minute and try again'),
      retry: code !== 'daily_generation_limit_reached',
    };
  }
  return { message: withDetail(`ElevenLabs returned ${response.status}${code ? ` ${code}` : ''}`), status: response.status };
}

function retryDelay(response, attempt) {
  const asked = Number(response.headers.get('retry-after'));
  if (asked > 0) return Math.min(asked, 60) * 1000;
  const base = Number(process.env.EL_RETRY_BASE_MS) || 1000;
  return base * 2 ** (attempt - 1) * (1 + Math.random() * 0.25);
}

/** Only 429 is retried: repeating any other failed generation could charge twice. */
async function request(method, route, { query = {}, body, binary = false } = {}) {
  const { key, base } = credentials();
  const url = new URL(base.pathname.replace(/\/$/, '') + route, base);
  for (const [name, value] of Object.entries(query)) if (value != null) url.searchParams.set(name, value);

  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: { 'xi-api-key': key, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new StudioError(`Could not reach ElevenLabs at ${base.host}: ${error.cause?.code || error.name}`);
    }
    if (response.ok) {
      const cost = Number(response.headers.get('character-cost'));
      return {
        data: binary ? Buffer.from(await response.arrayBuffer()) : await response.json(),
        credits: cost > 0 ? cost : null,
      };
    }
    const failure = await describeFailure(response, key);
    if (failure.retry && attempt < MAX_ATTEMPTS) {
      await sleep(retryDelay(response, attempt));
      continue;
    }
    throw Object.assign(new StudioError(failure.message), { status: failure.status });
  }
}

// ---------- Validation ----------

function voiceConfig() {
  const config = readJson(paths().voiceConfig, {});
  return { ...DEFAULTS, ...config, models: { ...DEFAULTS.models, ...config.models } };
}

function need(values, ...names) {
  const missing = names.filter((name) => values[name] === undefined || values[name] === '');
  if (missing.length) throw new StudioError(`Missing ${missing.map((name) => `--${name}`).join(', ')}`);
}

function numberIn(values, name, min, max) {
  const value = Number(values[name]);
  if (!Number.isFinite(value) || value < min || value > max) throw new StudioError(`--${name} must be between ${min} and ${max}`);
  return value;
}

/** Everything that can fail on disk is checked before a paid call. */
function prepareOutput(values, format) {
  const extension = `.${format.split('_')[0]}`;
  const out = path.resolve(values.out);
  if (path.extname(out).toLowerCase() !== extension) throw new StudioError(`--out must end in ${extension} for format ${format}`);
  if (existsSync(out) && !values.force) {
    throw new StudioError(`${values.out} already exists. Add --force to generate it again (this uses credits)`);
  }
  mkdirSync(path.dirname(out), { recursive: true });
  return out;
}

function readScript(file) {
  const text = readText(path.resolve(file)).trim();
  if (!text) throw new StudioError(`${file} is empty`);
  return text;
}

const rulesHash = (rules) => createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0, 16);

/** The dictionary passed to every TTS call, or [] when there are no rules. */
function dictionaryLocators() {
  const file = paths().pronunciation;
  const { rules = [] } = readJson(file, {});
  if (!rules.length) return [];
  const lock = readJson(lockFileFor(file), null);
  if (!lock || lock.rules_hash !== rulesHash(rules)) {
    throw new StudioError('brand/pronunciation.json changed since it was uploaded. Run: node tools/elevenlabs.mjs dict --rules brand/pronunciation.json');
  }
  return [{ pronunciation_dictionary_id: lock.pronunciation_dictionary_id, version_id: lock.version_id }];
}

// ---------- Commands ----------

async function check() {
  const { data } = await request('GET', '/v1/user/subscription');
  const credits = {
    plan: data.tier,
    status: data.status,
    used: data.character_count,
    limit: data.character_limit,
    remaining: Math.max(0, data.character_limit - data.character_count),
    resets_at: data.next_character_count_reset_unix ? new Date(data.next_character_count_reset_unix * 1000).toISOString() : null,
    checked_at: new Date().toISOString(),
  };
  writeJson(paths().credits, credits);
  const n = (value) => value.toLocaleString('en-US');
  return {
    data: credits,
    text: [
      `Plan:      ${credits.plan} (${credits.status})`,
      `Credits:   ${n(credits.remaining)} left of ${n(credits.limit)} (${n(credits.used)} used)`,
      `Resets:    ${credits.resets_at?.slice(0, 10) ?? 'unknown'}`,
    ].join('\n'),
  };
}

const LANGUAGE_NAMES = { arabic: 'ar', english: 'en' };
const languageCode = (value) => {
  const name = String(value || '').toLowerCase();
  return LANGUAGE_NAMES[name] || name.split('-')[0];
};

async function voices(values) {
  const found = [];
  let token;
  do {
    const { data } = await request('GET', '/v2/voices', {
      query: { page_size: 100, include_total_count: false, next_page_token: token },
    });
    found.push(...data.voices);
    token = data.has_more ? data.next_page_token : null;
  } while (token);

  const all = [...new Map(found.map((voice) => [voice.voice_id, voice])).values()].map((voice) => ({
    id: voice.voice_id,
    name: voice.name,
    category: voice.category,
    language: languageCode(voice.labels?.language),
    verified_languages: [...new Set((voice.verified_languages || []).map((entry) => languageCode(entry.language)))],
    accent: voice.labels?.accent || null,
    gender: voice.labels?.gender || null,
    age: voice.labels?.age || null,
    use_case: voice.labels?.use_case || null,
    description: voice.description || null,
    preview_url: voice.preview_url || null,
  }));
  writeJson(paths().voices, { checked_at: new Date().toISOString(), voices: all });

  const speaks = (voice, lang) => voice.language === lang || voice.verified_languages.includes(lang);
  const shown = values.lang ? all.filter((voice) => speaks(voice, values.lang)) : all;
  const count = (lang) => all.filter((voice) => speaks(voice, lang)).length;
  const row = (voice) => [
    voice.id.padEnd(22),
    voice.name.slice(0, 34).padEnd(34),
    `native:${voice.language || '?'}`.padEnd(11),
    `ar:${speaks(voice, 'ar') ? 'yes' : '-'}`.padEnd(7),
    [voice.gender, voice.age, voice.accent, voice.use_case].filter(Boolean).join(', '),
  ].join(' ');
  return {
    data: { total: all.length, arabic: count('ar'), english: count('en'), voices: shown },
    text: [...shown.map(row), '', `${all.length} voices. Arabic: ${count('ar')}, English: ${count('en')}. Saved to .studio/voices.json`].join('\n'),
  };
}

async function tts(values) {
  need(values, 'text-file', 'lang', 'out');
  const config = voiceConfig();
  const own = config[values.lang] || {};
  const model = values.model || own.model || config.models.tts;
  const voice = values.voice || own.voice_id;
  if (!voice) throw new StudioError(`No ${values.lang} voice. Pass --voice or set "${values.lang}".voice_id in brand/voices.json`);
  if (!/^[A-Za-z0-9]+$/.test(voice)) throw new StudioError('--voice must be a voice ID, not a name. List them with: npm run el:voices');

  const text = readScript(values['text-file']);
  const characters = [...text].length;
  const limit = TTS_CHAR_LIMITS[model];
  if (limit && characters > limit) throw new StudioError(`${characters} characters is over the ${limit} limit of ${model}. Split the script`);

  const locators = dictionaryLocators();
  const out = prepareOutput(values, config.output_format);
  const { data, credits } = await request('POST', `/v1/text-to-speech/${voice}/with-timestamps`, {
    query: { output_format: config.output_format },
    body: {
      text,
      model_id: model,
      // multilingual_v2 does not support language_code.
      ...(!/multilingual_v2/.test(model) && { language_code: values.lang }),
      ...(own.settings && Object.keys(own.settings).length && { voice_settings: own.settings }),
      ...(locators.length && { pronunciation_dictionary_locators: locators }),
    },
  });

  // Save what was paid for before judging it.
  writeFile(out, Buffer.from(data.audio_base64, 'base64'));
  const alignmentFile = out.replace(/\.[^.]+$/, '.alignment.json');
  writeJson(alignmentFile, {
    lang: values.lang, voice_id: voice, model_id: model, text,
    alignment: data.alignment ?? null,
    normalized_alignment: data.normalized_alignment ?? null,
  });
  if (!data.alignment?.characters?.length) throw new StudioError(`Audio saved to ${values.out}, but ElevenLabs returned no timestamps`);
  const result = { audio: out, alignment: alignmentFile, characters, credits, model, voice_id: voice };
  return { data: result, text: `Saved ${out}\n      ${alignmentFile}\n${characters} characters, credits: ${credits ?? 'not reported'}` };
}

async function music(values) {
  need(values, 'prompt', 'bpm', 'ms', 'out');
  const config = voiceConfig();
  const bpm = numberIn(values, 'bpm', 40, 220);
  const ms = Math.round(numberIn(values, 'ms', 3_000, 600_000));
  const out = prepareOutput(values, config.output_format);
  // The API has no tempo field, so BPM goes in the prompt. Verify it with `hyperframes beats`.
  const prompt = `${values.prompt.trim().replace(/[.\s]+$/, '')}. Steady tempo of exactly ${bpm} BPM from start to end.`;
  const { data, credits } = await request('POST', '/v1/music', {
    query: { output_format: config.output_format },
    body: { prompt, music_length_ms: ms, model_id: config.models.music, force_instrumental: !values.vocals },
    binary: true,
  });
  writeFile(out, data);
  const result = { audio: out, bpm, music_length_ms: ms, credits, model: config.models.music };
  return { data: result, text: `Saved ${out}\n${ms / 1000}s at ${bpm} BPM, credits: ${credits ?? 'not reported'}` };
}

async function sfx(values) {
  need(values, 'prompt', 'seconds', 'out');
  const config = voiceConfig();
  const seconds = numberIn(values, 'seconds', 0.5, 30);
  const out = prepareOutput(values, config.output_format);
  const { data, credits } = await request('POST', '/v1/sound-generation', {
    query: { output_format: config.output_format },
    body: { text: values.prompt, duration_seconds: seconds, model_id: config.models.sfx, loop: Boolean(values.loop) },
    binary: true,
  });
  writeFile(out, data);
  const result = { audio: out, seconds, credits, model: config.models.sfx };
  return { data: result, text: `Saved ${out}\n${seconds}s, credits: ${credits ?? 'not reported'}` };
}

async function dict(values) {
  need(values, 'rules');
  const file = path.resolve(values.rules);
  const { name = 'motion-studio', rules = [] } = readJson(file);
  if (!rules.length) return { data: { rules: 0 }, text: 'No pronunciation rules yet, nothing to upload' };
  rules.forEach((rule, index) => {
    const complete = rule.string_to_replace && ((rule.type === 'alias' && rule.alias) || (rule.type === 'phoneme' && rule.phoneme && rule.alphabet));
    if (!complete) throw new StudioError(`Rule ${index + 1} is incomplete. Use {string_to_replace, type: "alias", alias} or {string_to_replace, type: "phoneme", phoneme, alphabet}`);
  });

  const lockFile = lockFileFor(file);
  const lock = readJson(lockFile, null);
  const create = async () => (await request('POST', '/v1/pronunciation-dictionaries/add-from-rules', { body: { name, rules } })).data;
  let saved;
  let action = 'updated';
  if (lock?.pronunciation_dictionary_id) {
    try {
      saved = (await request('POST', `/v1/pronunciation-dictionaries/${encodeURIComponent(lock.pronunciation_dictionary_id)}/set-rules`, { body: { rules } })).data;
    } catch (error) {
      if (error.status !== 404) throw error; // Deleted on the website: create it again.
    }
  }
  if (!saved) {
    saved = await create();
    action = 'created';
  }
  const locator = { pronunciation_dictionary_id: saved.id, version_id: saved.version_id };
  writeJson(lockFile, { ...locator, rules_hash: rulesHash(rules) });

  const model = voiceConfig().models.tts;
  const skipped = rules.some((rule) => rule.type === 'phoneme') && !PHONEME_MODELS.has(model);
  return {
    data: { action, rules: rules.length, ...locator, phonemes_ignored_by_model: skipped },
    text: `Dictionary ${action}: ${rules.length} rules${skipped ? `\nWarning: ${model} ignores phoneme rules. Use alias rules instead` : ''}`,
  };
}

async function estimate(values) {
  need(values, 'text-file');
  const text = readScript(values['text-file']);
  const lang = values.lang || (/\p{Script=Arabic}/u.test(text) ? 'ar' : 'en');
  const config = voiceConfig();
  const model = values.model || config[lang]?.model || config.models.tts;
  const characters = [...text].length;
  const words = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  const credits = Math.ceil(characters * (HALF_PRICE_MODELS.has(model) ? 0.5 : 1));
  const seconds = Math.round((words / (WORDS_PER_SECOND[lang] ?? 2.4)) * 10) / 10;
  const remaining = readJson(paths().credits, {}).remaining ?? null;
  const data = { characters, words, estimated_credits: credits, estimated_seconds: seconds, model, lang, remaining_credits: remaining };
  return {
    data,
    text: `${characters} characters, ${words} words, about ${credits} credits and ${seconds}s (${model})`
      + (remaining === null ? '' : `\n${remaining} credits left at the last check${credits > remaining ? ': NOT ENOUGH' : ''}`),
  };
}

// ---------- CLI ----------

const string = { type: 'string' };
const flag = { type: 'boolean' };
const COMMANDS = {
  check: { run: check, options: {}, usage: 'check', about: 'Plan and remaining credits -> .studio/credits.json' },
  voices: { run: voices, options: { lang: string }, usage: 'voices [--lang ar|en]', about: 'List voices -> .studio/voices.json' },
  estimate: { run: estimate, options: { 'text-file': string, lang: string, model: string }, usage: 'estimate --text-file <file> [--lang] [--model]', about: 'Characters, credits and seconds. Free, no network' },
  tts: { run: tts, options: { 'text-file': string, voice: string, lang: string, out: string, model: string, force: flag }, usage: 'tts --text-file <file> --lang ar|en --out <file.mp3> [--voice <id>] [--model] [--force]', about: 'Voiceover + <file>.alignment.json. USES CREDITS' },
  music: { run: music, options: { prompt: string, bpm: string, ms: string, out: string, vocals: flag, force: flag }, usage: 'music --prompt <text> --bpm <n> --ms <3000-600000> --out <file.mp3> [--vocals] [--force]', about: 'Instrumental track. USES CREDITS, paid plans only' },
  sfx: { run: sfx, options: { prompt: string, seconds: string, out: string, loop: flag, force: flag }, usage: 'sfx --prompt <text> --seconds <0.5-30> --out <file.mp3> [--loop] [--force]', about: 'Sound effect. USES CREDITS' },
  dict: { run: dict, options: { rules: string }, usage: 'dict --rules brand/pronunciation.json', about: 'Create or update the pronunciation dictionary used by every tts call' },
};
const HELP = `Usage: node tools/elevenlabs.mjs <command> [options] [--json]

${Object.values(COMMANDS).map((command) => `  ${command.usage}\n      ${command.about}`).join('\n')}

Voices and models come from brand/voices.json. Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const [name, ...args] = argv;
  if (!name || ['help', '--help', '-h'].includes(name)) return console.log(HELP);
  const command = Object.hasOwn(COMMANDS, name) && COMMANDS[name];
  if (!command) throw new StudioError(`Unknown command "${name}". Run with --help`);
  const { values } = parseArgs({ args, options: { ...command.options, json: flag, help: { ...flag, short: 'h' } } });
  if (values.help) return console.log(`Usage: node tools/elevenlabs.mjs ${command.usage}\n\n${command.about}`);
  const { data, text } = await command.run(values);
  console.log(values.json ? JSON.stringify(data, null, 2) : text);
}

if (isMain(import.meta.url)) await runCli(main);
