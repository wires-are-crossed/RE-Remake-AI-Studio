# Agent Guide — RE-Remake-AI-Studio

## Context Map (Read On Demand)
- `.local/context/INDEX.md` — live status, immediate next step (next-session refactoring backlog), verification matrix, do-not-touch list, local pitfalls & ruled-out decisions *(read first for non-trivial or multi-session work)*.
- `.local/context/PHASE6_RESKIN_PLAN.md` — completed Phase 6 Option 4 Copilot CLI-style 4-tab UI blueprint (merged to `main` as `v0.7.0` standard) and deferred Phase 7 scope *(historical reference)*.
- `.local/context/PHASE5_HANDOFF.md` — completed Phase 5 independent Mode Switcher blueprint (Option A) and session postmortem *(historical reference)*.
- `.local/context/PHASE4_HANDOFF.md` — live Google AI Studio (`v3/v4`) DOM/CSS findings *(historical reference; architecture superseded by `PHASE5_HANDOFF.md`)*.
- `.local/context/REFACTOR_PLAN.md` — completed Phase 1–3 refactor blueprint, initial 12-module scope, DB isolation (`ais_reremake_db_v1`), and Lore-friendly UI/UX spec *(historical reference)*.
- `.local/context/DEBLOAT_AUDIT.md` — upstream `v2.0.0` line-range inventory and `03_rpc_engine.js` 6-point hardening backlog *(reference only; decisions superseded by `REFACTOR_PLAN.md`)*.
- `docs/REFERENCES.md` — upstream baseline, historical reference scripts, module inventory, and verified technical/platform quirks *(check before modifying RPC or DOM behavior)*.

## Product Core & Non-Negotiables
- **De-bloat, Harden, and Simplify**: Refactor `Remake for AI Studio` to keep heavy duplicate studios out, harden Zero-Site RPC hooks, and prioritize clean everyday usability with opt-in (default-OFF) extensibility inside the decoupled workspace.
- **TrustedHTML / CSP Safety**: Strictly zero `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `eval`, or `new Function`; construct DOM via `h()` / `textContent` / `replaceChildren()`, keep `@grant none`, and keep the `window.top !== window.self` top-frame guard.
- **Upstream License Compliance (`PolyForm-Noncommercial-1.0.0`)**: Preserve upstream `Required Notice:` and license terms/URL on any modified or redistributed build; noncommercial use only.
- **Verification Honesty**: Keep `Unit/Mock PASS` separate from `Live/Hardware Verified` in `.local/context/INDEX.md` (`UNTESTED` until verified in live Google AI Studio).

## Boundaries & Stack Skills
- **Dual-Zone Boundary**: Tracked files are English-only with zero local paths/PII and zero binaries; keep Korean notes, logs, releases, sandboxes, and legacy archives under `.local/` *(enforced automatically by `Verify-Project.ps1`)*.
- **Stack Skills**: Keep `.gitattributes` intact; load `windows-cli-ui` + `references/windows-scripting-spec.md` on demand when editing `.ps1`/`.bat`/`.cmd` tooling.

## Verification Gate
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
```
Require `ALL CHECKS PASSED!` after edits (plus `node --check` on generated `.user.js` builds once `core/` sources exist).

## Closeout
1. Update `.local/context/INDEX.md` when state, verification status, local pitfalls, or ruled-out decisions change; record universal technical quirks in `docs/REFERENCES.md` Section 2.
2. Update `CHANGELOG.md` for notable or release-facing changes.
3. Run the Verification Gate above, then create a clean local milestone commit on `main` (push only when asked).
