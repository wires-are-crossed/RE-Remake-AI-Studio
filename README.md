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
- **4-Tab CLI TUI (`Tokyo Night Storm`)**: `Current`, `Sessions`, `Prompts`, and `Settings` tabs with slash commands (`/new`, `/rename`, `/sessions`, `/model`, `/think`, `/temp`, `/sys`, `/drive`, `/export`, `/tools`, `/settings`, `/ready`, `/exit`, `/help` / `/?`), bottom-left `/? help` chip, `Ctrl+M` Model Picker, prompt-meta `Model:` + `Think:` inline controls, 2-depth turn action overflow menu (`···`), active-chat focus sync & empty-session dedup, and footer `● Ready` / `● Preparing` / `● Streaming` / `● Warming` / `● Max tok` / `● Error` status probe. See [docs/COMMANDS.md](docs/COMMANDS.md).
- **Hardened Zero-Site RPC (`03a`–`03c`)**: Modular acyclic RPC engine (`03a_rpc_hooks_waa.js`, `03b_rpc_drive_tokens.js`, `03c_rpc_generation.js`) with codec-independent `ListModels` discovery, passive `fetch`/`XHR` HTTP `>=400` / `429 TPD/RPD` error parsing, Attempt 0+ `deepCloneJson` & `normalizeSysPart` guards, internal-first `CountTokens` with non-positive cache-poisoning protection and single-flight `401`/`403` Direct REST circuit breaker, 240s stream stall watchdog, background-tab WAA warmup pause/recovery, `XHIGH` & Thinking `OFF` wire mapping, official `Code Execution` tool, manual `MAX_TOKENS` `Continue` card, and wired Run Parameters.
- **Rich Rendering, Export, Prompt Sync & Diagnostics**: GFM tables with alignments, default-ON autolinks/bare URLs, nested lists, `diff`/`output*` code highlighting, thinking elapsed timer, `/export` 6-format picker (`md` readable default, `md-backup`/`.zip` lossless, `txt`, printable `html`, `pdf`), 1-click Chromium local prompt file resync (`Load file...` fallback), and zero-PII `Copy Diagnostics` (`Settings -> Data & Storage` / `window.__aisZero.getDiagnostics()`).
- **Opt-In Built-In Extensions (all default OFF)**:
  - **Multi-Account Switcher (`/u/N/`)** (`12_ext_account_switcher.js`) — topbar `/u/N/` slot picker, `/u` command, and 30s one-shot workspace reopen.
  - **A|B Dual Generation** (`13_ext_dual_gen.js`) — parallel `A|B` side-by-side generation, winner picker, and full-width collapse with `Compare A|B` toggle.
  - **Thought Step Strip** (`14_ext_thought_strip.js`) — compact 1-line jump trail inside model thoughts.
  - **Conversation Compaction (`/compact`)** (`15_ext_compact.js`) — non-destructive `Apply & Hide Above` / `Open in New Clean Chat` with serialization-only leading `user` anchor.
  - **Read-Only Local Files (`@file`)** (`16_ext_local_files.js`) — tab memory-only Chromium `showDirectoryPicker({ mode: 'read' })` folder mount with 1-click `×` unmount, `@file` autocomplete, fresh-disk re-read on send (`512 KB`/file, `2 MB`/send, zero disk writes), and `/files` command.
- **De-Bloated & TrustedHTML-Safe**: Removes wallpaper/image/TTS/STT studios (`1,712,914 B`, **`-15.7%`** vs upstream `2,031,941 B`). Zero `innerHTML` / `eval` / `new Function`, `@grant none`, zero `@downloadURL`/`@updateURL`.

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) (or [Violentmonkey](https://violentmonkey.github.io/))
2. **[Click here to install `RE-Remake_for_AI_Studio.user.js`](https://github.com/wires-are-crossed/RE-Remake-AI-Studio/raw/main/dist/RE-Remake_for_AI_Studio.user.js)**

*(Optional — rebuild from `core/` with Node.js, zero dependencies: `node core/build.mjs`)*

## Branch Topology

- **`main`**: Complete pure-browser release baseline (`20` core modules + `5` opt-in default-OFF extensions `12`–`16`).
- **`experimental`**: Branched off `main` for future opt-in protocol / external-tooling experiments without disturbing the stable pure-browser baseline.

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
|   \-- modules/                     # 25 modules (20 core 00..11 incl. 03a-03c & 07a-07g + 5 default-OFF 12-16)
+-- docs/
|   +-- COMMANDS.md                  # Slash commands & keyboard shortcuts
|   +-- REFERENCES.md                # Upstream baseline & technical quirks
|   +-- images/                      # README screenshots
|   \-- personal/                    # Historical personal-branch note & extension screenshots
+-- tests/
|   +-- check_invariants.mjs         # CSP/TrustedHTML, header/license, version parity & no-Cyrillic check
|   +-- test_extensions.mjs          # Thought Step Strip (14) & Compact (15) tests
|   +-- test_idb_and_prefs.mjs       # Isolated IDB, migration & CLI 4-tab shell tests
|   +-- test_personal_extensions.mjs # Account Switcher (12), Dual Gen (13) & Local Files (16) tests
|   +-- test_rpc_engine.mjs          # ListModels, CountTokens, WAA & Run Settings tests
|   \-- Verify-Project.ps1           # Hygiene, EOL, encoding & AST verification
\-- dist/RE-Remake_for_AI_Studio.user.js  # Built userscript (1-click install)
```

## Verify

```powershell
node --check dist/RE-Remake_for_AI_Studio.user.js
node tests/check_invariants.mjs --strict-no-cyrillic
node --test tests/test_rpc_engine.mjs tests/test_idb_and_prefs.mjs tests/test_extensions.mjs tests/test_personal_extensions.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
```

## Status & License

- **Unit & Local Mock E2E (`v0.4.0`)**: **PASS** (`51/51` Node tests, `check_invariants.mjs --strict-no-cyrillic`, Headless Chrome Trusted-Types `S0`–`S8` with `30` screenshots and `0` errors, `Verify-Project.ps1 -Normalize`).
- **Live Google AI Studio**: Prior `v0.3.0-personal.1` (`/compact`, `XHIGH`, Drive `.prompt`) and `v0.4.0-personal.2` (`@file` tab-memory mount, `512 KB` / binary pre-check, `CountTokens 403` circuit breaker, `Preparing`/`Streaming` chip) milestones were verified live; the unified `v0.4.0` build (structural module split + `/rename` + `Sessions` focus/dedup + `Copy Diagnostics` + single-flight `CountTokens` probe) is pending integrated live Tampermonkey verification (`UNTESTED`).
- **License**: `PolyForm-Noncommercial-1.0.0` (see [LICENSE.txt](LICENSE.txt)).
- `Required Notice: Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014 (https://github.com/darthalex2014/Remake-For-Ai-Studio)`
