// Beat grid from the BPM, how far the cuts are from it, and a cross-check with "hyperframes beats".
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, runCli } from './lib/common.mjs';
import { FPS, LANGUAGES, cli, hyperframesJson, oneOf, video } from './lib/video.mjs';

/** Every beat is computed from its own number, so rounding to frames never adds up. */
export function beatGrid(bpm, seconds, fps = FPS) {
  if (!(bpm >= 20 && bpm <= 300)) throw new StudioError('--bpm must be between 20 and 300');
  if (!(seconds > 0)) throw new StudioError('--seconds must be above 0');
  const beats = [];
  for (let i = 0; (i * 60) / bpm < seconds; i++) {
    const frame = Math.round((i * 60 * fps) / bpm);
    beats.push({ beat: i + 1, bar: Math.floor(i / 4) + 1, frame, time: Math.round((frame / fps) * 1000) / 1000, strong: i % 4 === 0 });
  }
  return beats;
}

export function cutDistances(cuts, beats) {
  return cuts.map((time) => {
    const nearest = beats.reduce((best, beat) => (Math.abs(beat.time - time) < Math.abs(best.time - time) ? beat : best));
    return { cut: time, beat: nearest.time, off_by: Math.round((time - nearest.time) * 1000) / 1000, strong: nearest.strong };
  });
}

/** Detected tempo may be half or double the asked one: that still fits the grid. */
export const sameTempo = (asked, found) => [0.5, 1, 2].some((factor) => Math.abs(found * factor - asked) <= asked * 0.03);

const HELP = `Usage: node tools/beats.mjs --bpm <n> --seconds <n> [--audio <file>] [--json]
       node tools/beats.mjs <slug> [--lang ar|en] [--json]

With a slug: takes BPM and scene times from the storyboard, shows how far each cut is from a beat,
and checks the real tempo of audio/music.mp3. Exit code: 0 ok, 1 the music has another tempo.`;

export async function main(argv) {
  const args = cli(argv, HELP, { bpm: 'string', seconds: 'string', audio: 'string', lang: 'string' });
  if (!args) return;
  const { values, positionals: [slug] } = args;
  let bpm = Number(values.bpm);
  let seconds = Number(values.seconds);
  let { audio } = values;
  let cuts = [];
  if (slug) {
    const v = video(slug);
    const sb = v.storyboard();
    if (!sb.music) throw new StudioError('This video has no music');
    const lang = oneOf(values.lang ?? sb.master.lang, LANGUAGES, '--lang');
    if (!sb.timing?.[lang]) throw new StudioError(`No ${lang} timing yet`);
    bpm = sb.music.bpm;
    seconds = sb.timing[lang].total;
    cuts = Object.values(sb.timing[lang].scenes).map((scene) => scene.start).slice(1);
    if (fs.existsSync(v.at('audio', 'music.mp3'))) audio ??= v.at('audio', 'music.mp3');
  }
  const beats = beatGrid(bpm, seconds);
  const result = { bpm, seconds, beats, cuts: cutDistances(cuts, beats), music: null };
  if (audio) {
    const found = hyperframesJson(['beats', path.resolve(audio)]);
    result.music = { bpm: found.bpm, first_beat: found.beatTimes?.[0] ?? null, matches: sameTempo(bpm, found.bpm) };
  }
  args.print(result, [
    `${beats.length} beats at ${bpm} BPM in ${seconds} s. Bars start at: ${beats.filter((b) => b.strong).map((b) => b.time).join(', ')}`,
    ...result.cuts.map((cut) => `  cut ${cut.cut} s: ${cut.off_by === 0 ? 'on' : `${Math.abs(cut.off_by)} s ${cut.off_by > 0 ? 'after' : 'before'}`} the beat at ${cut.beat}`),
    ...(result.music ? [`Music: ${result.music.bpm} BPM, ${result.music.matches ? 'as asked' : 'NOT the asked tempo'}`] : []),
  ].join('\n'));
  if (result.music && !result.music.matches) process.exitCode = 1;
}

if (isMain(import.meta.url)) await runCli(main);
