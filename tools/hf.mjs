// Runs the HyperFrames version this project uses. Everything after the name goes to HyperFrames as it is.
import { isMain, runCli } from './lib/common.mjs';
import { hyperframes } from './lib/video.mjs';

if (isMain(import.meta.url)) await runCli(async (argv) => {
  process.exitCode = hyperframes(argv.length ? argv : ['--help'], undefined, { stdio: 'inherit' }).status ?? 1;
});
