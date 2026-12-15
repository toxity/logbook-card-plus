# Logbook Card Plus: fork notes

This is a fork of [royto/logbook-card](https://github.com/royto/logbook-card) 2.5.6 (MIT). Upstream has had no release since 2024-11, so this fork is maintained on its own and only pulls upstream changes when there are any.

## What differs from upstream

- HACS name is "Logbook Card Plus" (`hacs.json`). The file name and the card types are the same as upstream (`custom:logbook-card`, `custom:multiple-logbook-card`), so existing configs keep working. Don't install it next to the original Logbook Card: both define the same elements and clash.
- The visual editor is Home Assistant's own form (`getConfigForm()`, see Visual editor) instead of a custom element built on the deprecated `@material/mwc-*`. The multiple card has a visual editor too; upstream has none for it.
- `tap_action`, `hold_action` and `double_tap_action` work. Upstream ignores them and always opens more-info. A hold without `hold_action` does nothing, and automations in the multiple card have no actions, because `toggle` would turn them off.
- `duration.units` can be listed in any order.
- In the multiple card, `show_history` on an entity works and wins over the card's own. Upstream ignores it.
- In the multiple card, an entity can have its own `minimal_duration` (replaces the card's, `0` turns it off; upstream issue #155) and `max_items` (an extra limit, applied before the card's). See the entity options in the [README](README.md#entity-object).
- The multiple card can show automation runs by area (`automations`, see Automation runs). Upstream can only show them one entity at a time, with `custom_logs`.
- The cards reload when something changed instead of every 5 seconds (see Refresh), and the multiple card reads the history of all its entities with one request.
- `npm test` turns off Node's built-in `localStorage` (see Develop).

Per-release changes are in [CHANGELOG.md](CHANGELOG.md).

## Visual editor

`src/config-form.ts` describes the form of both cards. Home Assistant renders it and merges each change into the config, so options that aren't in the form stay as they are.

- Every option must be in the form or in the YAML-only lists of that file (`YAML_ONLY_OPTIONS`, `MULTIPLE_YAML_ONLY_OPTIONS`). A test reads the option names from the sources and fails when one is missing.
- YAML-only in both cards: `separator_style`, `duration.labels`, `hold_action`, `double_tap_action`, and the deprecated `history` and `duration_labels`. Also `state_map`, `hidden_state`, `attributes` and `custom_log_map`: per card in the single card, per entity in the multiple card.
- The multiple card's `entities` use an `object` selector, shown as a list where entities can be added, removed, reordered and swapped. An `entity` selector with `multiple` handles only plain ids, and the entries are objects. An entry's form has `entity`, `minimal_duration` and `max_items`. Its other options (`label`, `state_map`, ...) stay YAML-only, and the list keeps them. Don't give these fields a `default`: Home Assistant would write it to every added entity, where it would replace the card's value. It needs Home Assistant 2025.7 or newer; older versions show a YAML box instead.
- The tap action list leaves out `perform-action` and `assist`, because custom-card-helpers 1.8 can't run them.
- Texts are in the `editor` section of `src/localize/languages/*.json`, with English as the fallback.

## Automation runs

`src/automations.ts`, only in the multiple card. Kept simple on purpose: a line says that the automation ran, not why.

- The automations come from `hass.entities` (`area_id` of the automation itself), so finding them costs no request. `include` and `exclude` adjust the list.
- All of them are read with one `logbook` request per refresh, however many there are. Without the option there is no request.
- HA's message (`triggered by state of ...`) is English text with raw entity ids, so it isn't parsed or shown. Runs are the entries with `domain: automation`.
- `custom_logs` on an entity is unchanged and still shows HA's full message.

## Refresh

The code is in `src/logbook-base-card.ts`, shared by both cards. `fetchEvents()` of each card requests the data and returns a function that makes the list from it.

- **A change:** when `last_changed` (a new state) or `last_triggered` (a run) of a tracked entity is different, the card reloads 6 s later. Other attributes don't count, because climate and media players change them all the time. The check runs on every state change in the house, so it only compares the tracked entities.
- **Why 6 s:** the history and logbook APIs read the database, and the recorder writes to it every 5 s (`commit_interval`). Measured on Home Assistant 2026.12.2, 19 changes took 0.9 to 4.6 s to appear in the API. With a longer `commit_interval`, a change can be missed until the next reload.
- **Several changes:** those within 1 s of the first share its reload. Later ones get one more reload 6 s after it, so a change shows within about 11 s at worst, and an entity that never stops changing causes at most 10 reloads a minute.
- **Opening the card** loads at once and again 6 s later, for changes from just before that.
- **Every minute** the list is made again from the data already loaded, without requests. This updates the duration of the current state, and shows a state that has just reached `minimal_duration`.
- **Every 5 minutes** the card reloads anyway. This covers `logbook.log` entries, which change no state, and moves the time window. A failed load is tried again within a minute.
- The card renders only when the list is different from the one shown. A response older than the one shown, or for a previous config, is ignored.

`test/refresh.test.ts` covers this for both cards, with an API that returns changes only after 5 s.

## Develop

- Node 22 or newer (developed on Node 25).
- `npm install`
- `npm run rollup` builds `dist/logbook-card.js`. `npm run build` also runs eslint first; the eslint setup is old and may complain.
- `npm test` runs vitest once. It sets `NODE_OPTIONS=--no-experimental-webstorage`, because on Node 25 Node's own `localStorage` shadows jsdom's and the localize tests fail.
- Tests cover when the cards load and render (`test/refresh.test.ts`), history, custom logs, config helpers, localize, the editor's form, the tap actions, and the multiple card's per-entity options from the API response to the list of lines (`test/multiple-entity-limits.test.ts`, with a mocked `hass.callApi`; a good base for new data tests). Rendering is barely tested, and no test shows the form in Home Assistant, so new features should come with their own.

## Release

1. Bump the version in `package.json` and the version string in `src/` (shown in the browser console), using `<upstream>-plus.<n>`, e.g. `2.5.6-plus.2`.
2. Add a CHANGELOG entry.
3. `npm test` and `npm run rollup`.
4. Test the built file on a Lab dashboard before releasing.
5. `gh release create v<version> dist/logbook-card.js --title v<version> --notes "…"` (not a pre-release, so HACS sees it). HACS takes `logbook-card.js` from the release assets; `dist/` is not committed.

## Planned

Ordered roughly by effort. Nothing here is decided yet.

- Merge consecutive entries by label, not only by raw state (e.g. washing / rinsing / spinning → one "Washing" entry).
- Entities from an area or label instead of a hand-written list (upstream issue #118).
- Harder: open the event details (who or what caused a change) on click, as HA's built-in Activity card does. This needs the logbook API instead of history for those lines.
