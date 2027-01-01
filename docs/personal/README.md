# Personal Branch

Differences from `main` (all **OFF by default** under `Settings → Extensions`; uses the same `@name` / `@namespace`, replacing `main` in place):

- **Google Multi-Account Switcher (`/u/N/`)** (`core/modules/12_ext_account_switcher.js`) — topbar `/u/N/` slot picker, `/u` command, and 30s one-shot workspace reopen.
- **A|B Dual Generation** (`core/modules/13_ext_dual_gen.js`) — `A|B` parallel side-by-side generation, winner picker, and full-width collapse with `Compare A|B` toggle.
- **Read-Only Local Files (`@file`)** (`core/modules/16_ext_local_files.js`) — tab memory-only Chromium `showDirectoryPicker({ mode: 'read' })` folder mount with 1-click `×` unmount, `@file` autocomplete (binary/media excluded), fresh-disk re-read on send (zero disk writes, `512 KB`/file cap, binary/media pre-check), and `/files` command.

See [Commands & Shortcuts](../COMMANDS.md) for slash commands and keyboard shortcuts shared with `main`.

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) (or [Violentmonkey](https://violentmonkey.github.io/))
2. **[Click here to install (`personal` branch)](https://github.com/wires-are-crossed/RE-Remake-AI-Studio/raw/personal/dist/RE-Remake_for_AI_Studio.user.js)**

## Screenshots

| Extensions (`Settings`) | Active `/u/0` Pill & A\|B Dual Generation |
| :---: | :---: |
| ![Personal extensions settings](images/01_personal_settings.png) | ![Personal extensions active](images/02_personal_active.png) |
