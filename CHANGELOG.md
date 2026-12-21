# Changelog

All notable changes to `RE-Remake-AI-Studio` are documented in this file.

---

## [Unreleased]

### Added
- Added root `LICENSE.txt` preserving `PolyForm-Noncommercial-1.0.0` terms and upstream `Required Notice:`.
- Documented verified upstream `v2.0.0` RPC generation-config/safety hardcoding, new-chat prompt-reset defect, Google Drive API scope, PDF limits, and userscript metadata/localization quirks in `docs/REFERENCES.md` (Section 2.4).

### Changed
- Updated `AGENTS.md` Context Map to reference the finalized local refactor blueprint (`.local/context/REFACTOR_PLAN.md`) and clarify `DEBLOAT_AUDIT.md` as line-range and RPC hardening reference.

---

## [v0.1.0] - 2026-12-18 (Project Foundation)

### Added
- Initialized Dual-Zone Profile A structure (`Public Root` + gitignored `.local/`), `.gitattributes`, `.gitignore`, `AGENTS.md`, `README.md`, `docs/REFERENCES.md`, and `tests/Verify-Project.ps1`.
- Documented upstream `Remake for AI Studio` `v2.0.0` 15-module architecture, `ListModels` RPC breakage analysis, and TrustedHTML/CSP compatibility notes in `docs/REFERENCES.md`.
- Archived pre-Remake reference specs/URLs and upstream `v2.0.0` baseline files under gitignored `.local/legacy/`.
