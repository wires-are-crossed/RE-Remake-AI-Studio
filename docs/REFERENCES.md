# Reference Knowledge Base (RE-Remake-AI-Studio)

---

## 1. Upstream Dependencies & Reference Builds

### Primary Upstream
| Tool | Official URL | Tested Reference Build | License | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Remake for AI Studio | `https://github.com/darthalex2014/Remake-For-Ai-Studio` | `v2.0.0` (`main` blob `b9def74`, 38,135 lines / ~2.0 MB) | `PolyForm-Noncommercial-1.0.0` | Primary upstream baseline; preserve `Required Notice:` and noncommercial license terms on any derivative build. |

### Historical Reference Scripts (Archived URLs Only — Pre-Remake Inspiration)
* **Conversation/Chat Markdown Export (XHR-DOM)**: `https://greasyfork.org/en/scripts/557309-google-ai-studio-conversation-chat-markdown-export-download-xhr-dom`
* **Google AI Studio - Ultimate Optimizer UI**: `https://greasyfork.org/en/scripts/578144-google-ai-studio-ultimate-optimizer-ui/code`
* **Lag Fix UserScript Gist (`soitgoes-again`)**: `https://gist.github.com/soitgoes-again/e83e8cb91578d28ee3a207d900aed69e`
* **Chat Trimmer (`amirhosseinghanipour`)**: `https://github.com/amirhosseinghanipour/google-ai-studio-userscript/blob/main/google-ai-studio-chat-trimmer.user.js`
* **Reddit Discussion Thread (`r/GoogleAIStudio`)**: `https://www.reddit.com/r/GoogleAIStudio/comments/1psw9me/enhancing_google_ai_studio_with_userscripts/`

---

## 2. Verified Technical Notes & Platform Quirks

### 2.1 Upstream Bundle Architecture (`v2.0.0`)
The upstream repository publishes a single bundled userscript (`Remake_for_AI_Studio.user.js`, `@grant none`, `@run-at document-start`) concatenated from 15 IIFE modules communicating via `window.__aisZero` and `localStorage` key `ais_zero_v1_toggles`:

| Module | Lines (in `v2.0.0`) | Line Count | Size | Functional Scope |
| :--- | :--- | ---: | ---: | :--- |
| `00_core.js` | `L116-L801` | 686 | 31.8 KB | Core event bus (`window.__aisZero`), module registry/toggles, TrustedHTML-safe `h()` DOM builder, SVG icons |
| `01_css_themes.js` | `L802-L2667` | 1,866 | 223.0 KB | Base styles + Theme Studio + AI Studio palette |
| `02_idb_store.js` | `L2668-L5054` | 2,387 | 84.5 KB | IndexedDB persistence (`chats`, `chat_bodies`, `prompts`, `kv`) |
| `03_rpc_engine.js` | `L5055-L8147` | 3,093 | 121.5 KB | Zero-Site RPC engine (`Ey`, `AA`, WAA warmup, original Google DOM wipe, Drive/STT/Token APIs) |
| `04_markdown.js` | `L8148-L9640` | 1,493 | 64.4 KB | TrustedHTML-safe Markdown renderer, syntax-highlighted code blocks, thought blocks |
| `05_minimap.js` | `L9641-L10388` | 748 | 28.9 KB | Canvas minimap scrollbar & turn navigation tooltip |
| `06_turn_cards.js` | `L10389-L12837` | 2,449 | 100.2 KB | Message turn cards, inline turn editor, live streaming updates |
| `07_workspace_ui.js` | `L12838-L21875` | 9,038 | 367.6 KB | Workspace layout, sidebars, settings modal, prompt manager, theme studio UI |
| `08_perf_antilag.js` | `L21876-L24485` | 2,610 | 99.0 KB | Large-input anti-lag (10M-100M chars) and lazy chat hydration (1000+ turns) |
| `09_export_import.js` | `L24486-L26601` | 2,116 | 85.1 KB | Markdown chat/prompt export & import + ZIP archive support |
| `10_tokens_stt.js` | `L26602-L28595` | 1,994 | 76.0 KB | Exact token counting (`CountTokens`), code block collapse (`10+10`), thought hiding, voice input (STT) |
| `11_pdf_tools.js` | `L28596-L30801` | 2,206 | 84.2 KB | Pure-JS PDF first-page WebP preview & auto-splitting (`<=900` pages / size caps) |
| `12_builtin_bg.js` | `L30802-L30837` | 36 | 310.8 KB | Embedded base64 default wallpapers |
| `13_image_gen.js` | `L30838-L34204` | 3,367 | 135.2 KB | Image generation studio, background generator, selection/turn actions, auto-art |
| `14_speech_tts.js` | `L34205-L38135` | 3,931 | 166.4 KB | Speech Studio (70 voices), AI Script Director, streaming AudioContext PCM TTS |

Key bloat takeaway: ~612 KB comes from `12_builtin_bg.js` + `13_image_gen.js` + `14_speech_tts.js` alone, and ~590 KB comes from `07_workspace_ui.js` + `01_css_themes.js`.

### 2.2 Zero-Site RPC Engine (`03_rpc_engine.js`) & `ListModels` Breakage
* **Root Cause (Upstream Issue #4)**:
  * `scanNs()` scans `window.default_MakerSuite` for a function whose source contains `'MakerSuiteService/ListModels'` to set `state.listModelsFn` and `state.listModelsKey`, then derives `state.lmReqCls`, `state.qmFn`, and `state.modelProtoCls`.
  * When Google removes or relocates the standalone `ListModels` helper in a new AI Studio bundle, `fetchModels()` returns early silently (no console errors), leaving `state.models` empty.
  * `renderModelSelect()` falls back to a single item (`prefs.modelId`, e.g., `gemini-4-hydrogen`), and `renderThinkingLevelSelect()` disables the dropdown with `'Default (fixed)'` because `getModelMeta(prefs.modelId)` returns `null`.
* **`GetModel` Descriptor Fallback & Hardening Requirements**:
  * A temporary hotfix can synthesize a `/ListModels` RPC descriptor by intercepting `dy` through `liveFy.getModel` (`GetModelRequest` and `ListModelsRequest` are both empty proto3 messages serializing to `[]` in JSON-wire format).
  * For a durable fork/upstream fix, the following 6 hardening items are required:
    1. **Avoid hardcoded Closure-minified keys**: Do not rely on `gmDesc.J` (serializer) or `gmDesc.aa` (deserializer); resolve them dynamically from `gmDesc` properties/constructor.
    2. **Check `findFyRpcMethod('ListModels')` first**: `03_rpc_engine.js` already provides `findFyRpcMethod()`; check `fyCls.prototype` before synthesizing from `GetModel`.
    3. **Safe `getModel` probing**: Require an explicit `_.` namespace property call (`return\s+_\.([\w$]+)\(`), invoke `getModel` on a transport-less dummy object (`Object.create(Object.getPrototypeOf(fy))`), and attach `.catch(() => {})` to avoid live network calls or unhandled rejections.
    4. **Guard `state.lmReqCls` against partial matches**: In `scanNs()`, `.resolve()...entries()` can match an unrelated class when `state.listModelsKey` is empty; ensure fallback descriptor `requestType` stays aligned.
    5. **Normalize URL & binary payloads**: Strip trailing `/` from `base`, ensure leading `/` and `/ListModels` suffix on `lmName`, and handle `ArrayBuffer` alongside `Uint8Array`/string in `parseRaw`.
    6. **Backoff on `hookScanTimer`**: Avoid repeating `getModel` probing or `ListModels` calls every 50 ms if `ensureListModelsFallback()` fails or `fetchModels()` resets `state.modelsFetched = false` on error.
* **Critical Downstream Dependency (`state.modelProtos`)**:
  * `countTokensExact()` and `countMediaTokensExact()` pass actual `Model` proto instances from `state.modelProtos` directly into Google's `countTokensFn`. Deserializing valid `Model` proto instances (not just flat UI arrays) must be preserved and verified in live AI Studio.

### 2.3 TrustedHTML / CSP & Browser Compatibility Quirks
* **TrustedHTML / CSP**: Google AI Studio enforces Trusted Types / strict CSP. Never use `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `eval`, or `new Function`; build all nodes with `document.createElement` / `h()`, `textContent`, and `replaceChildren()`.
* **Iframe Isolation**: Keep `if (window.top !== window.self) return;` at the IIFE entry so embedded iframes never mount duplicate UIs or double-hook RPC transports.
* **Collapsed Content & Regex Portability**: Prefer `textContent` over `innerText` when extracting collapsed code blocks or hidden thought panels (`innerText` returns empty strings under `display: none`). Avoid JS regex lookbehind (`(?<=...)`) if targeting older WebKit/Safari engines.

### 2.4 Upstream `v2.0.0` Hardcoded RPC Parameters, Prompt Reset & Storage Quirks
* **Hardcoded Generation Config & Safety Settings (`03_rpc_engine.js`)**:
  * `buildGenerationConfig()` (`L6821-L6852`) ignores `prefs.temperature` and `prefs.topP`, using model defaults (`meta?.defaultTemp ?? 1`, `meta?.defaultTopP ?? 0.95`), prioritizes `meta?.maxOutTokens` over `prefs.maxOutputTokens`, and hardcodes `mediaResolution = 3` (High) in `cfg[17]` whenever capability `43` is present.
  * `L7192` hardcodes all four safety categories (`7, 8, 9, 10`) to threshold `5` (`BLOCK_NONE` / Off) with no UI exposure.
  * `runSettingsCollapsed` defaults to `true` (`02_idb_store.js`, `07_workspace_ui.js` `L21365-L21407`), hiding Thinking Level and Tools behind a collapsed header.
* **System Prompt Reset on New Chat (`07_workspace_ui.js`)**:
  * `createNewChatHelper()` (`L13847`) hardcodes `systemPromptId: null`, resetting the user's selected system prompt whenever a new chat is created.
* **Local IndexedDB Storage & Google Drive API Scope (`02_idb_store.js`, `03_rpc_engine.js`)**:
  * All chats, prompts, folders, and local media blobs live in browser IndexedDB (`ais_zero_db_v1`, version `2`).
  * `03_rpc_engine.js` already implements Google Drive OAuth and REST helpers (`getDriveBearerToken`, `uploadBlobToDrive`, `listDrivePromptFiles`, `getDriveFileMeta`, `downloadDriveBlob`, `deleteDriveFile`) for SHA-256 deduplicated media uploads and reading native AI Studio Drive chats, while omitting Drive write-sync for chats.
* **PDF Size & Page Limits (`11_pdf_tools.js`)**:
  * Enforces a `900`-page split margin below Gemini's `1,000`-page hard limit and caps payload sizes at `24 MB` (local inline) / `48 MB` (Google Drive).
* **Userscript Auto-Update & Localization Pitfalls**:
  * Upstream headers set `@downloadURL` and `@updateURL` pointing to upstream `main`; derivative builds must remove or replace them to prevent Tampermonkey from overwriting local modifications.
  * Upstream `07_workspace_ui.js` contains untranslated Russian UI strings (e.g., `L20433`, `L20522`) that should be localized to English in public builds.

### 2.5 Upstream RP Edition (`v1.0.1`) RPC & IndexedDB Findings
* **Overview**:
  * The upstream sibling build `Remake_for_AI_Studio_RP_Edition.user.js` (`v1.0.1`, ~1.71 MB, 46 esbuild modules) rebuilds the Zero-Site RPC + anti-lag core into a text-only SillyTavern/RisuAI-style roleplay frontend.
  * It drops general-purpose features (PDF tools, Google Drive media upload, Google Search/URL Context, multimodal attachments) while adding `@grant GM_xmlhttpRequest` / `@grant unsafeWindow` / `@connect *` (external API providers) and `Showdown` + `DOMPurify` + `adobe-css-tools` (introducing 8 `.innerHTML` sites).
  * Its internal AI Studio RPC path still hardcodes `temperature` / `topP` to model defaults and sends the same four safety categories (`7, 8, 9, 10 -> 5`). What it labels "jailbreak" is limited to the standard SillyTavern post-history prompt slot, bundled text presets, and API `safetySettings` (`BLOCK_NONE` + `HARM_CATEGORY_JAILBREAK` on external Gemini API calls).
* **Reusable RPC & IDB Patterns** (`userscript/rpcDirect.js`, `userscript/idbStore.js`):
  1. **Passive `ListModels` Sniffer + `dyFn` Capture + Retry Backoff**: Watches `XMLHttpRequest`/`fetch` for `ListModels`/`ListAvailableModels` responses (JSON and 5-byte gRPC-web base64 frames), wraps `dyFn` inside `getModel` to capture `{ url, reqCtor, respParser }`, and retries with `modelsRetryCount` backoff (350 ms / 650 ms, up to 3 attempts). Complements the `GetModel` synthesis fallback in Section 2.2, which RP Edition omits.
  2. **Direct REST `CountTokens`**: `POST`s directly to `MakerSuiteService/CountTokens` using a computed `SAPISIDHASH` header (from `SAPISID` cookie) and `X-Goog-Api-Key` (`WIZ_global_data.WIu0Nc` or sniffed headers) with 401/403 candidate rotation and `countTokensFn` fallback. Covers text only; media attachments still require `countMediaTokensExact`.
  3. **240-Second Stream Stall Watchdog**: Resets a 4-minute timer on each stream `data` chunk and cancels silent hangs with a non-retryable (`noRetry`) error.
  4. **Thinking `OFF (6)` Auto-Fallback & Model Filter**: Marks `supportsThinkingOff = false` and retries as `minimal` when level `6` triggers HTTP 400/Invalid errors; filters models using protobuf fields `74`/`27` (`_strictPass`) with a graceful fallback if fewer than 2 Gemini models pass.
  5. **Cold WAA Detection**: Tracks `event.isTrusted` (`seenTrustedInput`) and WAA token growth (`warmupDelta >= 45` or token length `> 1530`) to distinguish cold-WAA 403 responses from retryable errors.
  6. **Safe Legacy DB Probing & Multi-Tab Hygiene**: Checks `indexedDB.databases()` before opening `ais_zero_db_v1` in `readonly` mode (preventing accidental creation of an empty legacy DB on fresh browsers) and attaches `db.onversionchange` to avoid multi-tab upgrade deadlocks.

### 2.6 Live Google AI Studio (`v3/v4`) Native Shell & Reference Script UI Patterns
Observed read-only on `https://aistudio.google.com/prompts/new_chat` (2026-12-21):
* **Zoneless Angular & `wipeOriginalSite()` Independence**:
  * `typeof window.Zone === 'undefined'` (`Boolean(window.Zone && window.Zone.__symbol__) === false`). Because Angular runs zoneless, keeping the native `app-root` / `ms-app` / `ms-navbar-v2` shell and Google stylesheets intact does not introduce Zone.js change-detection overhead on custom 60FPS Playground scrolling or typing.
  * In `03_rpc_engine.js`, Direct RPC does not require deleting `app-root`/`ms-app` (`state.siteWiped` is only used as a hook-scan guard). Route-gating the custom Playground to `/prompts/*` allows native `/billing`, `/apps`, `/library`, `/docs`, and API key flows to work unmodified.
* **Verified Native DOM Skeleton & Routes**:
  * Root shell: `app-root` -> `ms-app` -> `div.banner-and-app-container` -> `div.makersuite-layout` containing `ms-navbar-v2` (left rail) and `div.layout-wrapper[role="main"]`.
  * Left navigation (`ms-navbar-v2`, `220px` expanded, collapses to `1px` and injects `button[aria-label="Open navigation menu"]` into `ms-header`):
    * Hover flyout popups render in `.cdk-overlay-container > div.cdk-overlay-popover ... > div.nav-flyout-panel.compact` (`rgba(30,30,30,0.92)`, `border-radius: 16px`).
    * Verified route links: `/prompts/new_chat` (Playground), `/library` (History), `/apps` (New app / My apps / Gallery), `/billing` (Dashboard), `/docs` (Documentation).
  * Playground workspace (`ms-prompt-renderer` -> `ms-chunk-editor`):
    * Main column: `section.chunk-editor-main` -> `ms-playground-toolbar` (`ms-header` with `.toolbar-left` and `.toolbar-right` / `.overflow-menu-wrapper`), `div.chat-container`, `footer` -> `ms-prompt-box`.
    * Right panel: `ms-right-side-panel` (`300px`) -> `div.content-container` -> `ms-run-settings` -> `div.scrollable-area` -> `ms-prompt-run-settings` *(note: direct-child `ms-right-side-panel > ms-run-settings` selectors fail due to the intermediate wrapper)*.
  * **Route-Swapped Left Navigation (`ms-navbar-v2`, verified 2026-12-22)**:
    * `ms-navbar-v2 > .nav-content > nav` keeps `div.navbar-header` (logo + collapse button) and `div.bottom-actions` (`ms-navbar-footer`: `What's new` dialog, `Settings` 8-item menu, `Search (Ctrl /)`, `Get API key`, and `ms-account-switcher`) mounted across Playground, Dashboard, and Documentation routes, while dynamically swapping `ms-nav-items-v2`.
    * `Dashboard >` target `href` varies per account (`/billing` or `/api-keys`) and swaps `ms-nav-items-v2` into a nested Dashboard sub-navigation (`API keys`, `Projects`, `Usage`, `Rate limit`, `Spend`, `Billing`, `Agents`, `Logs`, `Changelog`) with a top back link (`href="/prompts/new_chat"`).
    * `Documentation >` (`href="/docs"`) swaps `ms-nav-items-v2` into the Docs tree with no explicit back button; clicking the top-left logo (`href="/prompts/new_chat"`) performs an in-document SPA return.
  * **System instructions**: Placed inside `ms-prompt-run-settings` directly below `ms-model-selector` as `ms-system-instructions-panel > button.system-instructions-card`. Opens a full-height right-side sliding overlay drawer (`ms-sliding-right-panel`, blurred backdrop, preset combobox `+ Create new instruction`, Title + Delete, multiline textarea).
  * **Advanced settings**: Expandable section inside `ms-prompt-run-settings` with `button[data-test-id="advancedGroupHeader"]`, `div[data-test-id="mediaResolution"]`, `div.settings-item.safety-settings`, and `div.advanced-settings` (`ms-stop-sequence-input`, `div.settings-item.output-length`).
* **Native CSS Design Tokens (`Inter, sans-serif`, `light-dark()`)**:
  * `--color-v3-surface`: `light-dark(#fcfcfc, #191919)`
  * `--color-v3-surface-container`: `light-dark(#fff, #1f1f1f)`
  * `--color-v3-surface-container-high`: `light-dark(#f7f7f7, #252525)`
  * `--color-v3-surface-container-highest`: `light-dark(#f3f3f3, #2a2a2a)`
  * `--v4-composer-bg-primary`: `light-dark(#fff, #282828)`
  * `--color-v3-outline-var`: `light-dark(rgba(28,28,28,0.06), #262626)`
  * `--color-v3-outline`: `light-dark(rgba(28,28,28,0.17), #333)`
  * `--color-v3-text`: `light-dark(#1c1c1c, #d4d4d4)`
  * `--color-v3-text-var`: `light-dark(rgba(28,28,28,0.68), #8c8c8c)`
  * `--v4-composer-send-bg` / `-fg`: `light-dark(#1c1c1c, #f1f3f5)` / `light-dark(#fff, #141416)`
* **Reference Userscript UI Injection Patterns** (verified from public source):
  * GreasyFork `557309` (Markdown Export v3.5): injects a single icon button into `ms-playground-toolbar .toolbar-right` right before `.overflow-menu-wrapper`.
  * `soitgoes-again` Gist v4.0: injects a single toggle button into `div.right-side` opening a compact popup.
  * GreasyFork `578144` (Ultimate Optimizer UI v5.17): renders two minimal bottom floating buttons plus a compact popup.
  * `amirhosseinghanipour` Chat Trimmer: zero injected UI controls.

### 2.7 Google Drive v3 Prompt Sync & Native `.prompt` Schema Quirks
Verified against live Google AI Studio History and Drive v3 REST API (`v0.6.0`–`v0.6.1`, 2026-12-22):
* **Multipart `PATCH` `mimeType` Overwrite Trap**:
  * Calling `PATCH /upload/drive/v3/files/{id}?uploadType=multipart` without `mimeType` in the JSON metadata part and with `Content-Type: application/json` on the media part silently resets the Drive file's `mimeType` to `application/json`.
  * Files whose `mimeType` changes from `application/vnd.google-makersuite.prompt` immediately vanish from Google AI Studio History and fail to open via `/prompts/{id}`.
  * Both the JSON metadata part (`mimeType`) and the multipart media part header (`Content-Type`) MUST specify `application/vnd.google-makersuite.prompt` on both `POST` and `PATCH`. Include `parents` on `POST` only and omit `parents` on `PATCH`.
* **Structural `appProperties` / `properties` Template Cloning**:
  * Newly created `.prompt` files should clone safe structural `appProperties` and `properties` keys from the user's most recent native `.prompt` file (skipping per-file title, description, or counter keys and updating `model` when present) so Drive History metadata aligns with native AI Studio saves.
* **Native `.prompt` Proto3-JSON Payload Shape**:
  * Use `systemInstruction: { parts: [{ text }] }` rather than a bare string, include `chunkedPrompt.pendingInputs: [{ text: '', role: 'user' }]`, guard `runSettings.model` with a valid fallback model ID, and merge text attachments cleanly into the owning turn.
* **Fresh Reads, Multi-Account URLs & Sync Lock Ordering**:
  * Pass `cache: 'no-store'` on Drive `GET` calls (`list`, `get`, `download`, liveness check) to avoid stale reads immediately after a `PATCH` update.
  * Preserve `/u/N/` account path prefixes when constructing native AI Studio URLs (`https://aistudio.google.com/u/N/prompts/{driveId}`) for multi-account browser sessions.
  * Acquire concurrency locks (e.g., `withDriveSyncLock`) **synchronously before the first `await`** so overlapping Push/Pull invocations cannot both pass the guard before yielding.

### 2.8 `v0.7.0` CLI TUI Architecture & CSS/DOM Quirks
Verified during Phase 6 implementation and live AI Studio review (`v0.7.0`, 2026-12-23):
* **Inherited Scroller Fade Mask Clips Bottom Output**:
  * Base styles originally applied a bottom fade mask (`-webkit-mask-image` / `mask-image: linear-gradient(..., transparent ...)`) on `.zs-scroller` sized to `--ais-composer-h` because the composer floated over the scroller.
  * In a CSS grid layout where the composer sits in a separate row *below* `.zs-scroller`, that leftover mask erases the bottom ~112px of model thoughts and final output. Override both `-webkit-mask-image: none; mask-image: none;` and keep explicit bottom breathing room (`padding-bottom: 36px` on `.zs-chat-column`).
* **Portal `pointer-events` Specificity Trap**:
  * `#__zero_portal > * { pointer-events: auto; }` overrides a plain class selector `.zs-side-preview { pointer-events: none; }`, allowing hidden or misplaced preview popups to intercept clicks across underlying panes.
  * Match or exceed parent specificity (`#__zero_portal > .zs-side-preview { pointer-events: none !important; }`) and remove unused hover previews rather than positioning them against hidden panels.
* **Keep `.zs-scroller` Pure (`chatCol` Only)**:
  * Placing header bars inside `.zs-scroller` causes them to scroll away and shifts `offsetTop` math for `05_minimap.js`, `08_perf_antilag.js`, and `stepTurnNavigation`. Keep fixed top chrome (e.g., the `34px` `.cli-session-subbar`) as a sibling grid row above `.zs-chat-stage` so `.zs-scroller` contains solely `.zs-chat-column`.
* **One-Shot Post-Redirect Reopen Under `@grant none`**:
  * Switching Google account slots (`/u/N/`) triggers a full page navigation, resetting in-memory workspace state. Writing a short-TTL (30s) `sessionStorage` flag (`__ais_reremake_reopen_once_v1`) before setting `location.href` and consuming/removing it immediately on boot reopens the workspace once without changing the user's persistent `autoOpenWorkspace` default.

### 2.9 Refactored Core Extension Hooks, `CountTokens` Fallback Order & Session Ready Probe
* **`CountTokens` Internal-First Ordering (`03b_rpc_drive_tokens.js`, split from `03_rpc_engine.js`)**:
  * `countTokensExact()` calls Google's internal `state.countTokensFn` first (avoiding `document.cookie` parsing and WebCrypto SHA-1 hashing on normal runs) and falls back to same-origin Direct REST (`MakerSuiteService/CountTokens` with `SAPISIDHASH` + `X-Goog-Api-Key` candidate rotation) only when `countTokensFn` is unavailable, returns `null`/`undefined`, or throws a non-429 error. Guard against `Number(null) === 0` before coercing `countTokensFn` results.
* **Session Ready Probe (`Z.rpc.probeSessionReady()`, `03a_rpc_hooks_waa.js`)**:
  * Exposes an explicit user-triggered WAA token probe (clicking the footer `● Ready` / `● Warming` / `● Error` chip or running `/ready` / `/status`) that checks `state.waaTokenFn`, updates `waaReady`/`statusTone`/`statusText`, clears stale `errorText` once warm, and retries `fetchModels()` if the model list is empty.
* **Auto-Discovered Extension Architecture (`core/build.mjs`, `00_core.js`)**:
  * `core/build.mjs` validates the `20` required core modules (`00_core.js`..`11_pdf_tools.js`, with `03` split into `03a_rpc_hooks_waa.js`, `03b_rpc_drive_tokens.js`, `03c_rpc_generation.js` and `07` split into `07a_workspace_controller.js`, `07b_media_and_modals.js`, `07c_context_manager.js`, `07d_cli_sessions_tab.js`, `07e_cli_prompts_tab.js`, `07f_cli_settings_tab.js`, `07g_cli_shell_ui.js`) and automatically appends sorted extra modules (`12_ext_account_switcher.js`..`16_ext_local_files.js`, all default OFF).
  * Extensions register cleanly without patching core modules via `Z.registerSettingsExtension`, `Z.registerSlashCommand`, `Z.registerTopbarAction`, `Z.registerComposerAction(fn, { slot: 'beforeSend' | 'beforeAttach' })`, `Z.registerComposerInputHook`, `Z.registerComposerKeydownHook`, `Z.registerBeforeSendHook`, `Z.registerThoughtDecorator`, `Z.registerTurnAction`, and `Z.registerTurnPairAdapter`. `Z.rpc.runGenerationCore({ createTargets, ... })` provides the reusable streaming transport core for multi-target generation extensions.

### 2.10 Verified `v0.3.0` RPC, Token & Compaction Quirks
* **`XHIGH` Thinking-Level Wire Mapping (`03a_rpc_hooks_waa.js`, `03c_rpc_generation.js`)**:
  * Verified live on `models/gemini-helium`: `XHIGH` serializes into `cfg[16] = [1, null, null, "XHIGH"]` (internal levels `5` / `7` map to the `"XHIGH"` wire string).
* **Closure JSPB Ownership Mutation Guard (`03c_rpc_generation.js`)**:
  * On Attempt 0+ (both `runGenerationCore` and `streamRawGenerateContent`), reusing uncloned input arrays across `buildReq(null)` -> `zaFn(req1)` -> `buildReq(tok)` triggers Closure JSPB internal ownership collisions (`Error: L` inside `zaFn`). Deep-clone request inputs (`deepCloneJson`) and filter empty/whitespace-only system parts (`normalizeSysPart`) on every attempt.
* **`CountTokens` Non-Positive Cache Poisoning Guard (`03b_rpc_drive_tokens.js`, `10_tokens_context.js`)**:
  * Reject `null`, `undefined`, empty strings, booleans, arrays, and `<= 0` token counts for non-empty text before writing to `tokcache_v1` so failed internal `countTokensFn` calls fall through to Direct REST instead of poisoning cached token totals with `0`.
* **Serialization-Only Leading `user` Anchor for Compact Summaries (`03c_rpc_generation.js`, `09_export_import.js`)**:
  * Keeping compaction summary turns stored as `role: 'model'` avoids consecutive `user` turns or bypassed empty-input checks. When a `role: 'model'` compact summary is the first active turn in an outgoing payload, synthesize a leading `user` anchor (`"[Compacted conversation history]"`) only during serialization (and Drive `.prompt` export) so MakerSuite never rejects a leading `model` turn with HTTP 400 and DB/UI state stays unmutated.

### 2.11 Verified `v0.4.0` Structural Split, `CountTokens` Circuit Breaker & Read-Only `@file` Quirks
* **One-Shot Non-Enumerable Module Boot Bridges (`03a`–`03c`, `07d`–`07g`)**:
  * `03a_rpc_hooks_waa.js` shares internal helpers (`unwrapVal`, `getAaReadyPromise`, `cleanupWaaWarmupMonitor`, `normalizeBaseUrl`, `parseJsonWireRaw`, `isRateLimitErr`, `directCountTokensProbe`, `startEngine`) with `03b_rpc_drive_tokens.js` and `03c_rpc_generation.js` via a non-enumerable `Z.__rpcBoot` descriptor that `03c` deletes unconditionally in a `finally` block (including early returns and missing-`03b` prerequisite exits) before registering `03c_rpc_generation`, so zero internal helpers leak onto `window.__aisZero` or `Z.rpc`.
  * `07d_cli_sessions_tab.js`, `07e_cli_prompts_tab.js`, and `07f_cli_settings_tab.js` register tab builders on a non-enumerable `Z.uiCtrl._cliTabs` object that `07g_cli_shell_ui.js` reads and deletes in `finally` before registering `07g_cli_shell_ui` (and only after confirming all three tab modules loaded).
* **`CountTokens` Direct REST Single-Flight `401`/`403` Circuit Breaker (`03a_rpc_hooks_waa.js`, `03b_rpc_drive_tokens.js`)**:
  * When Google's internal `countTokensFn` is unavailable and Direct REST `CountTokens` returns `401`/`403`, concurrent initial calls share a single-flight probe (`directCountTokensProbe`) and rejected keys are recorded in `state.directCountTokensBadKeys`. Once all candidate keys fail `401`/`403`, `state.directCountTokensDisabled` trips to silence console 403 storms and fall back cleanly to local `~tok` estimates; sniffing a previously unseen `X-Goog-Api-Key` via `03a`'s passive sniffer automatically re-arms the probe once. `429` rate-limit errors propagate to concurrent waiters without tripping the `403` breaker.
* **Tab Memory-Only `@file` Lifecycle & Synchronous `beforeSend` Activation (`03c_rpc_generation.js`, `16_ext_local_files.js`)**:
  * `16_ext_local_files.js` keeps `FileSystemDirectoryHandle` strictly in tab memory (zero IDB persistence, zero disk-write APIs) and re-syncs chip visibility on `db:ready` (since `ui:mounted` can fire before IDB prefs hydrate).
  * `runGenerationCore` resolves `store.bodies` cache-first and invokes `Z.getBeforeSendHooks()` synchronously before its first `await`, preserving Chromium transient user activation for `requestPermission({ mode: 'read' })` and `showDirectoryPicker({ mode: 'read' })`.
* **Zero-PII Diagnostics Snapshot (`00_core.js`, `07f_cli_settings_tab.js`)**:
  * `window.__aisZero.getDiagnostics()` returns a pure read-only 5-block JSON snapshot (`meta`, `rpcHooks`, `rpcState`, `runConfig`, `sessionStats`) with zero timers/ring buffers and strict redaction of API keys, OAuth/Bearer/SAPISIDHASH headers, cookies, emails, Drive URLs, upload filenames, and local filesystem paths.
