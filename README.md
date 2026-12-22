# Motion Studio

[العربية](README.ar.md)

A video studio inside [Claude Code](https://code.claude.com/docs/en/setup). You describe the video and approve the steps. Eight agents write, build, voice, check and render it.

- Motion graphics in **Arabic and English**, in **16:9 and 9:16**
- Four kinds: ads, social clips, explainers and product videos
- Picture with [HyperFrames](https://github.com/heygen-com/hyperframes) and GSAP, sound with [ElevenLabs](https://elevenlabs.io)
- A live dashboard on your PC with stages, agents, tokens and credits

> **Early version.** Rendering is tested on Windows 11. The full run with real ElevenLabs voices is still being tested. macOS and Linux have not been tried.

## What you need

| | |
|---|---|
| Claude Code | with a Claude plan or API billing |
| [Node.js](https://nodejs.org) | 22.19 or newer |
| [Git](https://git-scm.com) | |
| FFmpeg | on Windows: `winget install Gyan.FFmpeg` |
| ElevenLabs account | for voice, music and effects. An API key needs a plan that includes it |
| Memory | 8 GB works, with 2 GB free while rendering |

## Start

```
git clone https://github.com/Nawafalzanbaqi/motion-studio.git
cd motion-studio
npm run setup
```

`setup` makes your own brand files, downloads HyperFrames, signs you in to Claude and ElevenLabs, and checks the PC. Then open the folder in Claude Code and type:

```
/new-video
```

Claude asks about the video, shows you the script and the storyboard, and waits for your `/approve`. The dashboard is `npm run dashboard`, then http://localhost:4317. To see it with example data, open http://localhost:4317/?demo.

## Commands

In Claude Code: `/new-video` `/approve` `/reject` `/status` `/adapt` `/render` `/hooks` `/save-as-preset` `/batch` `/doctor` `/update`

In a terminal:

| Command | Does |
|---|---|
| `npm run connect` | Signs in to Claude and ElevenLabs. Also on the dashboard |
| `npm run doctor` | Checks this PC and says what is missing |
| `npm run libs` | Lists the libraries. `npm run libs -- update` updates them, `npm run libs -- set gsap 3.15.0` picks another version |
| `npm run update` | Installs the newest version of the studio |
| `npm run smoke` | Renders a 3-second test in both sizes, without credits |
| `npm test` | All tests, without credits. The full checklist: [docs/TESTING.md](docs/TESTING.md) |

## Your work stays yours

Your videos, brand, voices, references and lessons are not part of this project. Git ignores them here, and updates never touch them. Every approval is saved in a private history on your PC (`.private.git`). The ElevenLabs key is only in `.env` on your PC.

## Updates

When a new version is out, the dashboard and Claude Code tell you, with what is new. Install it with `/update`. The studio looks at two public files on GitHub at most every 12 hours and sends nothing about you. To switch that off, set `MOTION_STUDIO_NO_UPDATE_CHECK=1`.

## Costs

The studio is free. Claude and ElevenLabs charge by their own plans. Before it makes pictures or video that cost more than the limit in the preset, the studio asks you.

## Licence

[MIT](LICENSE). Parts by others are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
