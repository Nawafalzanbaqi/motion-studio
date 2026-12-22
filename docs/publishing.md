# Publishing the studio

For whoever maintains https://github.com/Nawafalzanbaqi/motion-studio. Making videos does not need this page.

## Every change
1. Run the test suites that belong to the change, or `npm test`.
2. Commit on `main`. With `npm run publish -- auto on` the commit is uploaded by itself. Otherwise: `npm run publish`.

Before every upload the studio looks at the outgoing commits. It stops when they contain a key, the producer's own work or a folder path of this PC. Never go around it with `--no-verify`.

## A new version for everyone
Uploads alone disturb nobody. People get a notice only when the version goes up:

1. `CHANGELOG.md`: a new part on top, `## 0.3.0 (2027-01-31)`, with `- ar:` and `- en:` lines. The same number of lines in both languages, each about what people can do now. They see these lines in the notice.
2. `package.json`: the same number in `version`. Small additions raise the last number, new features the middle one.
3. `npm test`, and `npm run smoke` when a library or a render tool changed. Then commit.

## Libraries for everyone
`npm run libs -- update --shared` changes `libraries.json` and the help texts in `docs/cli/`. Without `--shared` a change counts for this PC only. Run `npm run smoke` before the commit, and make it a new version.

## What is public and what is not
| Public | Only on the PC |
|---|---|
| Tools, agents, commands, components, presets that came with the project, `templates/` | `videos/`, `references/`, `brand/`, saved presets, `docs/lessons.md`, `docs/open-items.md` |
| `libraries.json` | `libraries.local.json`, `.env`, `.studio/`, `.private.git/` |

`tools/lib/workspace.mjs` makes the own files from `templates/`. A new own file needs three things: a template, a line in `OWN_FILES`, and a line in `.gitignore`.
