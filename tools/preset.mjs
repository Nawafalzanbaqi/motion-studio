// Turns a finished video the producer liked into a preset and a reference for future videos.
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, projectRoot, readJson, runCli, writeJson } from './lib/common.mjs';
import { checkSlug, cli, oneOf, video } from './lib/video.mjs';

const round = (value) => Math.round(value * 10) / 10;

export function savePreset(slug, name = slug, root = projectRoot(), now = new Date()) {
  checkSlug(name);
  const v = video(slug, root);
  const state = v.state();
  if (state.status !== 'done') throw new StudioError(`"${slug}" is not finished yet. It is at "${state.stage}"`);
  const presetFile = path.join(root, 'presets', `${name}.json`);
  const reference = path.join(root, 'references', slug);
  if (fs.existsSync(presetFile) || fs.existsSync(reference)) throw new StudioError(`A preset or reference called "${name}" already exists. Choose another --name`);
  const base = v.preset(state);
  const sb = v.storyboard();
  const lengths = Object.values(sb.timing[sb.master.lang].scenes).map((scene) => scene.duration);
  writeJson(presetFile, {
    ...base,
    type: name,
    based_on: state.preset,
    reference: `references/${slug}`,
    lane: state.lane,
    duration_seconds: { ...base.duration_seconds, default: state.duration_seconds },
    pace: { shot_seconds: [round(Math.min(...lengths)), round(Math.max(...lengths))], music_bpm: sb.music?.bpm ?? base.pace.music_bpm },
    structure: sb.scenes.map((scene) => scene.purpose),
    outputs: { ...base.outputs, languages: state.languages, aspects: state.aspects },
  });
  fs.mkdirSync(reference, { recursive: true });
  for (const file of ['brief.md', 'storyboard.json', ...state.languages.map((lang) => `script.${lang}.md`)]) {
    if (fs.existsSync(v.at(file))) fs.copyFileSync(v.at(file), path.join(reference, file));
  }
  const videos = state.outputs.filter((file) => file.endsWith('.mp4')).map((file) => `videos/${slug}/out/${file}`);
  writeJson(path.join(reference, 'reference.json'), { slug, title: state.title, preset: name, saved: now.toISOString().slice(0, 10), videos });
  return { preset: `presets/${name}.json`, reference: `references/${slug}` };
}

const HELP = `Usage: node tools/preset.mjs save <slug> [--name <preset name>] [--json]
       node tools/preset.mjs list [--json]

Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP, { name: 'string' });
  if (!args) return;
  const [command, slug] = args.positionals;
  oneOf(command, ['save', 'list'], 'command');
  if (command === 'save') {
    const result = savePreset(slug, args.values.name);
    return args.print(result, `Saved ${result.preset} and ${result.reference}/`);
  }
  const dir = path.join(projectRoot(), 'presets');
  const presets = fs.readdirSync(dir).filter((file) => file.endsWith('.json')).map((file) => readJson(path.join(dir, file)));
  args.print(presets, presets.map((p) => `${p.type}: ${p.lane} lane, ${p.duration_seconds.min}-${p.duration_seconds.max} s${p.reference ? `, from ${p.reference}` : ''}`).join('\n'));
}

if (isMain(import.meta.url)) await runCli(main);
