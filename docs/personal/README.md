# Personal Extensions (`personal` branch)

This folder documents two optional extensions kept exclusively on the `personal` branch (excluded from `main` to keep the public core minimal). Both are **OFF by default** under `Settings → Extensions`.

- **`12_ext_account_switcher.js`** — Google Multi-Account Switcher (`/u/N/` topbar pill, `/u` command, and 30s one-shot reopen flag after account navigation). Shares local IndexedDB (`ais_reremake_db_v1`) across accounts.
- **`13_ext_dual_gen.js`** — A|B Dual Generation (`x2` composer button for parallel side-by-side generation, undecided send-lock, and winner selection).

## Build & Install

```powershell
git checkout personal
node core/build.mjs
```

Install `dist/RE-Remake_for_AI_Studio.user.js` in Tampermonkey / Violentmonkey. It uses the same `@name` and `@namespace` as `main`, so it replaces the installed script in place.

## Screenshots

| Extensions Card (`Settings`) | Active `/u/0` Pill & A\|B Dual Generation |
| :---: | :---: |
| ![Personal extensions settings](images/01_personal_settings.png) | ![Personal extensions active](images/02_personal_active.png) |

## Verification & License

- **Unit & Local Mock E2E**: **PASS** (`23/23` tests including `tests/test_personal_extensions.mjs`).
- **Live Google AI Studio**: **UNTESTED** for `v0.8.0`.
- Unofficial, noncommercial derivative under `PolyForm-Noncommercial-1.0.0` (see [LICENSE.txt](../../LICENSE.txt)).
