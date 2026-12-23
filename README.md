# RE-Remake-AI-Studio

A de-bloated, hardened, and independent Copilot CLI-style 4-tab TUI mode switcher for Google AI Studio, derived from [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio). Keeps heavy duplicate studios out, hardens Zero-Site RPC hooks, and renders a crisp `#1a1b26` Tokyo Night Storm workspace (`← AI Studio` returns to native Google AI Studio at any time).

* **Upstream Tool**: [darthalex2014/Remake-For-Ai-Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`)
* **Build Version**: `0.7.0` (`dist/RE-Remake_for_AI_Studio.user.js`, `1,474,274 B` vs upstream `2,031,941 B`, `-27.4%`)

---

## Project Layout

```text
RE-Remake-AI-Studio/
+-- AGENTS.md                        # Concise AI contributor rules
+-- CHANGELOG.md
+-- LICENSE.txt                      # Upstream PolyForm-Noncommercial-1.0.0 + Required Notice
+-- README.md
+-- .gitattributes                   # Enforces LF on docs/JS, CRLF on .bat/.cmd/.ps1
+-- .gitignore                       # Isolates .local/, dist/, and binaries
+-- core/
|   +-- build.mjs                    # Zero-dependency Node ESM bundler -> dist/
|   +-- header.js                    # ==UserScript== metadata + verbatim upstream license
|   \-- modules/                     # 13 modular userscript sources (00_core..11_pdf_tools, split 07a/07b)
+-- docs/
|   \-- REFERENCES.md                # Upstream baseline, module inventory & technical quirks
+-- tests/
|   +-- check_invariants.mjs         # CSP/TrustedHTML, header/license & strict-no-cyrillic check
|   +-- test_idb_and_prefs.mjs       # Isolated IDB, legacy prompt migration & UI/toggle tests
|   +-- test_rpc_engine.mjs          # Hardened ListModels, CountTokens, WAA & Run Settings tests
|   \-- Verify-Project.ps1           # Hygiene, encoding, EOL & AST verification script
\-- dist/                            # Generated userscript output (gitignored; run build.mjs)
```

---

## Key Changes from Upstream `v2.0.0`

* **13-Module Scope (De-Bloated, Split UI)**: Removed Wallpaper/Background/Blur studios, Image Generation (`13_image_gen.js`), Speech/TTS (`14_speech_tts.js`), STT, YouTube/timecode helpers, and custom Theme Studio color pickers while retaining Zero-Site RPC, anti-lag virtualization, Markdown/code rendering, export/import, token counting, and Optical Chat-to-PDF. Split the monolithic workspace UI into `07a_workspace_controller.js` and `07b_cli_shell_ui.js`.
* **Standard 4-Tab Copilot CLI TUI (`Tokyo Night Storm`, `#1a1b26`)**:
  * **`Current`**: Frameless Neofetch-style boot banner (2-line FIGlet `Google` / `AI Studio` ASCII art, live specs, clickable command list, 2×8 Storm swatches), fixed `34px` slim session sub-bar outside the scroll container (`.zs-scroller` holds only the chat stream with zero bottom fade mask), and a 3-tier prompt dock with `/` slash-command autocomplete (13 commands including `/exit` with `/ais` alias), focus-guarded `Tab`, `Alt+1..4`, `Ctrl+M` Model Picker, and tier-colored `Think:` chip (`Temp:` hidden from footer; Settings default `null` preserved).
  * **`Sessions`**: Full-screen monospace table replacing the redundant quick sidebar, with `Source: All | Local | Linked | Drive | Pinned`, `+ New` / `Import` buttons, live remote Google Drive prompt listing, and 1:1 keyboard shortcuts (`/`, `↑/↓`, `Enter`, `←/→`, `n`, `r`, `d`, `p`, `u`, `Tab`, `Esc`).
  * **`Prompts`**: 2-pane library and real-time System Instructions editor with sharp `2px` CLI rows, hover preview overlay removed (`pointer-events: none !important`), and unclipped header actions.
  * **`Settings`**: Categorized cards for `Run Parameters` (including `Stop sequences` wired to RPC `cfg[1]`, max 5), `Tools`, `Workspace & Behavior` (optional `Monospace prose`), `Data & Storage`, and **7+1 default-OFF opt-in `Extensions`** (manual turns, A|B dual generation, slim `4px` overview ruler minimap, bookmarks + selection popup, quick snippets, `Ctrl+K` Command Palette, and `/u/N/` Google Multi-Account Switcher with one-shot `sessionStorage` auto-reopen).
* **Hardened RPC Engine (`03_rpc_engine.js`)**: Codec-independent `ListModels` discovery, passive `fetch`/`XHR` gRPC-web base64 sniffer + retry backoff, direct REST `CountTokens` (`SAPISIDHASH` + key rotation), 240s stream stall watchdog, Thinking `OFF` fallback, cold WAA 403 classification, and live wiring for `Run Settings` payloads (`Temperature`, `Top-P`, `Max Output Tokens`, `Stop sequences`, `Media Resolution`, and `Safety Settings`).
* **Isolated Storage (`ais_reremake_db_v1`)**: Prevents collisions with upstream `ais_zero_db_v1`, checks `indexedDB.databases()` before performing a one-time read-only migration of prompts and prompt folders only, adds `db.onversionchange` safety, and preserves the active system prompt when creating new chats.
* **Manual Native AI Studio Drive Pull/Push (`linkedDriveId` / `linkedDriveOwner`)**: Adds explicit, non-destructive session hand-off between local IndexedDB chats and Google Drive `.prompt` files (`application/vnd.google-makersuite.prompt`) via a reverse serializer (`serializeToNativeAiStudioPromptAsync`, emitting `systemInstruction.parts[]`, `chunkedPrompt.pendingInputs`, valid model guard, merged text attachments), structural `appProperties`/`properties` template cloning (`findAiStudioDriveTemplateMeta`), `mimeType`-preserving multipart `POST`/`PATCH` (`saveDrivePromptFile`), `cache: 'no-store'` reads, synchronous concurrency locking (`withDriveSyncLock`), linked-chat import deduplication, `/u/N/` URL preservation, a `linkedDriveOwner` mismatch confirm guard on multi-account Drive pushes, and always-new empty session entry (`ensureFreshSessionOnEnter`, reusing a clean empty root chat while preserving unsent drafts or active streams).

---

## Build & Verify

Requires **Node.js** (built-in standard library only; zero external `npm` dependencies).

1. Build the userscript bundle (`dist/RE-Remake_for_AI_Studio.user.js`):
   ```powershell
   node core/build.mjs
   ```
2. Run syntax, static CSP/TrustedHTML/English invariants, and unit tests:
   ```powershell
   node --check dist/RE-Remake_for_AI_Studio.user.js
   node tests/check_invariants.mjs --strict-no-cyrillic
   node --test tests/test_rpc_engine.mjs tests/test_idb_and_prefs.mjs
   ```
3. Run repository hygiene & Dual-Zone checks (Windows PowerShell):
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
   ```

---

## Tested Scope & Licensing

* **Unit / Mock Verification**: **PASS** — `node --check`, `tests/check_invariants.mjs --strict-no-cyrillic`, `tests/test_rpc_engine.mjs` (11/11), `tests/test_idb_and_prefs.mjs` (10/10), and `tests/Verify-Project.ps1 -Normalize` (`ALL CHECKS PASSED!`).
* **Browser Visual / DOM Verification**: **PASS (Local Trusted-Types Native-Shell Mock Harness)** — Verified end-to-end scenarios (`S0`–`S5`, including pure native AIS boot, top-left `RE-Remake` launcher docked in `ms-navbar-v2 nav`, hotkey isolation when closed, 4-tab CLI navigation, Neofetch FIGlet `Google` / `AI Studio` boot banner, fixed `34px` session sub-bar, unclipped `.zs-scroller` bottom output, `Prompts` overlay-free 2-pane editing with unclipped `Delete`, `/exit` return, slim `4px` overview ruler minimap, `Stop sequences` RPC payload, `Save` + `PATCH` Update preserving `application/vnd.google-makersuite.prompt` in Drive list, and all 8 default-OFF extensions) in isolated headless Google Chrome under `Content-Security-Policy: require-trusted-types-for 'script';` against local mock RPC/Drive/IndexedDB fixtures (`13` screenshots, `0` console/CDP/CSP errors, `0` horizontal overflow at `1440x900` and `900x760`, `0` Cyrillic UI strings, `0` legacy promo strings).
* **Live AI Studio (`https://aistudio.google.com/`)**: **PARTIAL / RE-TEST PENDING** — User validated core pre-polish `v0.7.0-exp.1` flows in live AI Studio (4-tab UI, Drive History browsing, account switching) and approved promoting this design as the `main` standard. The final `v0.7.0` post-polish build, unauthenticated login-state handling, and the full Live RPC matrix (`countMediaTokensExact`, Thinking/WAA edge cases, non-default Run Settings) remain `UNTESTED`.
* **License / Attribution**: Upstream `Remake for AI Studio` is licensed under `PolyForm-Noncommercial-1.0.0` (`Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014`, `https://github.com/darthalex2014/Remake-For-Ai-Studio`). All distributed builds retain `@grant none`, zero `@downloadURL`/`@updateURL`, the verbatim `PolyForm-Noncommercial-1.0.0` license block, and the upstream `Required Notice:`.
