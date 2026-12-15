# Claude Code Lasso — Clap to Whip! 🤠👏

An interactive 16-bit pixel-art desktop & browser app where clapping your hands into your laptop microphone makes a pixel cowboy whip the Claude Code mascot with a physics-animated lasso.

Available as ready-to-install desktop apps for **macOS (`.dmg`)** and **Windows (`.exe`)**, plus a zero-dependency **Browser Mode**.

![Claude Code Lasso Preview](./assets/preview.png)

## Download Installers (macOS & Windows)

Grab the latest pre-built installers from the **[Releases page](https://github.com/febrianaulia/claude-lasso-clap/releases/latest)**:

| Platform | File | Notes |
| :--- | :--- | :--- |
| **macOS** (Apple Silicon & Intel) | `Claude-Code-Lasso-1.0.0-macOS.dmg` | Universal native Swift app (~710 KB). Open `.dmg` and drag **Claude Lasso Floating.app** to **Applications**. |
| **Windows** (Installer) | `Claude-Code-Lasso-1.0.0-Windows-Setup.exe` | Standard Windows installer with Desktop & Start Menu shortcuts. |
| **Windows** (Portable) | `Claude-Code-Lasso-1.0.0-Windows-Portable.exe` | Run directly without installing. |

> **First-launch note (unsigned open-source app):**
> - **macOS**: Right-click the app → **Open** (or allow under *System Settings → Privacy & Security*), then allow Microphone access when prompted.
> - **Windows**: If SmartScreen appears, click **More info → Run anyway**, then allow Microphone access.

## Features

- **Real-Time Clap Detection (100% Local)**: Uses your laptop microphone (CoreAudio `AVAudioEngine` on macOS, Web Audio API on Windows/browser) with adaptive noise-floor tracking, high-frequency transient filtering, and speaker-SFX echo suppression. Audio is never recorded or sent anywhere.
- **16-Bit Outlined Pixel Art**: Crisp pixel-grid sprites with 1px stepped dark outlines, 3-tone shading, blinking & wincing eyes, sweat drops, floating code tokens, and comic speech bubbles.
- **Free 2D Placement & 360° Diagonal Lasso**: Drag either character anywhere across your screen (bottom-left to top-right, swapped sides, close or far). The cowboy automatically faces Claude Code and launches a 360° traveling-wave lasso straight to it.
- **Transparent Click-Through Floating Overlay**: Both characters float always-on-top over your editor, terminal, or browser while the rest of your screen stays **100% click-through**.
- **Menu Bar / System Tray & Right-Click Menu**: Toggle Microphone, Whip Now, Whip Sound, Clap Sensitivity, Character Size, and Quick Layouts anytime.

## Build From Source

### Browser Mode (macOS, Windows, Linux — zero dependencies)

Requires **Node.js 18+**:

```bash
npm start
```

Open **http://localhost:3456**, click **Enable Microphone**, and clap your hands!

### Build macOS `.app` & `.dmg`

Requires **macOS 13+** with Xcode Command Line Tools (`swiftc`):

```bash
npm run build:dmg     # Creates dist/Claude-Code-Lasso-1.0.0-macOS.dmg
npm run floating      # Launches ClaudeLassoFloating.app immediately
```

### Build Windows `.exe` (Installer + Portable)

Requires **Node.js 18+**:

```bash
cd desktop
npm install
npm run build:win     # Creates dist/*-Windows-Setup.exe and *-Windows-Portable.exe
```

## Controls & Shortcuts

| Action | Desktop Floating App | Browser Mode |
| :--- | :--- | :--- |
| Move characters freely in 2D | Drag either character / glass pill | Drag either character |
| Whip manually | Click either character | `Space` or click stage |
| Options menu | Right-click character or Menu Bar / Tray | Bottom control dock |
| Toggle Microphone | Menu Bar / Tray (`⌘M`) | `M` |
| Toggle Whip Sound (SFX) | Menu Bar / Tray (`⌘S`) | `S` |
| Floating PiP Window | Native overlay | `F` or click **Floating** |

## Project Structure

```text
claude-lasso-clap/
├── index.html                   # Browser UI & transparent floating entry point
├── styles.css                   # Dark terminal theme + transparent floating styles
├── server.mjs                   # Zero-dependency local static HTTP server
├── package.json                 # Scripts: start, build:mac, build:dmg, floating
├── assets/                      # Pixel-art app icons (.png, .ico, .icns) & preview
├── js/                          # Animation, pixel art, clap detector & SFX engine
├── macos/                       # Native Swift macOS app + Universal DMG builder
├── desktop/                     # Electron Windows floating overlay + EXE builder
└── .github/workflows/release.yml# Automated macOS DMG + Windows EXE GitHub Releases
```

## License

MIT — see [LICENSE](./LICENSE).
