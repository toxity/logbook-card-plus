# Logbook Card Plus: fork notes

This is a fork of [royto/logbook-card](https://github.com/royto/logbook-card) 2.5.6 (MIT). Upstream has had no release since 2024-11, so this fork is maintained on its own and only pulls upstream changes when there are any.

## What differs from upstream

- HACS name is "Logbook Card Plus" (`hacs.json`). The file name and the card types are the same as upstream (`custom:logbook-card`, `custom:multiple-logbook-card`), so existing configs keep working. Don't install it next to the original Logbook Card: both define the same elements and clash.
- `npm test` turns off Node's built-in `localStorage` (see Develop).

Per-release changes are in [CHANGELOG.md](CHANGELOG.md).

## Develop

- Node 22 or newer (developed on Node 25).
- `npm install`
- `npm run rollup` builds `dist/logbook-card.js`. `npm run build` also runs eslint first; the eslint setup is old and may complain.
- `npm test` runs vitest once. It sets `NODE_OPTIONS=--no-experimental-webstorage`, because on Node 25 Node's own `localStorage` shadows jsdom's and the localize tests fail.
- Tests cover history, custom logs, config helpers and localize. There are no tests for rendering or the editor, so new features should come with their own.

## Release

1. Bump the version in `package.json` and the version string in `src/` (shown in the browser console), using `<upstream>-plus.<n>`, e.g. `2.5.6-plus.2`.
2. Add a CHANGELOG entry.
3. `npm test` and `npm run rollup`.
4. Test the built file on a Lab dashboard before releasing.
5. `gh release create v<version> dist/logbook-card.js --title v<version> --notes "…"` (not a pre-release, so HACS sees it). HACS takes `logbook-card.js` from the release assets; `dist/` is not committed.

## Planned

Ordered roughly by effort. Nothing here is decided yet.

- Replace the editor (`src/editor.ts`, deprecated `@material/mwc-*`) with HA's built-in form through `getConfigForm()`. Nested options (`state_map`, `hidden_state`) stay YAML-only, as now. This also removes the mwc dependencies.
- Per-entity `minimal_duration` (upstream issue #155).
- Custom logs: show the trigger's friendly name instead of its entity_id, and don't repeat the automation name after the label.
- Per-entity item limit.
- Merge consecutive entries by label, not only by raw state (e.g. washing / rinsing / spinning → one "Washing" entry).
- Entities from an area or label instead of a hand-written list (upstream issue #118).
- Harder: open the event details (who or what caused a change) on click, as HA's built-in Activity card does. This needs the logbook API instead of history for those lines.
