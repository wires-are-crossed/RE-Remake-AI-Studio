# Changelog

All notable changes to `RE-Remake-AI-Studio` are documented in this file.

---

## [0.4.0] - 2027-01-02

### Changed
- **Structural RPC Split (`03_rpc_engine.js` -> `03a_rpc_hooks_waa.js`, `03b_rpc_drive_tokens.js`, `03c_rpc_generation.js`)**:
  - Decomposed the monolithic 5,005-line RPC engine into a strict acyclic DAG (`03a` hooks/models/error classifier/WAA warmup -> `03b` Drive storage & exact token counting -> `03c` chunk parsing & streaming generation engine).
  - Connected boot-only internal helpers through a one-shot non-enumerable `Z.__rpcBoot` bridge deleted unconditionally inside `03c`'s `finally` block (including early-return and missing-`03b` prerequisite exits), keeping `Z.rpc` exports identical (`70` standalone / `75` full-bundle keys) with zero internal leaks.
  - Pruned dead helpers (`findNsKey`, `extractIncomingImages`).
- **Structural CLI Shell Split (`07d_cli_shell_ui.js` -> `07d_cli_sessions_tab.js`, `07e_cli_prompts_tab.js`, `07f_cli_settings_tab.js`, `07g_cli_shell_ui.js`)**:
  - Decomposed the monolithic 3,859-line CLI UI (`ensureUiBuilt()`) into cohesive per-tab modules (`07d` Sessions tab & empty-session lifecycle, `07e` Prompts tab & local file resync, `07f` Settings tab & Copy Diagnostics, `07g` 4-tab shell orchestrator/composer/slash commands/mode switcher) wired via an explicit `uiCtx` contract and a one-shot non-enumerable `Z.uiCtrl._cliTabs` bridge deleted immediately in `07g` before module registration.
  - Pruned dead call `uiRefs?.closeLeftOverflowMenu?.()` from `closeTransientPopovers()`.
- **Core Controller & Extension Diet (`core/modules/07a_workspace_controller.js`, `core/modules/16_ext_local_files.js`)**:
  - Removed dead chat-tree remnants and unused exports (`appendMarkedMultiline`, `syncRunSettingsUi`, `syncFindBarUi`, unused `fmtTime`/chat-only tree checks) from `07a_workspace_controller.js` while preserving the `Prompts` folder tree and `Z.uiCtrl.openTreeActionMenu`.
  - Dieted `16_ext_local_files.js` (removed write-only `fileMap`, module-level `unmountBtn`, duplicated modal/picker/refresh boilerplate, and legacy cold-start `@` permission branch while retaining all live permission-recovery modals, `is-needs-perm` chip, and tests) and fixed `openModal()` stale `activeModalClose` closure retention and null-host Promise hang.
- **Unified Pure-Browser `main` Baseline & `experimental` Branch**:
  - Promoted `personal` into `main` at `v0.4.0` (`1,713,676 B`, **`-15.7%`** vs upstream `2,031,941 B`, `25` modules: `20` core `00..11` + `5` opt-in default-OFF extensions `12`–`16`), consolidating Multi-Account Switcher (`12`), A|B Dual Generation (`13`), Thought Step Strip (`14`), Conversation Compaction (`15`), and Read-Only Local Files (`16`), plus `/rename`, `Sessions` focus sync & empty-session dedup, `Copy Diagnostics`, single-flight `CountTokens` `401`/`403` circuit breaker, and `Preparing`/`Streaming`/`Max tok` footer labels.
  - Updated `core/build.mjs` `CORE_MODULES` (`20` core files), `README.md`, `docs/REFERENCES.md`, `docs/COMMANDS.md`, and `docs/personal/README.md`, and branched `experimental` off the new `main` for future non-core experiments.
- **Slash Commands & Copy Polish (`core/modules/07g_cli_shell_ui.js`, `core/modules/13_ext_dual_gen.js`)**:
  - Promoted `/prompt [name|none]` as the primary command for managing system prompts while keeping `/sys` as a backwards-compatible alias.
  - Fixed stale Dual Generation Settings description from `(x2 button)` to `(A|B button)`.

### Added
- **`/sync [pull]` Slash Command (`core/modules/07g_cli_shell_ui.js`, `docs/COMMANDS.md`)**:
  - Added 1-word `/sync` command to push/update the active session on Google AI Studio Drive (and `/sync pull` to pull latest when linked, warning cleanly if unlinked).
- **Version Parity & Split Boundary Tests (`tests/check_invariants.mjs`, `tests/test_*.mjs`)**:
  - Added version-parity enforcement across `core/header.js` `@version`, `core/modules/00_core.js` `Z.version`, `core/modules/07a_workspace_controller.js` fallback, and built `dist/RE-Remake_for_AI_Studio.user.js` in `tests/check_invariants.mjs`.
  - Added regression tests covering `03a`–`03c` early-return & missing-`03b` `__rpcBoot` cleanup / prerequisite guard & cross-module `directCountTokensProbe` reset, `07d`–`07g` non-enumerable `_cliTabs` partial-boot guard & `07a`/`07e`/`07f` seams, `16_ext_local_files.js` `openModal` null-host safe abort, `/sync` & `/prompt` (`/sys` alias) command behavior, `(A|B button)` settings description, and full `CORE_MODULES` decoupling checks for all 5 extensions (`12`–`16`).

---

## [0.4.0-personal.3] - 2027-01-01 *(pre-promotion `personal` milestone)*

### Added
- **`/rename <title>` Slash Command (`core/modules/07d_cli_shell_ui.js`, `docs/COMMANDS.md`)**: Rename the active session directly from the composer while preserving internal multi-word spaces (trims edges, normalizes tabs/newlines, caps at 120 Unicode code points). Empty `/rename` focuses the header title input with a usage toast; clicking `/rename` in slash autocomplete prefills `/rename `; clicking the Send button also executes slash commands.
- **Lightweight `Copy Diagnostics` (`core/modules/00_core.js`, `core/modules/07d_cli_shell_ui.js`)**: Added `window.__aisZero.getDiagnostics()` (pure read-only 5-block JSON snapshot: `meta`, `rpcHooks`, `rpcState`, `runConfig`, `sessionStats`, with zero ring buffers, zero timers, zero `/diag` command, and strict redaction of secrets, tokens, emails, cookies, Drive URLs, upload filenames, and local paths) plus a single `Copy Diagnostics` button inside `Settings -> Data & Storage` with 1.2s `Copied` feedback.

### Fixed
- **`Sessions` Tab Active Focus Sync (`core/modules/07d_cli_shell_ui.js`)**: Synced `sessionsSelectedIdx` to the active chat whenever entering `Sessions` or changing the active chat (including after `/new` and page reload), scrolling the selected row into view.
- **Empty 0-Message Session Accumulation (`core/modules/07d_cli_shell_ui.js`, `core/modules/07a_workspace_controller.js`)**: Routed interactive new-session actions (`/new`, `+ New`, `n`) and `ensureFreshSessionOnEnter()` through a serialized single-flight `startFreshSession()` that reuses an existing clean empty session and prunes duplicate clean empty sessions while preserving named, pinned, foldered, Drive-linked, draft, attachment, and cross-tab-locked chats; prevented colliding `Chat N` titles after deletions.
- **`CountTokens` Initial Concurrent `403` Probe Storm (`core/modules/03_rpc_engine.js`)**: Added a single-flight probe guard around `countTokensDirectRest()` (with `RATE_LIMIT_429` propagation to concurrent waiters and fresh-key re-check before disabling) to cut the initial concurrent 403 wave down to a single pass.

### Changed
- **Version Bump (`core/header.js`, `core/modules/00_core.js`, `core/modules/07a_workspace_controller.js`)**: Bumped `@version` and `Z.version` / Neofetch `App:` label to `0.4.0-personal.3`.

---

## [0.4.0-personal.2] - 2027-01-01 *(personal branch)*

### Changed
- **Simplified Read-Only Local Files Extension (`core/modules/16_ext_local_files.js`, default OFF `enableLocalFiles`)**:
  - Removed `Copy AGY Handoff` (redundant with code card `Copy` and `/export md`) and removed unused core hook `registerCodeCardAction` (`00_core.js`, `04_markdown.js`) and `LOCAL_FILES_KEY_PREFIX` (`02_idb_store.js`, returning `02` and `04` to zero diff vs `main`).
  - Switched folder mounts to **tab memory-only** (removed IDB handle persistence so reloads reset cleanly) and added a 1-click unmount button (`×`) inside `.zs-lf-chip-wrap` alongside the folder chip.
  - Raised per-file text limit to `512 KB` (`2 MB`/send), added `BINARY_MEDIA_EXTS` pre-check **before** the size cap (`binary/media file (use + or drag-drop)`), and excluded binary/media extensions from `@file` autocomplete indexing.
  - Hardened async unmount/remount guards (`mountGen` across `onBeforeSend` / `continueResolveAfterPermission` / send-gate pickers), closed active modals on `/files unmount`, re-checked `isEnabled()` during file reads, and reparented `.zs-lf-chip-wrap` via `parentNode !== bar`.
- **Version Bump (`core/header.js`, `07a_workspace_controller.js`)**: Bumped `@version` and Neofetch `App:` label to `0.4.0-personal.2`.

### Fixed
- **`CountTokens` Direct REST `401`/`403` Circuit Breaker (`core/modules/03_rpc_engine.js`)**: Cached rejected keys in `directCountTokensBadKeys` and tripped `directCountTokensDisabled` when all candidate keys return `401`/`403` (stopping repeated `403` console storms and falling back silently to local `~tok` estimates; automatically re-arms once if a previously unseen API key is sniffed later).
- **Footer Status Chip Label During Generation (`core/modules/07d_cli_shell_ui.js`)**: Distinguished `Preparing`, `Streaming`, and `Max tok` from `Warming` when `statusTone === 'wait'`.
- **Missing `@file` Chip After Reload (`core/modules/16_ext_local_files.js`)**: Re-ran `syncExtensionState()` on `db:ready` (since `ui:mounted` can fire before IDB prefs finish loading) and resumed indexing when re-enabled with an empty index.

---

## [0.4.0-personal.1] - 2027-01-01 *(personal branch)*

### Added
- **Read-Only Local Files (`@file`) & `Copy AGY Handoff` Extension (`core/modules/16_ext_local_files.js`, default OFF `enableLocalFiles`)**:
  - Mount a read-only local folder via Chromium `showDirectoryPicker({ mode: 'read' })` (persisted in IDB `kv` under `local_files:root_v1`; zero disk writes, zero external daemon, zero Native FC schema overhead).
  - Added `@file` composer autocomplete popup (`.zs-lf-at-pop`) mutually excluded with `/ commands`, supporting quoted `@"path with spaces"`, CJK/fullwidth boundary punctuation, IME composition (`isComposing` / `keyCode 229`), and explicit popup close after `Z.perf.insertTextareaText()`.
  - Added live fresh-disk re-read on send (fixed ignore set: `.git`, `node_modules`, `dist`, `build`, `.venv`, `.local`, `__pycache__`, `target`; `256 KB`/file cap, `8 KB` null-byte binary sniff, `4,000` files / depth `12` / `20,000` visited-entry index caps, `12` files & `1 MB` per-send caps, BOM strip + CRLF->LF normalization, and deduplication).
  - Added `#__zero_portal` `[role="dialog"][aria-modal="true"]` 1-click permission re-grant gate modal (with `denied` state switching primary action to `Pick Folder Again`), Folder Manager modal, and `/files [mount | refresh | unmount | status]` slash command (alias `/folder`).
  - Added 1-click `Copy AGY Handoff` button on settled body code cards (suppressed during streaming and inside thoughts) and model turn `···` overflow menu, with dynamic backtick fencing, `SEARCH/REPLACE` / unified diff detection, preceding user-turn file context, and safe inline-code metadata escaping.
- **Minimal Generic Core Hooks (`00_core.js`, `02_idb_store.js`, `03_rpc_engine.js`, `04_markdown.js`, `07d_cli_shell_ui.js`)**:
  - Added `registerCodeCardAction`, `registerBeforeSendHook`, `registerComposerKeydownHook`, and `registerComposerInputHook` registries in `00_core.js` with zero references to Extension 16 in `core/modules/00..11`.
  - Excluded `local_files:` KV prefix from `getStorageOverview()` byte counting in `02_idb_store.js`.
  - Added `masterJob.abortCtrl`, cache-first `store.bodies` lookup before the first `await`, and synchronous-entry `beforeSend` hook execution with clean early-abort cleanup (lock release, status restore, single `rpc:generating` emit, zero ghost user turn, draft preserved) in `03_rpc_engine.js`.
  - Added zero-overhead `codeCardAction` button slot in `04_markdown.js` (`Download`/`Copy` preserved on the right) and composer input/keydown hook dispatch + `closeSlashPop`/`isSlashPopOpen` exposure in `07d_cli_shell_ui.js`.
- **Unit & Browser E2E Coverage**:
  - Added `beforeSend` hook tests in `tests/test_rpc_engine.mjs`, `local_files:` storage-overview skip check in `tests/test_idb_and_prefs.mjs`, and comprehensive Extension 16 boundary/review tests in `tests/test_personal_extensions.mjs`.

### Changed
- **Version Bump (`core/header.js`, `07a_workspace_controller.js`)**: Bumped `@version` and Neofetch `App:` label to `0.4.0-personal.1` on the `personal` branch (`main` stays on `v0.3.0`).

---

## [0.3.0] - 2026-12-31

### Added
- **Thought Step Strip Extension (`core/modules/14_ext_thought_strip.js`, default OFF `enableThoughtStrip`)**:
  - Compact `<= 28px` 1-line jump trail below the thought header extracting heading and standalone bold step markers (skipping fenced code blocks, bounded to 80 KB / 24 steps), with active `k/N` meta, edge gradient fades, overflow `‹`/`›` arrows, shared `ResizeObserver`, and `abGroupId` suppression.
- **Conversation Compaction Extension (`core/modules/15_ext_compact.js`, default OFF `enableCompact`)**:
  - Added `/compact [keep=2]` slash command and per-turn `Compact up to this turn` overflow action (live `findIndex` resolution, zero direct core references).
  - Added `#__zero_portal` Tokyo Night Storm streaming preview/edit modal with token-savings estimate, summarizer model selector, optional focus input, `AbortController` cancel (`Cancelled`/`Blocked`/`Error` disables Apply until manually edited or regenerated), `MAX_TOKENS` warning banner, and `try/catch` apply/fork error banners.
  - Supports two non-destructive actions: `Apply & Hide Above` (marks originals `hidden` with `compactedIntoId`/`preCompactHidden`, inserts `role: 'model'` summary card with `.zs-compact-badge` + `Restore compacted turns` bar) and `Open in New Clean Chat` (keeps original chat untouched, carries over kept/shielded turns).
- **Shared Compaction Integrity Helpers (`core/modules/00_core.js`)**:
  - Added pure `Z.compactLinks` (`getLiveSummaryIds`, `isCompactedIntoLiveSummary`, `syncSummaryCounts`, `healOrphanedCompactedRefs`, `detachCompactedSource`, `restoreCompactedGroup`, `remapCompactionLinks`) plus decoupled `turn:rendered` event.
- **Manual `MAX_TOKENS` Continuation (`core/modules/03_rpc_engine.js`, `06_turn_cards.js`, `01_css_themes.js`)**:
  - Recorded `finishReason` on model turns, set status tone to `wait` on `finishReason === 2`, and added manual `.zs-block-notice.is-max-tokens-card` (`Continue` + dismiss via `Z.rpc.continueMaxTokensTurn()`).
- **Code Execution Tool, `diff`/`output*` Highlighting, Thinking Timer & Error Actions (`02`/`03`/`04`/`06`/`07a`/`07d`/`08`/`09`/`10`)**:
  - Added official `Code Execution` tool toggle and `/tools code`, `diff`/`output`/`output-error` code-card highlighting, live thinking elapsed duration timer, and Error card `Copy error` / `Retry` buttons.
- **GFM Tables, Autolinks, Nested Lists & Pure-Client Export (`04_markdown.js`, `09_export_import.js`, `07d_cli_shell_ui.js`)**:
  - Added multi-backtick inline code spans, escaped pipes, outer-pipeless GFM tables with column alignments, default-ON clickable autolinks/bare URLs (ReDoS-safe linear matching, code/math excluded), and indentation-stack nested lists with `<ol start="N">` continuity.
  - Added `/export [md|md-backup|txt|html|zip|all-zip|pdf]` 6-option format picker, `Sessions` `e export` shortcut, plain-text and printable HTML export (`@media print` pagination inside `.code-block` and `table`), and `#__zero_portal` zip options modal.
- **Local Prompt File Resync (`core/modules/02_idb_store.js`, `07d_cli_shell_ui.js`)**:
  - Added `getKvImmediate`/`deleteKvImmediate` (`prompt_sync:` prefix, excluded from storage overview and atomically cleared on delete) and 1-click Chromium `showOpenFilePicker` `Link file` / `Resync` / `Unlink` controls with non-Chromium `Load file...` fallback.
- **2-Depth Turn Action Overflow Menu (`06_turn_cards.js`, `01_css_themes.js`, `00_core.js`)**:
  - Streamlined turn hover bars to `[Copy · Edit · Hide · (Rerun on latest turn only) · Delete · ···]` with dynamic `syncPrimaryRerunStates()` and a singleton `#__zero_portal` `.zs-turn-more-menu` (`Rerun` on earlier turns, `Branch chat`, `Lock / Unlock` with `ICONS.lock`/`ICONS.lockOpen`, `Hide this & all above`, `Bookmark`, and extension actions).
- **Command Reference & Footer `/? help` (`docs/COMMANDS.md`, `07d_cli_shell_ui.js`)**:
  - Added concise English-only [docs/COMMANDS.md](docs/COMMANDS.md), `/?` alias for `/help`, `/help <command>` filter, and clickable bottom-left `/? help` footer chip alongside `/ commands` and `tab next tab`.
- **Extension Unit Test Suite (`tests/test_extensions.mjs`)**:
  - Added dedicated Node unit tests for built-in default-OFF extensions `14_ext_thought_strip.js` and `15_ext_compact.js`.

### Changed
- **Prompt-Meta `Think:` & Footer/Composer Cleanup (`07d_cli_shell_ui.js`, `07a_workspace_controller.js`, `07c_context_manager.js`, `01_css_themes.js`)**:
  - Moved `Think:` into `.cli-pm-right` beside `Model:` (plain-text button, `XHigh` short label with full tooltip, narrow hint hide), removed duplicate bottom-right `fbModelRightBtn` (`.cli-fb-right` now shows `tokens · ● Ready`), moved `collapseCode` and `hideThoughts` out of the composer into `Settings -> Workspace` and `Context Manager`, shortened `>25K` paste label to `TXT`, clarified `Hide` tooltips (`In context — click to hide` / `Hidden from context — click to show`), and enabled immediate `Tab` / `Shift+Tab` tab cycling when the composer is focused and empty.
- **RPC Hardening & Serialization Safety (`03_rpc_engine.js`, `06_turn_cards.js`, `07c_context_manager.js`, `09_export_import.js`)**:
  - Added `XHIGH` thinking-level wire mapping (`cfg[16] = [1, null, null, "XHIGH"]`), passive `fetch`/`XHR` HTTP `>=400` JSPB error parsing with `429 TPD/RPD` classification, Attempt 0+ `deepCloneJson` and `normalizeSysPart`, default `stopSequences` clearing in `streamRawGenerateContent` (opt-in `preserveStopSequences`), abortable WAA 403 retry backoff, and serialization-only leading `user` anchor (`[Compacted conversation history]`) for leading `role: 'model'` compact summaries (mirrored in Drive `.prompt` export).
  - Hardened `rerunTurn`, `hideAboveFrom`, `syncTurnContextStates`, `eyeBtn`/`shieldBtn`, single/bulk delete, `Reset filters`, `branchChatFrom`, `duplicateChat`, and `md-backup`/ZIP round-trip with `Z.compactLinks`.
- **Readable Standalone `.md` Export Default (`09_export_import.js`)**:
  - Standalone `/export md` now emits readable Markdown (skipping hidden turns/attachments and metadata comments); lossless backup stays in `/export md-backup` and `.zip`.
- **Version Bump (`core/header.js`, `07a_workspace_controller.js`)**: Bumped version to `0.3.0`.

### Fixed
- **Token Cache `0 tok` Poisoning & Refresh (`03_rpc_engine.js`, `10_tokens_context.js`)**: Rejected `null`/`undefined`/boolean/array/`<= 0` token counts before caching in `tokcache_v1`, purged legacy poisoned entries via `parsePositiveTokenCount()`, and fixed `rpc:generating` listener unpacking `{ generating }`.
- **Legacy Stream Width Stuck Left (`02_idb_store.js`, `01_css_themes.js`, `07d_cli_shell_ui.js`)**: Added one-time `migratedCliStreamWidthV1` migration (`1000` -> `1800` / `100%`) and centered `.zs-chat-column` via `margin: 0 auto;`.
- **WAA Background-Tab Warmup Recovery (`03_rpc_engine.js`)**: Paused warmup while hidden, added post-cap focus-return recovery, fixed `probeSessionReady()` `modelsInFlight` typo, and fixed `onBgRecover()` `state.isGenerating`.
- **Prompts Editor & Modal Focus Guards (`07d_cli_shell_ui.js`, `02_idb_store.js`)**: Fixed `prDelBtn` ghost-delete bug, added explicit `'text/markdown'` MIME grouping and first-click `forcePick` on `showOpenFilePicker`, added `ensureDbHandle()` lightweight IDB reopen, fixed footer `/ commands` click-bubbling close + subbar `/new`, and guarded global `Tab`/`Escape` shortcuts inside `[role="dialog"][aria-modal="true"]`, `.zs-ctx-backdrop`, `.zs-lightbox-backdrop`, and `.zs-opdf-backdrop`.

---

## [0.1.0] - 2026-12-24 (Initial Public Release)

### Added
- **Release Docs, Tracked Bundle & Internal Screenshots (`README.md`, `dist/RE-Remake_for_AI_Studio.user.js`, `docs/images/`, `docs/personal/`)**:
  - Set initial public version to `0.1.0`, tracked `dist/RE-Remake_for_AI_Studio.user.js` directly in Git (`.gitignore` exception) for 1-click Tampermonkey raw-URL installation on both `main` and `personal`, and removed GitHub Releases packaging.
  - Refreshed `README.md` with concise English overview, unofficial/ToS/noncommercial disclaimer, 1-click install link, and 7 freshly captured `en-US` mock-harness screenshots (`docs/images/`).
  - Added compact `docs/personal/README.md` (differences from `main`, 1-click `personal` install link, and 2 `en-US` screenshots under `docs/personal/images/`).
- **Footer Session Ready Probe (`● Ready` / `● Warming` / `● Error`) & `/ready` (`/status`) Command (`core/modules/03_rpc_engine.js`, `core/modules/07d_cli_shell_ui.js`, `core/modules/01_css_themes.js`)**:
  - Restored the interactive WAA session warmup/readiness indicator at the right edge of the bottom footer status bar using plain status labels (`Ready` / `Warming` / `Error`) with technical WAA details in the hover tooltip.
  - Added `Z.rpc.probeSessionReady()` and `/ready` (alias `/status`) to probe the WAA token on demand, clear stale errors once warm, and trigger `fetchModels()` if the model list is empty.
- **Pluggable Extension Registry & Auto-Discovery Build (`core/build.mjs`, `core/modules/00_core.js`, `core/modules/07d_cli_shell_ui.js`)**:
  - Updated `core/build.mjs` to validate the 15 core modules (`00_core.js`..`11_pdf_tools.js`) and auto-discover additional sorted modules (`12_ext_*.js`, `13_ext_*.js`) with zero build-file edits.
  - Added `Z.registerSettingsExtension`, `Z.registerSlashCommand`, `Z.registerTurnPairAdapter`, slot-aware `Z.registerComposerAction(fn, { slot: 'beforeSend' | 'beforeAttach' })`, wired `Z.getTopbarActionProviders()`, exposed `Z.rpc.runGenerationCore()` and `Z.ui.openCliPicker()`, and emitted `ui:mounted` after the initial open/close state check.

### Changed
- **Structural Refactoring & Dead Code Removal (13 -> 15 core modules, smaller bundle)**:
  - Split `07a_workspace_controller.js` (`6,545L`) into `07a_workspace_controller.js` (`~2,290L` core controller), `07b_media_and_modals.js` (`~2,220L` media/attachments/editors/Storage/Drive Split/PDF modals), and `07c_context_manager.js` (`~1,008L` Context Manager modal).
  - Renamed `07b_cli_shell_ui.js` to `07d_cli_shell_ui.js`, removed legacy null-stub `uiRefs` (`leftSide`, `reopenNavBtn`, `chatsListBox`, `sidePreview`, `exactMatchCb`, `caseSearchBtn`, etc.) and unused prefs (`leftCollapsed`, `rightCollapsed`, `runSettingsCollapsed`).
  - Removed dead sidebar/preview/settings-modal/light-mode CSS from `01_css_themes.js` and merged `#__zero_css` + `#__zero_cli_css` into a single Tokyo Night Storm stylesheet (`#1a1b26`), reducing the `main` bundle by ~95 KB vs `v0.7.0`.
- **Clean Public `main` Baseline**:
  - Removed Multi-Account Switcher (`/u/N/` picker, `/u`, `enableAccountSwitcher`, `buildAccountSlotUrl`/`buildSwitchAccountUrl`) and A|B Dual Generation (`x2` button, `enableDualGen`, `.zs-turn-pair`/`.zs-ab-*` UI & CSS) from `main` (isolated into standalone extension modules on the `personal` branch).
  - Kept passive `/u/N/` URL preservation and the `linkedDriveOwner` Drive push mismatch confirm guard as safety logic on `main`.
- **Internal-First `CountTokens` Ordering (`core/modules/03_rpc_engine.js`)**:
  - Swapped `countTokensExact()` to invoke Google's internal `countTokensFn` first (avoiding `document.cookie` parsing and SHA-1 hashing during normal operation) and fall back to same-origin Direct REST (`SAPISIDHASH`) only when `countTokensFn` is unavailable or returns `null`.

### Fixed
- Guarded `countTokensExact()` against `Number(null) === 0` so a `null` return from internal `countTokensFn` properly falls back to Direct REST.

---

## [0.7.0] - 2026-12-23

### Added
- **Standard 4-Tab Copilot CLI-Style TUI (`core/modules/07a_workspace_controller.js`, `core/modules/07b_cli_shell_ui.js`, `core/modules/01_css_themes.js`)**:
  - Split `07_workspace_ui.js` into `07a_workspace_controller.js` (controller/state/rendering) and `07b_cli_shell_ui.js` (4-tab CLI shell & Mode Switcher), bringing the modular build to 13 sources.
  - Promoted the Option 4 full-screen 4-tab layout (`Current | Sessions | Prompts | Settings` + `← AI Studio`) with the **Tokyo Night Storm** palette (preserving `#1a1b26` main canvas) to `main` as the standard UI.
  - Added a frameless Neofetch-style boot banner on empty sessions (2-line FIGlet `Small` `Google` / `AI Studio` ASCII art with gradients, live `remake@google-ai-studio` specs, clickable command list, and 2×8 Storm color swatches).
  - Added 3-tier prompt dock with `/` slash-command autocomplete (13 commands including `/exit` as primary return command with `/ais` alias), focus-guarded `Tab`/`Shift+Tab`, `Alt+1..4` tab jumps, and `Ctrl+M` Model Picker.
  - Added full-screen monospace **`Sessions`** table with `Source: All | Local | Linked | Drive | Pinned`, live remote Google Drive prompt browsing, `+ New` / `Import` buttons, and 1:1 keyboard shortcuts (`/`, `↑/↓`, `Enter`, `←/→`, `n`, `r`, `d`, `p`, `u`, `Tab`, `Esc`).
  - Added full-screen 2-pane **`Prompts`** library & real-time editor with `2px` CLI rows and unclipped header actions.
  - Added categorized **`Settings`** view with `Stop sequences` editor wired to RPC `cfg[1]` (`normalizeStopSequences`, max 5) and **7+1 default-OFF opt-in `Extensions`** including `enableCommandPalette` (`Ctrl+K`) and `enableAccountSwitcher` (`/u/N/` slot switcher with `linkedDriveOwner` Drive push mismatch confirm guard and one-shot 30s `sessionStorage` auto-reopen flag `__ais_reremake_reopen_once_v1`).

### Changed
- **Removed Redundant Quick Sidebar**: Removed the collapsible `#__zero_left_rail` (`Ctrl+B`, `Alt+Shift+F`, footer sidebar button) and short-circuited `renderChatsList()` when `!Z.uiRefs?.chatsListBox`, eliminating wasted DOM work now that the `Sessions` tab covers session management.
- **Footer Status Bar & Scroller Chrome**: Removed `Temp:` chip from the bottom footer bar (keeping `Settings > Run Parameters` Temperature default at `null` model default), color-coded `Think:` by tier (`high`/`med`/`low`/`off`), highlighted `Sys:` in cyan, and removed `60FPS` slogans from metadata and UI copy.
- **Slim Overview Ruler Minimap (`core/modules/05_minimap.js`)**: Restyled the opt-in minimap to a thin `12px` track / `4px` uniform overview ruler (`#7aa2f7`, `#565f89`, `#9ece6a`, `#e0af68`), toggled `.has-minimap` right padding, and isolated it below the fixed session sub-bar.
- **Version & Verification**: Promoted `@version` to `0.7.0` (`1,474,274 B`, `-557,667 B` / `-27.4%` vs upstream `2,031,941 B`); verified `21/21` unit tests (`test_rpc_engine.mjs` 11/11, `test_idb_and_prefs.mjs` 10/10), `check_invariants.mjs --strict-no-cyrillic`, Headless Chrome Trusted-Types `S0`–`S5` (`13` PNGs, `0` errors, `0` horizontal overflow at `1440x900` & `900x760`), and `Verify-Project.ps1 -Normalize`.

### Fixed
- **Clipped Model Thoughts & Bottom Output**: Removed the inherited `.zs-scroller` `-webkit-mask-image` / `mask-image` fade mask (`none`) and added `padding-bottom: 36px` on `.zs-chat-column` so content at the bottom of the stream is never erased.
- **Pinned Session Header & Toast Clearance**: Moved the slim `34px` `.cli-session-subbar` outside `.zs-scroller` (leaving only `.zs-chat-column` inside `.zs-scroller`) so the session title, Drive sync chip, and quick commands remain pinned during scrolling, and adjusted `.zs-toast` to `top: 90px` so notifications never overlap secondary bars.
- **Prompts Hover Overlay Blocking Clicks**: Removed `showSidePreview` hover handlers from prompt list items and enforced `#__zero_portal > .zs-side-preview { pointer-events: none !important; }`. Set `.cli-pr-ed-head` to `flex-wrap: nowrap` with `flex: 1 1 0; min-width: 0` on the title input so `Delete` is never clipped.

---

## [0.6.1] - 2026-12-22

### Fixed
- **Drive History Vanishing & Click Redirect (`core/modules/03_rpc_engine.js`, `core/modules/09_export_import.js`)**:
  - Preserved `mimeType: 'application/vnd.google-makersuite.prompt'` in metadata **and** set the multipart media part header to `Content-Type: application/vnd.google-makersuite.prompt` on both `POST` and `PATCH` (preventing Google Drive v3 `PATCH` from resetting `mimeType` to `application/json` and dropping files from AI Studio History).
  - Added `findAiStudioDriveTemplateMeta()` to clone safe structural `appProperties` / `properties` (skipping per-file title/description/count keys, updating `model` when present) from the user's most recent native `.prompt` file so newly pushed prompts match AI Studio's History metadata.
  - Added `cache: 'no-store'` on Drive `GET` helpers (`checkDriveFileAlive`, `listDrivePromptFiles`, `getDriveFileMeta`, `downloadDriveBlob`) to prevent stale reads immediately after Update.
  - Aligned serialized `.prompt` JSON to native proto3-JSON shape (`systemInstruction: { parts: [{ text }] }`, `chunkedPrompt.pendingInputs: [{ text: '', role: 'user' }]`, valid model fallback, merged text attachments per turn) and preserved `/u/N/` prefixes in `Open in AI Studio`.
- **Sync Race Conditions & Deduplication (`core/modules/09_export_import.js`)**: Added synchronous `withDriveSyncLock` (acquired before the first `await`) to block overlapping Push/Pull calls, committed active header titles before Push, blocked Pull during active generation, cleared stale turn-edit/find state on Pull, and updated existing `linkedDriveId` chats in place during `commitParsedChatsBatch()`.

### Changed
- **Non-Duplicate Chat Row Hover Actions & Reordered Menu (`core/modules/07_workspace_ui.js`, `core/modules/02_idb_store.js`)**: Removed the `Chat row quick actions` toggle (`showChatRowQuickActions`), standardized hover buttons to **`[✎ Rename] [🗑 Delete] [⋮ More]`**, reordered `[⋮]` cleanly (`Pin to Favorites`, `Duplicate`, `Export` -> `AI Studio Drive` -> `Move to folder`) without duplicating `Rename`/`Delete`, and retained `Rename`/`Delete` on right-click context menus.
- **Always Open a Fresh Session on Entering RE-Remake (`core/modules/07_workspace_ui.js`)**: Added `ensureFreshSessionOnEnter()`, reusing an existing clean empty root chat to avoid empty-chat spam while still preserving active streams, unsent drafts, or draft attachments.
- **Version & Verification**: Bumped `@version` to `0.6.1` (`1,380,940 B`, `-651,001 B` / `-32.0%` vs upstream `2,031,941 B`); expanded unit tests to `19/19` passing (including synchronous concurrency lock, `mimeType`+`appProperties` `POST`/`PATCH`, and fresh-session entry) and browser mock `S0`–`S5` (`16` PNGs, `0` errors).

---

## [0.6.0] - 2026-12-22

### Added
- **Manual Native AI Studio Drive Pull/Push (`core/modules/03_rpc_engine.js`, `core/modules/09_export_import.js`)**:
  - Added `findAiStudioDriveFolderId()` (locale-proof resolution via existing `makersuite.prompt` `parents[0]`, `'Google AI Studio'` folder fallback, or root fallback) and `saveDrivePromptFile()` (multipart `POST` create with `parents` / `PATCH` update without `parents`, `401` retry, dead-ID fallback).
  - Added `getCurrentNativeDrivePromptId()`, `serializeToNativeAiStudioPromptAsync()` (maps `safetySettings` enums, `runSettings`, `systemInstruction`, text attachments, Drive media upload/reuse, thoughts, skips hidden turns), `pushChatToDrive()`, `pullDrivePromptById()` (update-in-place with confirm or import new linked chat), `unlinkChatDrive()`, and `openLinkedInNativeAiStudio()`.
  - Preserved `linkedDriveId` / `linkedDriveSyncedAt` during Drive imports (`makeImportedChatRecord`, `importDrivePromptEntries`).
- **Header Drive Sync Popover & Per-Chat Action Menu (`core/modules/07_workspace_ui.js`, `core/modules/01_css_themes.js`)**: Added header Drive Sync icon (`is-linked` indicator when linked), linked Drive row badge (`.zs-item-drive-mark`), top AI Studio Drive actions + bottom `Delete chat` inside per-chat `⋮` menu, and `Pull Current AI Studio Chat` when on `/prompts/<driveId>`.

### Changed
- **Compact Chat Row Hover Actions**: Reduced left-rail `.zs-chat-nav-item .zs-nav-actions` from 6 crowded buttons to `[★] [🗑] [⋮]` by default, and added `Chat row quick actions` (`showChatRowQuickActions`, default `true`) under `Workspace options -> General & Display` to toggle down to `[⋮]` only.
- **Version & Verification**: Bumped `@version` to `0.6.0` (`1,369,346 B`, `-662,595 B` / `-32.6%` vs upstream `2,031,941 B`); expanded unit tests to `18/18` passing and browser mock E2E `S0`–`S5` (`16` PNGs, `0` errors). Live Google Drive OAuth write-scope and native `.prompt` acceptance remain `UNTESTED` pending live AI Studio verification.

---

## [0.5.0] - 2026-12-22

### Changed
- **Userscript Metadata & Version Scheme (`core/header.js`, `tests/check_invariants.mjs`)**: Rewrote `==UserScript==` metadata block with independent `@namespace RE-Remake-AI-Studio`, SemVer `@version 0.5.0` (replacing `2.0.0-re.1`), updated `@description`/`@author`/`@copyright`, and removed upstream `@homepageURL`/`@supportURL` while preserving verbatim `PolyForm-Noncommercial-1.0.0` license terms and upstream `Required Notice:`. Tightened `check_invariants.mjs` to enforce the new directives and reject legacy `2.0.0-re` versions or upstream support/homepage URLs.
- **Independent Mode Switcher (`CP 5-1`, `CP 5-2`)**: Replaced Phase 4 hybrid DOM surgery (`html.ais-re-active`, `ms-chunk-editor > :not(#__zero_root)`, `#__zero_nav_chats` inside `ms-navbar-v2`, CSS hiding of `History`/modalities/promo, `history.pushState`/`replaceState` monkey-patching) with a standalone full-viewport 3-column overlay (`#__zero_root` with `#__zero_left_rail` + center + `#__zero_right_host`). Boots into 100% pure native Google AI Studio with a top-left `RE-Remake` launcher docked as the first child of `ms-navbar-v2 nav` (automatic fixed top-left floating chip fallback when collapsed or missing), toggled via `Alt+Shift+R` or the matching top-left `← AI Studio` button with zero reload and preserved drafts/scroll.
- **Strict Isolation & Portal Stacking**: Gated workspace shortcuts (`Alt+Shift+F`, `Alt+Shift+S`, `Escape`, `Ctrl/Cmd+ArrowUp/Down`), click handlers, and selection popups behind `Z.uiState.workspaceOpen` so native AI Studio is unaffected while closed. Added opt-in `autoOpenWorkspace` (default `false`) under `Workspace options -> General & Display` and `Alt+Shift+R` under `Shortcuts`. Moved confirmation dialogs (`Z.confirm`), toasts (`showToast`), and named text editor modals (`openNamedTextEditorModal`) onto `#__zero_portal` with aligned modal z-index layering (`2147483645`/`2147483646`) and `#__zero_portal > .zs-toast { pointer-events: none; }`.
- **Bundle & Verification**: Built `dist/RE-Remake_for_AI_Studio.user.js` (`1,345,130 B`, `-686,811 B` / `-33.8%` vs upstream `2,031,941 B`); updated `tests/test_idb_and_prefs.mjs` (`16/16` passing with `tests/test_rpc_engine.mjs`) and `.local/sandbox/run_browser_s1_s5.mjs` (`S0`–`S5` headless Chrome Trusted-Types PASS, 15 PNGs, 0 errors, uniform 3-column Dark/Light contrast).

---

## [Unreleased] *(Earlier Phase 1–4 Milestones)*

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

## [0.0.1] - 2026-12-18 (Project Foundation)

### Added
- Initialized Dual-Zone Profile A structure (`Public Root` + gitignored `.local/`), `.gitattributes`, `.gitignore`, `AGENTS.md`, `README.md`, `docs/REFERENCES.md`, and `tests/Verify-Project.ps1`.
- Documented upstream `Remake for AI Studio` `v2.0.0` 15-module architecture, `ListModels` RPC breakage analysis, and TrustedHTML/CSP compatibility notes in `docs/REFERENCES.md`.
- Archived pre-Remake reference specs/URLs and upstream `v2.0.0` baseline files under gitignored `.local/legacy/`.
