# Open items

Your own list of work that was put off. It stays on this PC. Remove a line when it is done.

## First steps
- [ ] Accounts: `npm run connect` signs in to Claude and ElevenLabs.
- [ ] Voices: `npm run el:voices` lists them. Pick one Arabic and one English voice -> `brand/voices.json`.
- [ ] Colours and logo in `brand/tokens.json` and `brand/logo/`, then `npm run theme`. Set `status` to `approved` when they are final.
- [ ] Arabic font. IBM Plex Sans Arabic is the plan, but its files are not in the project: a Windows font stands in for it. Put the files in `brand/fonts/`, list them in `fonts.ar.files`, then `npm run theme`.
- [ ] Optional: `npm run allow` lets Claude use the studio's commands without asking each time.
