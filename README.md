# RE-Remake-AI-Studio

A de-bloated, hardened 4-tab Copilot CLI-style TUI mode switcher for Google AI Studio, derived from [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`).
Boots into native Google AI Studio and opens a `#1a1b26` Tokyo Night Storm workspace on demand (`Alt+Shift+R` or top-left launcher; `← AI Studio` or `/exit` returns at any time).

> [!WARNING]
> **Unofficial / Noncommercial Disclaimer**: This is an unofficial community userscript not affiliated with Google. It interacts with Google AI Studio's browser-side RPC and Google Drive APIs using your active browser session—use at your own risk under Google's Terms of Service. Licensed strictly for **noncommercial use** under `PolyForm-Noncommercial-1.0.0`.

![RE-Remake Neofetch boot screen](docs/images/02_current_boot.png)

*Screenshots below are captured in the local Trusted-Types mock harness (`en-US`).*

## Screenshots

| Native AI Studio Launcher (`Alt+Shift+R`) | Active Chat & Code Cards |
| :---: | :---: |
| ![Native launcher](docs/images/01_native_launcher.png) | ![Current chat](docs/images/03_current_chat.png) |
| **Slash Command Autocomplete** | **Sessions Table (Local & Drive)** |
| ![Slash commands](docs/images/04_slash_commands.png) | ![Sessions table](docs/images/05_sessions.png) |
| **Prompts Library & Editor** | **Settings & Run Parameters** |
| ![Prompts editor](docs/images/06_prompts.png) | ![Settings panel](docs/images/07_settings.png) |

## Highlights

- **Independent Mode Switcher**: Pure native Google AI Studio on boot; switches instantly via top-left `RE-Remake` launcher or `Alt+Shift+R` (`← AI Studio` / `/exit` restores native UI without reloading).
- **4-Tab CLI TUI (`Tokyo Night Storm`)**: `Current`, `Sessions`, `Prompts`, and `Settings` tabs with slash commands (`/model`, `/think`, `/temp`, `/sys`, `/drive`, `/export`, `/tools`, `/ready`, `/exit`, `/help` / `/?`), bottom-left `/? help` chip, `Ctrl+M` Model Picker, prompt-meta `Model:` + `Think:` inline controls, 2-depth turn action overflow menu (`···`), and footer `● Ready` / `● Warming` / `● Error` session probe. See [docs/COMMANDS.md](docs/COMMANDS.md).
- **Hardened Zero-Site RPC**: Codec-independent `ListModels` discovery, passive `fetch`/`XHR` HTTP `>=400` / `429 TPD/RPD` error parsing, Attempt 0+ `deepCloneJson` & `normalizeSysPart` guards, internal-first `CountTokens` with non-positive poisoning protection and `SAPISIDHASH` Direct REST fallback, 240s stream stall watchdog, background-tab WAA warmup pause/recovery, `XHIGH` & Thinking `OFF` wire mapping, official `Code Execution` tool, manual `MAX_TOKENS` `Continue` card, and wired Run Parameters.
- **Rich Rendering, Export & Prompt Sync**: GFM tables with alignments, default-ON autolinks/bare URLs, nested lists, `diff`/`output*` code highlighting, thinking elapsed timer, `/export` 6-format picker (`md` readable default, `md-backup`/`.zip` lossless, `txt`, printable `html`, `pdf`), and 1-click Chromium local prompt file resync (`Load file...` fallback).
- **Opt-In Built-In Extensions (default OFF)**: **Thought Step Strip** (`14_ext_thought_strip.js`) compact jump trail inside model thoughts, and **Conversation Compaction (`/compact`)** (`15_ext_compact.js`) non-destructive `Apply & Hide Above` / `Open in New Clean Chat` with serialization-only leading `user` anchor.
- **De-Bloated & TrustedHTML-Safe**: Removes wallpaper/image/TTS/STT studios (`1,583,050 B`, **`-22.1%`** vs upstream `2,031,941 B`). Zero `innerHTML` / `eval` / `new Function`, `@grant none`, zero `@downloadURL`/`@updateURL`.

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) (or [Violentmonkey](https://violentmonkey.github.io/))
2. **[Click here to install `RE-Remake_for_AI_Studio.user.js`](https://github.com/wires-are-crossed/RE-Remake-AI-Studio/raw/main/dist/RE-Remake_for_AI_Studio.user.js)**

*(Optional — rebuild from `core/` with Node.js, zero dependencies: `node core/build.mjs`)*

## Project Layout

```text
RE-Remake-AI-Studio/
+-- AGENTS.md                        # Concise AI contributor rules
+-- CHANGELOG.md
+-- LICENSE.txt                      # PolyForm-Noncommercial-1.0.0 + Required Notice
+-- README.md
+-- .gitattributes                   # LF on docs/JS, CRLF on .bat/.cmd/.ps1
+-- .gitignore                       # Ignores .local/ and logs/
+-- core/
|   +-- build.mjs                    # Zero-dep ESM bundler with extension auto-discovery
|   +-- header.js                    # ==UserScript== metadata + verbatim license
|   \-- modules/                     # 17 modules (15 core 00..11 + default-OFF 14/15)
+-- docs/
|   +-- COMMANDS.md                  # Slash commands & keyboard shortcuts
|   +-- REFERENCES.md                # Upstream baseline & technical quirks
|   +-- images/                      # README screenshots
|   \-- personal/                    # personal branch summary & screenshots
+-- tests/
|   +-- check_invariants.mjs         # CSP/TrustedHTML, header/license & ASCII/no-Cyrillic check
|   +-- test_extensions.mjs          # Thought Step Strip (14) & Compact (15) tests
|   +-- test_idb_and_prefs.mjs       # Isolated IDB, migration & CLI shell tests
|   +-- test_rpc_engine.mjs          # ListModels, CountTokens, WAA & Run Settings tests
|   \-- Verify-Project.ps1           # Hygiene, EOL, encoding & AST verification
\-- dist/RE-Remake_for_AI_Studio.user.js  # Built userscript (1-click install)
```

## Verify

```powershell
node --check dist/RE-Remake_for_AI_Studio.user.js
node tests/check_invariants.mjs --strict-no-cyrillic
node --test tests/test_rpc_engine.mjs tests/test_idb_and_prefs.mjs tests/test_extensions.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
```

## Status & License

- **Unit & Local Mock E2E (`v0.3.0`)**: **PASS** (`38/38` Node tests, `check_invariants.mjs --strict-no-cyrillic`, Headless Chrome Trusted-Types `S0`–`S6`, `Verify-Project.ps1 -Normalize`).
- **Live Google AI Studio**: Core flows, `XHIGH`, `/compact` (including leading `role: 'model'` + serialization-only `user` anchor), restore, and Drive `.prompt` round-trip were verified live on the pre-promotion `v0.3.0-personal.1` build; final `main` `v0.3.0` (`/? help` footer chip restore + pure `00..11 + 14 + 15` bundle) live quick check pending.
- **License**: `PolyForm-Noncommercial-1.0.0` (see [LICENSE.txt](LICENSE.txt)).
- `Required Notice: Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014 (https://github.com/darthalex2014/Remake-For-Ai-Studio)`
