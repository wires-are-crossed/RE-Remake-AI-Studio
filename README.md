# RE-Remake-AI-Studio

A de-bloated, hardened, and visually streamlined derivative of [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio), focused on removing feature bloat, decluttering the UI into an official AI Studio dark/light aesthetic, and hardening Zero-Site RPC hooks without adding speculative features.

* **Upstream Tool**: [darthalex2014/Remake-For-Ai-Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`)
* **Build Version**: `2.0.0-re.1` (`dist/RE-Remake_for_AI_Studio.user.js`, `1,346,887 B` vs upstream `2,031,941 B`, `-33.7%`)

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
* **Native `ms-navbar-v2` Preservation & Single-Owner `ms-chunk-editor` Replacement**: Keeps Google AI Studio's Zoneless Angular `ms-navbar-v2` 100% live (`BUILD`, `Dashboard >` nested sub-navigation, `Documentation >` docs tree, `What's new`, `Settings`, `Search`, `Get API key`, and account switcher). Active exclusively on `/prompts/new_chat` (`html.ais-re-active`), replacing only `ms-chunk-editor` (`> :not(#__zero_root)`) with zero duplicate `Run settings` panels or dead toolbar buttons, mounting compact local chats (`#__zero_nav_chats`) inside `ms-nav-items-playground-v2` with automatic native polarity matching, hiding Drive `History`, unused `Explore` modalities, and promo cards via CSS only, and detaching cleanly on all non-`/prompts/new_chat` routes (including Drive chats `/prompts/<id>`). Inherits `--color-v3-*`/`--v4-*` `light-dark()` tokens (`#191919`/`#282828` dark, `#fcfcfc` light, monochrome Run button), right-panel `System instructions` sliding overlay drawer (editor + library), integrated `Workspace options` under `Advanced settings` (`Alt+Shift+S`), `Alt+Shift+F` dual-panel toggle, and optional utilities (`Manual +User/+Model turns`, `A|B Dual Generation`, `Canvas Minimap`, `Bookmarks`, `Quick Snippets`) behind default-OFF toggles.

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

* **Unit / Mock Verification**: **PASS** — `node --check`, `tests/check_invariants.mjs --strict-no-cyrillic`, `tests/test_rpc_engine.mjs` (9/9), `tests/test_idb_and_prefs.mjs` (7/7), and `tests/Verify-Project.ps1 -Normalize` (`ALL CHECKS PASSED!`).
* **Browser Visual / DOM Verification**: **PASS (Local Trusted-Types Native-Shell Mock Harness)** — Verified end-to-end scenarios (`S0`–`S5`, including live native `ms-navbar-v2` preservation, CSS-only hiding of Drive `History`/modalities/promo, `/prompts/new_chat` ↔ native `Dashboard` sub-nav pass-through, `/prompts/drive_chat_123` non-hijacking, nested `ms-run-settings` zero-duplicate check, and `#__zero_nav_chats` native polarity matching under explicit Light override) in isolated headless Google Chrome under `Content-Security-Policy: require-trusted-types-for 'script';` against local mock RPC/IndexedDB fixtures (`0` console/CDP/CSP errors, `0` horizontal overflow at `1440x900` and `900x760`, `0` Cyrillic UI strings, `0` Remake promo strings).
* **Live AI Studio (`https://aistudio.google.com/`)**: **PARTIAL / UNTESTED (CP 4-6)** — Earlier baseline builds were smoke-tested on live AI Studio, but the CP 4-6 native `ms-navbar-v2` + `ms-chunk-editor` integration and full live RPC matrix (`ListModels`, `CountTokens`, `countMediaTokensExact`, non-default Run Settings) remain to be verified in Tampermonkey.
* **License / Attribution**: Upstream `Remake for AI Studio` is licensed under `PolyForm-Noncommercial-1.0.0` (`Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014`, `https://github.com/darthalex2014/Remake-For-Ai-Studio`). All distributed builds retain `@grant none`, zero `@downloadURL`/`@updateURL`, the verbatim `PolyForm-Noncommercial-1.0.0` license block, and the upstream `Required Notice:`.
