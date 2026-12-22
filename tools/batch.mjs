// One video per product row of a CSV file: name, features, image, price, cta.
import fs from 'node:fs';
import path from 'node:path';
import { StudioError, isMain, projectRoot, readText, runCli, writeFile } from './lib/common.mjs';
import { checkSlug, cli } from './lib/video.mjs';
import { createVideo } from './state.mjs';

const REQUIRED = ['name', 'features', 'image', 'price', 'cta'];
const OPTIONAL = ['slug', 'audience', 'platforms'];

/** CSV with quotes, line breaks inside quotes, and , or ; or tab between columns (Excel uses ; in many regions). */
export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  const header = source.split('\n', 1)[0];
  const separator = [',', ';', '\t'].reduce((best, c) => (header.split(c).length > header.split(best).length ? c : best));
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') cell += source[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === separator || c === '\n') {
      rows.at(-1).push(cell.trim());
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  if (quoted) throw new StudioError('The CSV has a quote that is never closed');
  rows.at(-1).push(cell.trim());
  const [names, ...body] = rows.filter((row) => row.some(Boolean));
  if (!names) throw new StudioError('The CSV is empty');
  const columns = names.map((name) => name.toLowerCase());
  return body.map((row, i) => {
    if (row.length > columns.length) throw new StudioError(`Row ${i + 2} has more cells than the header. Put text that contains "${separator}" in quotes`);
    return Object.fromEntries(columns.map((name, n) => [name, row[n] ?? '']));
  });
}

const slugFrom = (text) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

export function planBatch(rows, { root = projectRoot(), prefix = 'product', folder = root } = {}) {
  if (!rows.length) throw new StudioError('The CSV has no products');
  const missing = REQUIRED.filter((name) => !(name in rows[0]));
  if (missing.length) throw new StudioError(`Missing columns: ${missing.join(', ')}. Needed: ${REQUIRED.join(', ')}. Optional: ${OPTIONAL.join(', ')}`);
  const used = new Set();
  const problems = [];
  const plan = rows.map((row, i) => {
    const at = `Row ${i + 2}`;
    for (const name of ['name', 'features', 'cta']) if (!row[name]) problems.push(`${at}: ${name} is empty`);
    // Arabic names have no Latin letters, so they get a number instead.
    const slug = checkSlug(row.slug || slugFrom(row.name) || `${prefix}-${i + 1}`);
    if (used.has(slug)) problems.push(`${at}: the name "${slug}" is used twice. Add a slug column`);
    if (fs.existsSync(path.join(root, 'videos', slug))) problems.push(`${at}: the video "${slug}" already exists`);
    used.add(slug);
    const isLink = /^https?:/i.test(row.image);
    const image = row.image && !isLink ? path.resolve(folder, row.image) : null;
    if (image && !fs.existsSync(image)) problems.push(`${at}: picture not found: ${row.image}`);
    return { slug, row, image, link: isLink ? row.image : null };
  });
  if (problems.length) throw new StudioError(problems.join('\n'));
  return plan;
}

function brief({ row, image, link }, state) {
  const sections = {
    Goal: `Sell ${row.name}.`,
    Audience: row.audience || 'People who are likely to buy this product.',
    'Key message': `${row.name}: ${row.features}`,
    CTA: row.cta,
    Duration: `${state.duration_seconds} s`,
    Languages: state.languages.join(', '),
    Aspects: state.aspects.join(', '),
    Platforms: row.platforms || 'Instagram Reels, TikTok, YouTube',
  };
  const picture = image ? `assets/product${path.extname(image).toLowerCase()}` : link ? `not downloaded yet: ${link}` : 'none, ask the producer';
  return `# ${row.name}\n\nType: ${state.preset}\n\n${Object.entries(sections).map(([name, value]) => `## ${name}\n${value}\n`).join('\n')}\n## Notes\n- Features: ${row.features}\n- Price: ${row.price || 'do not mention a price'}\n- Product picture: ${picture}\n`;
}

const HELP = `Usage: node tools/batch.mjs <file.csv> [--preset product] [--duration <s>] [--languages ar,en] [--aspects 9x16,16x9] [--dry-run] [--json]

Columns: ${REQUIRED.join(', ')}. Optional: ${OPTIONAL.join(', ')}. One video per row, with its brief filled in.
Nothing is created when any row has a problem. Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv, HELP, { preset: 'string', duration: 'string', languages: 'string', aspects: 'string', 'dry-run': 'boolean' });
  if (!args) return;
  const { values, positionals: [file] } = args;
  const csv = path.resolve(file);
  const plan = planBatch(parseCsv(readText(csv)), { folder: path.dirname(csv) });
  const videos = plan.map((item) => {
    if (!values['dry-run']) {
      const state = createVideo({ slug: item.slug, title: item.row.name, preset: values.preset ?? 'product', duration: values.duration, languages: values.languages, aspects: values.aspects });
      const dir = path.join(projectRoot(), 'videos', item.slug);
      if (item.image) fs.copyFileSync(item.image, path.join(dir, 'assets', `product${path.extname(item.image).toLowerCase()}`));
      writeFile(path.join(dir, 'brief.md'), brief(item, state));
    }
    return { slug: item.slug, name: item.row.name, picture: item.image ? 'copied' : item.link ? 'link only' : 'missing' };
  });
  args.print({ created: !values['dry-run'], videos }, `${values['dry-run'] ? 'Would create' : 'Created'} ${videos.length} videos:\n${videos.map((item) => `  ${item.slug}: ${item.name} (picture: ${item.picture})`).join('\n')}`);
}

if (isMain(import.meta.url)) await runCli(main);
