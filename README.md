# RE-Remake-AI-Studio

A de-bloated, hardened, and visually streamlined derivative of [Remake for AI Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio), focused on removing feature bloat, decluttering the UI, and fixing fragile Google AI Studio RPC hooks rather than adding new features.

* **Upstream Tool**: [darthalex2014/Remake-For-Ai-Studio](https://github.com/darthalex2014/Remake-For-Ai-Studio) (`v2.0.0`, `PolyForm-Noncommercial-1.0.0`)
* **Project Status**: Foundation & research phase (no refactored userscript build yet).

---

## Project Layout

```text
RE-Remake-AI-Studio/
+-- AGENTS.md                 # Concise AI contributor rules
+-- CHANGELOG.md
+-- README.md
+-- .gitattributes            # Enforces LF on docs/JS, CRLF on .bat/.cmd/.ps1
+-- .gitignore                # Isolates .local/, builds, and binaries
+-- core/                     # Modularized userscript sources & builder (planned)
+-- docs/
|   \-- REFERENCES.md         # Upstream summary table, module audit & technical quirks
\-- tests/
    \-- Verify-Project.ps1    # Hygiene, encoding & conditional stack checks
```

---

## Quick Start

1. Inspect `docs/REFERENCES.md` for the upstream `v2.0.0` architecture and RPC notes.
2. Verify repository integrity:
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "tests\Verify-Project.ps1" -Normalize
   ```

---

## Tested Scope & Licensing

* **Tested Scope**: Project hygiene and Dual-Zone verification (`tests/Verify-Project.ps1`) only; no refactored userscript build has been produced or live-tested on `aistudio.google.com` yet. Upstream reference build analyzed: `v2.0.0` (`main` blob `b9def74`).
* **License / Attribution**: Upstream `Remake for AI Studio` is licensed under `PolyForm-Noncommercial-1.0.0` (`Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014`). Any modified or redistributed build must retain the upstream `Required Notice:` and license terms.
