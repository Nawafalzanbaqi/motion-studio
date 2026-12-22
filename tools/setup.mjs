// The first run on a PC, and after an update. Safe to run again: it only adds what is missing.
import { main as connect } from './connect.mjs';
import { checkup, report } from './doctor.mjs';
import { StudioError, isMain, projectRoot, runCli } from './lib/common.mjs';
import { cli, hyperframes, hyperframesJson } from './lib/video.mjs';
import { ensureWorkspace } from './lib/workspace.mjs';
import { main as theme } from './theme.mjs';

const HELP = `Usage: npm run setup [-- files]

  all     Own files, HyperFrames and its skills, accounts, then a check of the PC (the default)
  files   Only the own files and HyperFrames. "npm run update" does this by itself

The HyperFrames skills go to your user folder (.claude/skills), because HyperFrames keeps them there for every project.
Exit code: 0 ok, 1 failed.`;

export async function main(argv) {
  const args = cli(argv.length ? argv : ['all'], HELP);
  if (!args) return;
  const root = projectRoot();
  const made = ensureWorkspace(root);
  await theme([]);
  console.log(made.length ? `Made your own files: ${made.join(', ')}` : 'Your own files are there');
  console.log('Getting HyperFrames. The first time takes a few minutes...');
  const { status, stdout } = hyperframes(['--version'], 10 * 60_000);
  if (status !== 0) throw new StudioError('HyperFrames could not be downloaded. Check the internet connection, then run it again');
  console.log(`HyperFrames ${stdout.trim().split('\n').at(-1)}`);
  if (args.positionals[0] === 'files') return;

  if (hyperframesJson(['skills', 'check'], 60_000).summary.coreMissing) hyperframes(['skills', 'update'], undefined, { stdio: 'inherit' });
  hyperframes(['browser', 'ensure'], undefined, { stdio: 'inherit' });
  try {
    await connect(['all']);
  } catch (error) { // an account can wait, the rest of the check is still useful
    if (!(error instanceof StudioError)) throw error;
    console.log(error.message);
  }
  console.log(`\n${report(await checkup(root))}\n\nNext: open this folder in Claude Code and type /new-video. The dashboard: npm run dashboard`);
}

if (isMain(import.meta.url)) await runCli(main);
