# Dashboard

`npm run dashboard` shows the studio live on http://localhost:4317. It reads files, so it uses no tokens. In VS Code: Ctrl+Shift+P, `Simple Browser: Show`, then the address. Stop it with Ctrl+C.

- `npm run dashboard -- --port 4400` for another port, or set `DASHBOARD_PORT`.
- `npm run dashboard -- --demo` shows example data. On a running board: http://localhost:4317/?demo
- The look comes from the approved design, `design/dashboard.html`. That file is a reference only, the board does not use it.

## Where the numbers come from

| On the board | Source |
|---|---|
| Video, stages, approvals, queue | `videos/*/state.json`. The video shown is the newest unfinished one, else the last finished one |
| Agents | `.studio/agents.json`. An agent whose own log is quiet for 15 minutes counts as stopped, because an interrupted agent never reports its end |
| Tokens | `.studio/cost-log.jsonl`: input, output and new cache. Repeated reads from the cache are left out. An agent is counted when it finishes |
| Time left | Rest of the stages × their average time in past videos. Without past videos: `stage_seconds` in the preset, which is a guess. Waiting for the producer is not counted |
| Review frames | Newest folder in `review/frames/`, with the verdicts of `review/report.json`. A frame newer than the report is "checking" |
| First-pass rate | Last 10 reviewed videos: how many needed no fix round |
| Claude | `claude auth status`, asked every 5 minutes. "Connected through the app": the terminal program is not signed in, but Claude Code worked on this project in the last 7 days |
| Update notice | `.studio/update.json`, from GitHub at most every 12 hours. See `tools/update.mjs` |
| Credits | `.studio/credits.json`, asked again at most every 5 minutes and only while the board is open |

Titles, tasks and notes stay in the language they were written in. The bar on a working agent only says that it works, not how far it is.

## Safety
- It listens on this PC only (`127.0.0.1`) and answers only to `localhost`.
- It serves its own page, pictures in `review/`, and videos and covers in `out/`. Everything else is "not found", `.env` too.
- It changes nothing, with two exceptions the producer asked for. "Sign in" opens Claude's own sign-in in a terminal window (on Windows; elsewhere the board shows the command). And when the ElevenLabs key is missing or refused, a field saves a new one to `.env`. The key is never shown, logged or sent back. A working key cannot be replaced from the page, use `npm run el:key`.
- Approvals stay in Claude Code.

## Files
`server.mjs` (addresses and safety), `state.mjs` (data), `view.mjs` (HTML), `strings.mjs` (all words, Arabic and English), `app.mjs` (the page), `style.css`, `demo.mjs` (example studio, also used by `npm run test:dashboard`).
