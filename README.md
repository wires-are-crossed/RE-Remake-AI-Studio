# RE-Remake-AI-Studio

A de-bloated, hardened, and visually streamlined derivative of [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio), focused on removing feature bloat, decluttering the UI into an official AI Studio dark/light aesthetic, and hardening Zero-Site RPC hooks without adding speculative features.

* **Upstream Tool**: [darthalex2014/Remake-For-Ai-Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`)
* **Build Version**: `0.6.1` (`dist/RE-Remake_for_AI_Studio.user.js`, `1,380,940 B` vs upstream `2,031,941 B`, `-32.0%`)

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
|   \-- modules/                     # 12 modular userscript sources (00_core..11_pdf_tools)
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

* **12-Module Scope (De-Bloated)**: Removed Wallpaper/Background/Blur studios, Image Generation (`13_image_gen.js`), Speech/TTS (`14_speech_tts.js`), STT, YouTube/timecode helpers, and custom Theme Studio color pickers while retaining Zero-Site RPC, anti-lag virtualization, Markdown/code rendering, export/import, token counting, and Optical Chat-to-PDF.
* **Hardened RPC Engine (`03_rpc_engine.js`)**: Codec-independent `ListModels` discovery, passive `fetch`/`XHR` gRPC-web base64 sniffer + retry backoff, direct REST `CountTokens` (`SAPISIDHASH` + key rotation), 240s stream stall watchdog, Thinking `OFF` fallback, cold WAA 403 classification, and live wiring for `Run Settings` payloads (`Temperature`, `Top-P`, `Max Output Tokens`, `Media Resolution`, and `Safety Settings`).
* **Isolated Storage (`ais_reremake_db_v1`)**: Prevents collisions with upstream `ais_zero_db_v1`, checks `indexedDB.databases()` before performing a one-time read-only migration of prompts and prompt folders only, adds `db.onversionchange` safety, and preserves the active system prompt when creating new chats.
* **Manual Native AI Studio Drive Pull/Push (`linkedDriveId`) & Non-Duplicate Row Actions**: Adds explicit, non-destructive session hand-off between local IndexedDB chats and Google Drive `.prompt` files (`application/vnd.google-makersuite.prompt`) via a reverse serializer (`serializeToNativeAiStudioPromptAsync`, emitting `systemInstruction.parts[]`, `chunkedPrompt.pendingInputs`, valid model guard, merged text attachments), structural `appProperties`/`properties` template cloning (`findAiStudioDriveTemplateMeta`), `mimeType`-preserving multipart `POST`/`PATCH` (`saveDrivePromptFile`), `cache: 'no-store'` reads, synchronous concurrency locking (`withDriveSyncLock`), linked-chat import deduplication, `/u/N/` URL preservation, and always-new empty session entry (`ensureFreshSessionOnEnter`, reusing a clean empty root chat while preserving unsent drafts or active streams). Simplifies left-rail chat row hover buttons to **`[✎ Rename] [🗑 Delete] [⋮ More]`** (with zero duplicates inside `[⋮]`, while right-click keeps `Rename` and `Delete`).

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

* **Unit / Mock Verification**: **PASS** — `node --check`, `tests/check_invariants.mjs --strict-no-cyrillic`, `tests/test_rpc_engine.mjs` (10/10), `tests/test_idb_and_prefs.mjs` (9/9), and `tests/Verify-Project.ps1 -Normalize` (`ALL CHECKS PASSED!`).
* **Browser Visual / DOM Verification**: **PASS (Local Trusted-Types Native-Shell Mock Harness)** — Verified end-to-end scenarios (`S0`–`S5`, including pure native AIS boot, top-left `RE-Remake` launcher docked in `ms-navbar-v2 nav`, hotkey isolation when closed, `/billing` native navigation + `Alt+Shift+R` / `← AI Studio` round-trip, collapsed-navbar floating fallback, draft/scroll preservation across toggles, fresh empty session on entry after clearing draft, non-duplicate `[Rename, Delete, Chat actions]` hover buttons, `Save` + `PATCH` Update preserving `application/vnd.google-makersuite.prompt` in Drive list, header Drive Sync popover, and uniform 3-column Dark/Light contrast) in isolated headless Google Chrome under `Content-Security-Policy: require-trusted-types-for 'script';` against local mock RPC/Drive/IndexedDB fixtures (`0` console/CDP/CSP errors, `0` horizontal overflow at `1440x900` and `900x760`, `0` Cyrillic UI strings, `0` Remake promo strings).
* **Live AI Studio (`https://aistudio.google.com/`)**: **PARTIAL (`v0.6.1` re-verify pending)** — User confirmed `v0.6.0` Drive upload/pull work end-to-end on live AI Studio, but flagged History click redirect failure and disappearing entries after Update; `v0.6.1` fixes `PATCH` `mimeType` corruption, clones structural `appProperties`/`properties`, aligns `systemInstruction.parts` + `pendingInputs`, and adds `cache: 'no-store'` + sync locks. Live re-verification of History persistence/click redirect, unauthenticated login state, and the full Live RPC matrix remain pending in Tampermonkey.
* **License / Attribution**: Upstream `Remake for AI Studio` is licensed under `PolyForm-Noncommercial-1.0.0` (`Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014`, `https://github.com/darthalex2014/Remake-For-Ai-Studio`). All distributed builds retain `@grant none`, zero `@downloadURL`/`@updateURL`, the verbatim `PolyForm-Noncommercial-1.0.0` license block, and the upstream `Required Notice:`.
