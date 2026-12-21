# Changelog

All notable changes to `RE-Remake-AI-Studio` are documented in this file.

---

## [Unreleased]

### Added
- Split upstream `v2.0.0` into a zero-dependency modular build (`core/header.js`, `core/modules/00_core.js`..`11_pdf_tools.js`, `core/build.mjs`) outputting `dist/RE-Remake_for_AI_Studio.user.js` (`2.0.0-re.1`, `1,319,096 B`, `-712,845 B` vs upstream `2,031,941 B`) with `@downloadURL`/`@updateURL` removed and `PolyForm-Noncommercial-1.0.0` + `Required Notice:` preserved.
- Added automated static and unit test suites (`tests/check_invariants.mjs` with `--strict-no-cyrillic`, `tests/test_rpc_engine.mjs`, `tests/test_idb_and_prefs.mjs` — `14/14` tests passing) plus an isolated headless Chrome Trusted-Types (`require-trusted-types-for 'script';`) mock visual/functional suite (`S1`–`S5`).
- Added a collapsible chat-top `System Instructions` bar with `[Manage Library]` modal, a dedicated right-hand `Run Settings` panel (`Model`, `Temperature`, `Thinking level`, `Tools`, and collapsible `Advanced Settings`: `Top-P`, `Max Output Tokens`, `Media Resolution`, `Safety Settings`), and a single tabbed `Settings` modal (`Display & General`, `Features`, `Data & Storage`) bound to `Alt+Shift+S`.
- Added root `LICENSE.txt` preserving `PolyForm-Noncommercial-1.0.0` terms and upstream `Required Notice:`.
- Documented verified upstream `v2.0.0` RPC generation-config/safety hardcoding, new-chat prompt-reset defect, Google Drive API scope, PDF limits, and userscript metadata/localization quirks in `docs/REFERENCES.md` (Section 2.4).

### Changed
- **RPC Hardening (`core/modules/03_rpc_engine.js`)**: Implemented `ListModels` 6-point hardening (`resolveGmDescCodec`, `findFyRpcMethod`, safe `getModel` probe, `lmReqCls` guard, URL/`ArrayBuffer` normalization, `hookScanTimer` backoff), passive `fetch`/`XHR` gRPC-web base64 sniffer + retry backoff, direct REST `CountTokens` with `SAPISIDHASH` and key rotation, 240s stream stall watchdog, Thinking `OFF (6)` fallback + field `74`/`27` filtering, cold WAA 403 classification, and live `Run Settings` payload wiring (`cfg[3]/cfg[4]/cfg[5]/cfg[17]`, `safetySettings` `7/8/9/10`, `countMediaTokensExact`).
- **De-Bloat (`15 -> 12` modules)**: Removed `12_builtin_bg.js`, `13_image_gen.js`, `14_speech_tts.js`, Theme Studio/background/blur/wallpaper features, STT, and YouTube/timecode helpers while preserving local media duration badges; consolidated lightweight optional tools (`A|B Dual Generation`, `Canvas Minimap`, `Bookmarks` + selection popup, `Quick Snippets`) behind default-OFF toggles in `Settings -> Features`.
- **Database Isolation & Prompt Persistence (`core/modules/02_idb_store.js`)**: Isolated storage under `ais_reremake_db_v1` and `ais_reremake_v1_toggles` with `db.onversionchange` handling, guarded 1-time read-only prompt/folder migration from `ais_zero_db_v1` via `indexedDB.databases()`, manual re-import (`importLegacyPrompts({ force: true })`), and `createNewChatHelper` last-prompt persistence.
- **UI Streamlining & Full English Localization**: Simplified themes to Lore Dark (`#131314`) and Light (`#ffffff`), simplified left sidebar header to `[+ New]` + `[⋮]` menu, bound `Alt+Shift+F` to toggle both sidebars without a topbar `VIBE` button, and localized all UI text and source comments to English with zero TrustedHTML/CSP violations.
- Updated `AGENTS.md` Context Map to reference the finalized local refactor blueprint (`.local/context/REFACTOR_PLAN.md`) and clarify `DEBLOAT_AUDIT.md` as line-range and RPC hardening reference.

---

## [v0.1.0] - 2026-12-18 (Project Foundation)

### Added
- Initialized Dual-Zone Profile A structure (`Public Root` + gitignored `.local/`), `.gitattributes`, `.gitignore`, `AGENTS.md`, `README.md`, `docs/REFERENCES.md`, and `tests/Verify-Project.ps1`.
- Documented upstream `Remake for AI Studio` `v2.0.0` 15-module architecture, `ListModels` RPC breakage analysis, and TrustedHTML/CSP compatibility notes in `docs/REFERENCES.md`.
- Archived pre-Remake reference specs/URLs and upstream `v2.0.0` baseline files under gitignored `.local/legacy/`.
