# Changelog

Logbook Card Plus releases. Upstream history before the fork: [royto/logbook-card releases](https://github.com/royto/logbook-card/releases).

## Unreleased

- New visual editor for both cards, built on Home Assistant's own form. It covers more options than the old one (minimal duration, group by day, scroll, show history, duration format, tap action), and `multiple-logbook-card` gets a visual editor for the first time. Options that are only in YAML are kept when you edit the others. Existing configs don't change.
- `multiple-logbook-card` added from the card picker starts with a valid config.
- `tap_action`, `hold_action` and `double_tap_action` now work. They were documented but ignored: every action opened more-info.
- `multiple-logbook-card`: `show_history` on an entity now works. It was documented but ignored, so entities meant to show only custom logs also showed their state changes.
- `multiple-logbook-card`: `minimal_duration` on an entity replaces the card's for that entity, and `0` turns it off (upstream issue #155). For example, show every door opening while short motion stays hidden.
- `multiple-logbook-card`: `max_items` on an entity keeps only its newest items, so a frequent sensor doesn't push rare events out of the card's `max_items`, which still applies to the whole list.
- Both can be set in the visual editor, in the form of each entity.
- `multiple-logbook-card`: new `automations` option, also in the visual editor. Choose an area and the card adds a line each time one of its automations runs: name, blue robot, "triggered". `exclude` hides some, `include` adds others, `icon` and `icon_color` change the look. Nothing changes without it.
- Both cards no longer reload everything every 5 seconds. They reload 6 seconds after a state change of one of their entities or a run of one of their automations, and every 5 minutes otherwise. The duration of the current state is updated once a minute, without requests, and the card renders only when its list changed. There is nothing to configure.
- `logbook.log` entries that come without a state change can take up to 5 minutes to show.
- `multiple-logbook-card` reads the history of all its entities with one request instead of one per entity.
- `duration.units` can be listed in any order.
- Removed the old editor and the unused `@material/mwc-*` dependencies.
- `npm test` works on Node 25 (turns off Node's built-in `localStorage`, which broke the localize tests).
- Added FORK.md and this changelog.

## 2.5.6-plus.1 (2026-12-14)

- First release of the fork. Same code as upstream 2.5.6; only the HACS name changes to "Logbook Card Plus".
