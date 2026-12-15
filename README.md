# Claude Code Lasso — Clap to Whip! 🤠👏

An interactive 16-bit pixel-art desktop & browser app where clapping your hands into your laptop microphone makes a pixel cowboy whip the Claude Code mascot with a physics-animated lasso.

Includes both a **zero-dependency browser app** and a **native macOS transparent click-through floating overlay** so both characters can live anywhere on your screen while you code.

![Claude Code Lasso Preview](./assets/preview.png)

## Features

- **Real-Time Clap Detection (100% Local)**: Uses your laptop microphone (Web Audio API in browser, CoreAudio `AVAudioEngine` on macOS) with adaptive room noise-floor tracking, high-frequency transient filtering, and automatic speaker-SFX echo suppression. Audio is never recorded or sent anywhere.
- **16-Bit Outlined Pixel Art**: Crisp pixel-grid sprites with 1px stepped dark outlines, 3-tone shading, expressive blinking & wincing eyes, sweat drops, code tokens, and comic speech bubbles.
- **Free 2D Placement & 360° Diagonal Lasso**: Drag either character anywhere across your screen (bottom-left to top-right, swapped sides, close or far). The cowboy automatically flips to face Claude Code and launches a 360° traveling-wave lasso straight to it.
- **Native macOS Transparent Floating App**: Borderless, always-on-top, click-through fullscreen overlay with two independent draggable handles + frosted glass drag pills and a Menu Bar (`🤠`) controller.
- **Procedural Sound Effects**: Synthesized whip whoosh, crack, and retro mascot yelp — zero external audio files or npm dependencies.

## Quick Start

### Option 1: Browser Mode (macOS, Windows, Linux)

Requires **Node.js 18+**:

```bash
npm start
```

Open **http://localhost:3456**, click **Enable Microphone**, and clap your hands!

> You can also click **Floating** in the bottom dock to pop the stage out into an always-on-top Picture-in-Picture window.

### Option 2: Native macOS Transparent Floating App

Requires **macOS 13+** with Xcode Command Line Tools (`swiftc`):

```bash
npm run build:mac
npm run floating
```

- **Drag** either character (or the frosted glass pill under their feet) anywhere on your Mac screen.
- **Quick-click** either character to whip manually.
- **Right-click** either character or click the **🤠** icon in the macOS Menu Bar to toggle Microphone, Whip Sound, Clap Sensitivity, Character Size, Quick Layouts, or Quit.
- All other areas of your screen stay **100% click-through**.

## Controls & Shortcuts (Browser)

| Action | Shortcut / Input |
| :--- | :--- |
| Whip manually | `Space` or click stage |
| Move characters freely in 2D | Drag either character directly |
| Toggle Microphone | `M` |
| Toggle Whip Sound (SFX) | `S` |
| Toggle Floating PiP Window | `F` |

## Project Structure

```text
claude-lasso-clap/
├── index.html          # Browser UI & transparent floating entry point
├── styles.css          # Dark terminal theme + transparent floating styles
├── server.mjs          # Zero-dependency local static HTTP server
├── package.json        # Scripts: start, build:mac, floating
├── assets/
│   ├── claude-code-ref.png
│   └── preview.png
├── js/
│   ├── app.js          # UI controller, 2D drag handling & native bridge
│   ├── audio.js        # Web Audio API real-time clap detector
│   ├── pixelArt.js     # 16-bit outlined pixel-art sprite & rope engine
│   ├── scene.js        # 60fps Canvas2D animation & 360° whip physics
│   └── sfx.js          # Procedural Web Audio whip crack & yelp synth
└── macos/
    ├── main.swift      # Native macOS click-through overlay + CoreAudio clap detector
    └── build-app.sh    # Builds & ad-hoc signs ClaudeLassoFloating.app
```

## License

MIT — see [LICENSE](./LICENSE).
