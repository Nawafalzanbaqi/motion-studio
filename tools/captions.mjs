// ElevenLabs character timestamps -> words.<lang>.json + captions.<lang>.srt
// Words are never split into letters: that would break Arabic letter joining.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { StudioError, isMain, readJson, readText, runCli, writeFile, writeJson } from './lib/common.mjs';

const BIDI_MARKS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RLM = '\u200F';
const HAS_WORD = /[\p{L}\p{N}]/u;
const CLOSING_PUNCTUATION = /^[.,:;!?…،؛؟۔»”’)\]]+$/u;
const SENTENCE_END = /[.!?…؟۔]["'»”’)\]]*$/u;
const CUE_DEFAULTS = { maxChars: 38, maxWords: 7, maxSeconds: 4, maxGap: 0.7 };
const round = (seconds) => Math.round(seconds * 1000) / 1000;

/** Index of the end of a voice tag ([laughs], <break time="1s"/>) starting at i, or -1 if it is ordinary text. */
function tagEnd(characters, i) {
  const closer = { '[': ']', '<': '>' }[characters[i]];
  if (!closer) return -1;
  const end = characters.indexOf(closer, i + 1);
  if (end < 0) return -1;
  const inside = characters.slice(i + 1, end).join('');
  const isTag = closer === ']' ? /^[a-z][a-z ,'-]*$/i.test(inside) : /^\/?[a-z]/i.test(inside);
  return isTag ? end : -1;
}

/** Character alignment -> [{ word, start, end }]. Punctuation stays with its word; tashkeel is kept. */
export function toWords(alignment) {
  const characters = alignment?.characters ?? [];
  const starts = alignment?.character_start_times_seconds ?? [];
  const ends = alignment?.character_end_times_seconds ?? [];
  if (!characters.length) throw new StudioError('The alignment is empty');
  if (starts.length !== characters.length || ends.length !== characters.length) {
    throw new StudioError('The alignment is damaged: characters and times have different lengths');
  }

  const tokens = [];
  let current = null;
  const flush = () => {
    if (current) tokens.push(current);
    current = null;
  };
  for (let i = 0; i < characters.length; i++) {
    const end = tagEnd(characters, i);
    if (end >= 0) {
      flush();
      i = end;
      continue;
    }
    const character = characters[i].replace(BIDI_MARKS, '');
    if (!character) continue;
    if (/^\s+$/u.test(character)) {
      flush();
      continue;
    }
    current ??= { word: '', start: starts[i], end: ends[i] };
    current.word += character;
    current.end = ends[i];
  }
  flush();

  const words = [];
  let opening = '';
  for (const token of tokens) {
    if (HAS_WORD.test(token.word)) {
      words.push({ word: opening + token.word, start: round(token.start), end: round(Math.max(token.end, token.start + 0.01)) });
      opening = '';
    } else if (words.length) {
      words.at(-1).word += (CLOSING_PUNCTUATION.test(token.word) ? '' : ' ') + token.word;
    } else {
      opening += token.word;
    }
  }
  if (!words.length) throw new StudioError('The alignment contains no words');
  return words;
}

/** Splits words into groups at sentence ends, pauses and length limits. */
export function groupWords(words, options = {}) {
  const { maxChars, maxWords, maxSeconds, maxGap } = { ...CUE_DEFAULTS, ...options };
  const groups = [];
  for (const word of words) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    const startNew = !group
      || SENTENCE_END.test(last.word)
      || word.start - last.end > maxGap
      || group.length >= maxWords
      || [...group.map((item) => item.word), word.word].join(' ').length > maxChars
      || word.end - group[0].start > maxSeconds;
    if (startNew) groups.push([word]);
    else group.push(word);
  }
  return groups;
}

export function toCues(words, options = {}) {
  const groups = groupWords(words, options);
  return groups.map((group, index) => {
    const start = group[0].start;
    const nextStart = groups[index + 1]?.[0].start ?? Infinity;
    const readable = Math.min(start + 0.7, nextStart); // Give very short cues time to be read.
    return { start, end: round(Math.max(group.at(-1).end, readable)), text: group.map((item) => item.word).join(' ') };
  });
}

function timecode(seconds) {
  const ms = Math.round(seconds * 1000);
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

/** Arabic lines carry RTL marks so players place Latin names and end punctuation correctly. */
export function toSrt(cues, lang) {
  const wrap = (text) => (lang === 'ar' ? RLM + text + RLM : text);
  return cues.map((cue, index) => `${index + 1}\n${timecode(cue.start)} --> ${timecode(cue.end)}\n${wrap(cue.text)}\n`).join('\n');
}

export function validateSrt(srt) {
  const errors = [];
  const blocks = srt.replace(/\r\n/g, '\n').trim().split(/\n{2,}/).filter(Boolean);
  if (!blocks.length) errors.push('no cues');
  let previousEnd = 0;
  blocks.forEach((block, index) => {
    const [number, times = '', ...lines] = block.split('\n');
    const at = `cue ${index + 1}`;
    if (number !== String(index + 1)) errors.push(`${at}: wrong number "${number}"`);
    const match = times.match(/^(\d{2}):([0-5]\d):([0-5]\d),(\d{3}) --> (\d{2}):([0-5]\d):([0-5]\d),(\d{3})$/);
    if (!match) return errors.push(`${at}: bad time line "${times}"`);
    const [h1, m1, s1, ms1, h2, m2, s2, ms2] = match.slice(1).map(Number);
    const start = (h1 * 60 + m1) * 60_000 + s1 * 1000 + ms1;
    const end = (h2 * 60 + m2) * 60_000 + s2 * 1000 + ms2;
    if (end <= start) errors.push(`${at}: ends before it starts`);
    if (start < previousEnd) errors.push(`${at}: overlaps the previous cue`);
    if (!lines.join('').replace(BIDI_MARKS, '').trim()) errors.push(`${at}: no text`);
    previousEnd = end;
  });
  return { ok: errors.length === 0, cues: blocks.length, errors };
}

const LATIN = /^[^\p{L}]*\p{Script=Latin}/u;
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Groups for captions in the picture: every sentence is cut where it reads best. Breaks after a comma are preferred,
 * breaks after a short word ("for", "في") or inside a Latin name are avoided.
 */
export function readableGroups(words, lang, { maxChars = 30, maxWords = 5, maxSeconds = 3 } = {}) {
  const sentences = groupWords(words, { maxChars: Infinity, maxWords: Infinity, maxSeconds: Infinity });
  return sentences.flatMap((sentence) => {
    const best = [{ cost: 0, from: 0 }]; // best[n]: cheapest way to cut the first n words
    for (let end = 1; end <= sentence.length; end++) {
      best[end] = { cost: Infinity, from: end - 1 };
      for (let from = end - 1; from >= Math.max(0, end - maxWords); from--) {
        const group = sentence.slice(from, end);
        const length = group.map((item) => item.word).join(' ').length;
        if (group.length > 1 && (length > maxChars || group.at(-1).end - group[0].start > maxSeconds)) break;
        let cost = best[from].cost + 1 + (1 - Math.min(length, maxChars) / maxChars) ** 2;
        if (end < sentence.length) {
          const last = group.at(-1).word;
          if (/[,،;؛:]$/.test(last)) cost -= 0.6;
          else if ([...last].length <= 3) cost += 0.5;
          if (lang === 'ar' && LATIN.test(last) && LATIN.test(sentence[end].word)) cost += 2;
        }
        if (cost < best[end].cost) best[end] = { cost, from };
      }
    }
    const groups = [];
    for (let end = sentence.length; end > 0; end = best[end].from) groups.unshift(sentence.slice(best[end].from, end));
    return groups;
  });
}

/**
 * Puts the words into the caption component: short blocks, one at a time, every word with the second it is spoken.
 * Latin names inside Arabic lines are joined with &nbsp; so a line break never splits them (docs/rules-ar.md).
 */
export function fillCaptions(template, words, lang, total) {
  const groups = readableGroups(words, lang);
  const blocks = groups.map((group, i) => {
    const start = group[0].start;
    const limit = groups[i + 1]?.[0].start ?? total;
    const end = Math.min(limit, Math.max(group.at(-1).end + 0.3, start + 0.7));
    const spans = group.map((item, n) => {
      const joined = lang === 'ar' && n > 0 && LATIN.test(item.word) && LATIN.test(group[n - 1].word);
      return `${n === 0 ? '' : joined ? '&nbsp;' : ' '}<span data-at="${round(item.start)}">${escape(item.word)}</span>`;
    }).join('');
    return `    <div id="cap-${lang}-${i + 1}" class="clip cap-group" data-start="${round(start)}" data-duration="${round(end - start)}" data-track-index="0"><span class="cap-line">${spans}</span></div>`;
  });
  const marked = /(<!-- groups:start[^>]*-->\n)[\s\S]*?(\n\s*<!-- groups:end -->)/;
  if (!marked.test(template)) throw new StudioError('The caption component has no groups:start and groups:end marks');
  return template.replace(marked, (_, open, close) => open + blocks.join('\n') + close);
}

const HELP = `Usage: node tools/captions.mjs --alignment <file.alignment.json> --lang ar|en --out-dir <folder> [--max-chars 38] [--max-words 7] [--json]
       node tools/captions.mjs --validate <file.srt>

Writes words.<lang>.json and captions.<lang>.srt. Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const string = { type: 'string' };
  const { values } = parseArgs({
    args: argv,
    options: {
      alignment: string, lang: string, 'out-dir': string, 'max-chars': string, 'max-words': string, validate: string,
      json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !argv.length) return console.log(HELP);
  if (values.validate) {
    const report = validateSrt(readText(path.resolve(values.validate)));
    if (!report.ok) throw new StudioError(`Invalid SRT: ${report.errors.join('; ')}`);
    return console.log(values.json ? JSON.stringify(report) : `Valid SRT: ${report.cues} cues`);
  }
  if (!values.alignment || !values.lang || !values['out-dir']) throw new StudioError('Needs --alignment, --lang and --out-dir. Run with --help');
  const limit = (name) => {
    if (values[name] === undefined) return undefined;
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < 1) throw new StudioError(`--${name} must be a whole number above 0`);
    return value;
  };

  const source = readJson(path.resolve(values.alignment));
  const words = toWords(source.alignment ?? source.normalized_alignment ?? source);
  const limits = { maxChars: limit('max-chars') ?? CUE_DEFAULTS.maxChars, maxWords: limit('max-words') ?? CUE_DEFAULTS.maxWords };
  const cues = toCues(words, limits);
  const srt = toSrt(cues, values.lang);
  const report = validateSrt(srt);
  if (!report.ok) throw new StudioError(`Generated captions are invalid: ${report.errors.join('; ')}`);

  const folder = path.resolve(values['out-dir']);
  const files = { words: path.join(folder, `words.${values.lang}.json`), captions: path.join(folder, `captions.${values.lang}.srt`) };
  writeJson(files.words, { lang: values.lang, duration: words.at(-1).end, words });
  writeFile(files.captions, srt);
  const result = { ...files, word_count: words.length, cue_count: cues.length };
  console.log(values.json ? JSON.stringify(result, null, 2) : `Saved ${files.words}\n      ${files.captions}\n${words.length} words, ${cues.length} cues`);
}

if (isMain(import.meta.url)) await runCli(main);
