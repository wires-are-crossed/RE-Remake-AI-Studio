# Opt-In Extensions (Merged into `main` in `v0.4.0`)

As of **`v0.4.0`**, all three extensions previously maintained on the `personal` branch have been consolidated directly into **`main`** (all **OFF by default** under `Settings -> Extensions`):

- **Google Multi-Account Switcher (`/u/N/`)** (`core/modules/12_ext_account_switcher.js`) — topbar `/u/N/` slot picker, `/u` command, and 30s one-shot workspace reopen.
- **A|B Dual Generation** (`core/modules/13_ext_dual_gen.js`) — `A|B` parallel side-by-side generation, winner picker, and full-width collapse with `Compare A|B` toggle.
- **Read-Only Local Files (`@file`)** (`core/modules/16_ext_local_files.js`) — tab memory-only Chromium `showDirectoryPicker({ mode: 'read' })` folder mount with 1-click `×` unmount, `@file` autocomplete (binary/media excluded), fresh-disk re-read on send (zero disk writes, `512 KB`/file cap, binary/media pre-check), and `/files` command.

Future non-core / external-bridge trials live on the **`experimental`** branch (branched off `main`). See [README.md](../../README.md) and [Commands & Shortcuts](../COMMANDS.md) for the unified baseline.

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) (or [Violentmonkey](https://violentmonkey.github.io/))
2. **[Click here to install (`main` branch, includes all default-OFF extensions)](https://github.com/wires-are-crossed/RE-Remake-AI-Studio/raw/main/dist/RE-Remake_for_AI_Studio.user.js)**

## Screenshots

| Extensions (`Settings`) | Active `/u/0` Pill & A\|B Dual Generation |
| :---: | :---: |
| ![Opt-in extensions settings](images/01_personal_settings.png) | ![Opt-in extensions active](images/02_personal_active.png) |
