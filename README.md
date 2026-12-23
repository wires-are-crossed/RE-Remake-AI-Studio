# RE-Remake-AI-Studio

A de-bloated, hardened 4-tab Copilot CLI-style TUI mode switcher for Google AI Studio, derived from [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`).
Boots into native Google AI Studio and opens a `#1a1b26` Tokyo Night Storm workspace on demand (`Alt+Shift+R` or top-left launcher; `← AI Studio` or `/exit` returns at any time).

> [!WARNING]
> **Unofficial / Noncommercial Disclaimer**: This is an unofficial community userscript not affiliated with Google. It interacts with Google AI Studio's browser-side RPC and Google Drive APIs using your active browser session—use at your own risk under Google's Terms of Service. Licensed strictly for **noncommercial use** under `PolyForm-Noncommercial-1.0.0`.

![RE-Remake v0.8.0 Neofetch boot screen](docs/images/02_current_boot.png)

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
- **4-Tab CLI TUI (`Tokyo Night Storm`)**: `Current`, `Sessions`, `Prompts`, and `Settings` tabs with slash commands (`/model`, `/think`, `/temp`, `/sys`, `/drive`, `/ready`, `/exit`), `Ctrl+M` Model Picker, and footer `● Ready` / `● Warming` / `● Error` session probe.
- **Hardened Zero-Site RPC**: Codec-independent `ListModels` discovery, passive `fetch`/`XHR` sniffer, internal-first `CountTokens` with `SAPISIDHASH` Direct REST fallback, 240s stream stall watchdog, Thinking `OFF` fallback, and wired `Temperature` / `Top-P` / `Max Output Tokens` / `Stop sequences` / `Media Resolution` / `Safety Settings`.
- **Local IndexedDB + Manual Drive Sync**: Isolated `ais_reremake_db_v1` storage with one-time read-only prompt migration from upstream `ais_zero_db_v1`, plus explicit Drive `.prompt` pull/push preserving `application/vnd.google-makersuite.prompt` and `/u/N/` URLs.
- **De-Bloated & TrustedHTML-Safe**: Removes wallpaper/image/TTS/STT studios (`1,379,173 B`, **`-32.1%`** vs upstream `2,031,941 B`). Zero `innerHTML` / `eval` / `new Function`, `@grant none`, zero `@downloadURL`/`@updateURL`.

## Install

### Option 1: GitHub Release (Recommended)
1. Download `RE-Remake_for_AI_Studio.user.js` from [GitHub Releases](https://github.com/wires-are-crossed/RE-Remake-AI-Studio/releases).
2. Open or drag it into Tampermonkey / Violentmonkey and confirm installation.

### Option 2: Build from Source
Requires **Node.js** (standard library only; zero `npm` dependencies):

```powershell
node core/build.mjs
```

Output is written to `dist/RE-Remake_for_AI_Studio.user.js`.

## Project Layout

```text
RE-Remake-AI-Studio/
+-- AGENTS.md                        # Concise AI contributor rules
+-- CHANGELOG.md
+-- LICENSE.txt                      # PolyForm-Noncommercial-1.0.0 + Required Notice
+-- README.md
+-- .gitattributes                   # LF on docs/JS, CRLF on .bat/.cmd/.ps1
+-- .gitignore                       # Ignores .local/, dist/, logs/
+-- core/
|   +-- build.mjs                    # Zero-dep ESM bundler with extension auto-discovery
|   +-- header.js                    # ==UserScript== metadata + verbatim license
|   \-- modules/                     # 15 core modules (00_core..11_pdf_tools, 07a-07d)
+-- docs/
|   +-- REFERENCES.md                # Upstream baseline & technical quirks
|   \-- images/                      # README screenshots
+-- tests/
|   +-- check_invariants.mjs         # CSP/TrustedHTML, header/license & ASCII/no-Cyrillic check
|   +-- test_idb_and_prefs.mjs       # Isolated IDB, migration & CLI shell tests
|   +-- test_rpc_engine.mjs          # ListModels, CountTokens, WAA & Run Settings tests
|   \-- Verify-Project.ps1           # Hygiene, EOL, encoding & AST verification
\-- dist/                            # Generated bundle (gitignored)
```

## Verify

```powershell
node --check dist/RE-Remake_for_AI_Studio.user.js
node tests/check_invariants.mjs --strict-no-cyrillic
node --test tests/test_rpc_engine.mjs tests/test_idb_and_prefs.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
```

## Status & License

- **Unit & Local Mock E2E**: **PASS** (`21/21` Node tests, `check_invariants.mjs --strict-no-cyrillic`, Headless Chrome Trusted-Types `S0`–`S5`, `Verify-Project.ps1 -Normalize`).
- **Live Google AI Studio (`v0.8.0`)**: **UNTESTED / re-verification pending** (pre-refactor `v0.7.0-exp.1` core UI and Drive flows were previously validated live; final `v0.8.0` RPC/WAA/`● Ready` matrix remains unverified in live Tampermonkey).
- **License**: `PolyForm-Noncommercial-1.0.0` (see [LICENSE.txt](LICENSE.txt)).
- `Required Notice: Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014 (https://github.com/darthalex2014/Remake-For-Ai-Studio)`
