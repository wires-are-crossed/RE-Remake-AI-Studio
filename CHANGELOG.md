# Changelog

All notable changes to `RE-Remake-AI-Studio` are documented in this file.

---

## [Unreleased]

### Added
- Split upstream `v2.0.0` into a zero-dependency modular build (`core/header.js`, `core/modules/00_core.js`..`11_pdf_tools.js`, `core/build.mjs`) outputting `dist/RE-Remake_for_AI_Studio.user.js` (`2.0.0-re.1`, `1,346,887 B`, `-685,054 B` vs upstream `2,031,941 B`) with `@downloadURL`/`@updateURL` removed and `PolyForm-Noncommercial-1.0.0` + `Required Notice:` preserved.
- Added automated static and unit test suites (`tests/check_invariants.mjs` with `--strict-no-cyrillic`, `tests/test_rpc_engine.mjs`, `tests/test_idb_and_prefs.mjs` — `16/16` tests passing) plus an isolated headless Chrome Trusted-Types (`require-trusted-types-for 'script';`) native-shell mock suite (`S0`–`S5`).
- Preserved native Google AI Studio `ms-navbar-v2` intact (real `BUILD`, `Dashboard >` nested sub-navigation, `Documentation >` docs tree, `What's new`, `Settings`, `Search`, `Get API key`, and account switcher) while replacing strictly `ms-chunk-editor` (`html.ais-re-active ms-chunk-editor > :not(#__zero_root)`) on `/prompts/new_chat` only; mounted compact local chats (`#__zero_nav_chats`) inside `ms-nav-items-playground-v2` with automatic native polarity matching, CSS-only hiding of Drive `History`, unused `Explore` modalities, and promo cards, a right-panel `System instructions` sliding overlay drawer (editor + library views), and an integrated `Workspace options` accordion directly beneath `Advanced settings` (`Alt+Shift+S`).
- Added root `LICENSE.txt` preserving `PolyForm-Noncommercial-1.0.0` terms and upstream `Required Notice:`.
- Documented verified upstream `v2.0.0` RPC generation-config/safety hardcoding, new-chat prompt-reset defect, Google Drive API scope, PDF limits, and userscript metadata/localization quirks in `docs/REFERENCES.md` (Section 2.4).

### Changed
- **RPC Hardening (`core/modules/03_rpc_engine.js`)**: Implemented `ListModels` 6-point hardening (`resolveGmDescCodec`, `findFyRpcMethod`, safe `getModel` probe, `lmReqCls` guard, URL/`ArrayBuffer` normalization, `hookScanTimer` backoff), passive `fetch`/`XHR` gRPC-web base64 sniffer + retry backoff, direct REST `CountTokens` with `SAPISIDHASH` and key rotation, 240s stream stall watchdog, Thinking `OFF (6)` fallback + field `74`/`27` filtering, cold WAA 403 classification, and live `Run Settings` payload wiring (`cfg[3]/cfg[4]/cfg[5]/cfg[17]`, `safetySettings` `7/8/9/10`, `countMediaTokensExact`).
- **De-Bloat (`15 -> 12` modules)**: Removed `12_builtin_bg.js`, `13_image_gen.js`, `14_speech_tts.js`, Theme Studio/background/blur/wallpaper features, STT, and YouTube/timecode helpers while preserving local media duration badges; consolidated lightweight optional tools (`Manual +User/+Model turns`, `A|B Dual Generation`, `Canvas Minimap`, `Bookmarks` + selection popup, `Quick Snippets`) behind default-OFF toggles in `Workspace options`.
- **Database Isolation & Prompt Persistence (`core/modules/02_idb_store.js`)**: Isolated storage under `ais_reremake_db_v1` and `ais_reremake_v1_toggles` with `db.onversionchange` handling, guarded 1-time read-only prompt/folder migration from `ais_zero_db_v1` via `indexedDB.databases()`, manual re-import (`importLegacyPrompts({ force: true })`), and `createNewChatHelper` last-prompt persistence.
- **Native `ms-navbar-v2` Preservation & Single-Owner `ms-chunk-editor` Replacement (`CP 4-6`)**: Removed the CP 4-5 cloned left sidebar (`ais-re-left-rail`, hardcoded `Drive History`/`API keys` links, cloned account footer, `navigateNativeRoute`) and blanket `app-root` hiding. On `/prompts/new_chat` only, `ms-chunk-editor > :not(#__zero_root)` hides all native Playground chrome (eliminating duplicate `Run settings` panels and dead toolbar buttons), while `#__zero_nav_chats` mounts cleanly inside native `ms-nav-items-playground-v2` (detaching instantly on `Dashboard >`, `Documentation >`, `Build`, and Drive chats `/prompts/<id>`). `#__zero_portal` lowers to `z-index: 1050` to coexist with Angular `.cdk-overlay-container`, `#__zero_nav_chats` tracks native navbar light/dark polarity even under an explicit Light chat override, `Alt+Shift+F` toggles native `ms-navbar-v2` + right `Run settings` together, and all UI text and source comments are English-only with zero TrustedHTML/CSP violations.
- Updated `AGENTS.md` Context Map to reference the finalized local refactor blueprint (`.local/context/REFACTOR_PLAN.md`) and clarify `DEBLOAT_AUDIT.md` as line-range and RPC hardening reference.

---

## [v0.1.0] - 2026-12-18 (Project Foundation)

### Added
- Initialized Dual-Zone Profile A structure (`Public Root` + gitignored `.local/`), `.gitattributes`, `.gitignore`, `AGENTS.md`, `README.md`, `docs/REFERENCES.md`, and `tests/Verify-Project.ps1`.
- Documented upstream `Remake for AI Studio` `v2.0.0` 15-module architecture, `ListModels` RPC breakage analysis, and TrustedHTML/CSP compatibility notes in `docs/REFERENCES.md`.
- Archived pre-Remake reference specs/URLs and upstream `v2.0.0` baseline files under gitignored `.local/legacy/`.
