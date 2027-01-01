# Commands & Shortcuts

Concise reference for slash commands and keyboard shortcuts in `RE-Remake-AI-Studio`.

## Core Slash Commands

| Command | Parameters | Description |
| :--- | :--- | :--- |
| `/new` | *(none)* | Start a new local session (reuses an existing clean empty session and prunes duplicate empty ones) |
| `/rename` | `<title>` | Rename the active session (preserves spaces; trims edges and normalizes tabs/newlines) |
| `/sessions` | `[all \| local \| linked \| drive \| pinned]` | Open the `Sessions` tab with an optional source filter |
| `/model` | `[query]` | Open Model Picker or switch to the first matching model name/ID |
| `/think` | `[off \| min \| low \| med \| high \| xhigh]` | Set thinking level for the active model (opens picker if omitted) |
| `/temp` | `<0..2 \| auto>` | Set generation temperature (e.g. `/temp 0.4`) or reset to model default (`auto`) |
| `/sys` | `[name \| none]` | Open `Prompts` tab, select a system prompt by title, or clear it (`none`) |
| `/drive` | `[push \| pull \| open \| browse]` | Push, pull, open, or browse native Google AI Studio Drive `.prompt` files |
| `/export` | `[md \| md-backup \| txt \| html \| zip \| all-zip \| pdf]` | Export active session (opens 6-option format picker when empty; `md` omits hidden turns, `md-backup`/`.zip` stay lossless) |
| `/tools` | `[search \| url \| code \| drive]` | Jump to `Settings -> Tools` or toggle a tool directly |
| `/settings` | *(none)* | Open the `Settings` tab |
| `/ready` | *(none)* | Verify the active AI Studio session & refresh models *(alias: `/status`)* |
| `/exit` | *(none)* | Return to native Google AI Studio *(alias: `/ais`)* |
| `/help` | `[command]` | Show commands and shortcuts with optional filter *(alias: `/?`)* |

> Tip: To send a literal message starting with `/`, prefix it with an extra slash (for example `//note`).

## Built-in Extension Slash Commands (default OFF)

Enable under `Settings -> Extensions` before use:

| Command | Parameters | Description |
| :--- | :--- | :--- |
| `/compact` | `[keep=2]` | Summarize older turns keeping the last `N` active turns (`Apply & Hide Above` or `Open in New Clean Chat`) |

## `personal` Branch Extension Slash Commands (default OFF)

Available on the `personal` branch under `Settings -> Extensions`:

| Command | Parameters | Description |
| :--- | :--- | :--- |
| `/u` | `[0..4]` | Switch Google multi-account slot (`/u/N/`) with 30s one-shot workspace reopen |
| `/files` | `[mount \| refresh \| unmount \| status]` | Manage read-only local workspace folder for `@file` context *(alias: `/folder`)* |

> Tip: Click the bottom-left `/? help` chip (or run `/help` / `/?`) at any time to open the Commands & Shortcuts modal.

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt+Shift+R` | Toggle between native Google AI Studio and RE-Remake workspace |
| `Alt+1..4` | Jump directly to `Current` / `Sessions` / `Prompts` / `Settings` |
| `Tab` / `Shift+Tab` | Cycle tabs when outside inputs **or when the composer is empty** (with slash popup closed) |
| `Ctrl+M` | Open Model Picker |
| `Ctrl+K` | Open Command Palette *(when enabled in `Settings -> Extensions`)* |
| `Alt+Shift+S` | Open `Settings` tab |
| `Ctrl/Cmd+Up/Down` | Step between turns on `Current` |
| `Escape` | Close active popup/menu/modal or return to `Current` |

### `Sessions` Tab Keys

`/` search · `Up/Down` move row · `Enter` open · `Left/Right` switch source · `n` new · `r` rename · `d` delete · `p` pin · `e` export · `u` pull/push Drive.
