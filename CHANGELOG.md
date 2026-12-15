# Changelog

Logbook Card Plus releases. Upstream history before the fork: [royto/logbook-card releases](https://github.com/royto/logbook-card/releases).

## Unreleased

- New visual editor for both cards, built on Home Assistant's own form. It covers more options than the old one (minimal duration, group by day, scroll, show history, duration format, tap action), and `multiple-logbook-card` gets a visual editor for the first time. Options that are only in YAML are kept when you edit the others. Existing configs don't change.
- `multiple-logbook-card` added from the card picker starts with a valid config.
- `tap_action`, `hold_action` and `double_tap_action` now work. They were documented but ignored: every action opened more-info.
- `multiple-logbook-card`: `show_history` on an entity now works. It was documented but ignored, so entities meant to show only custom logs also showed their state changes.
- `duration.units` can be listed in any order.
- Removed the old editor and the unused `@material/mwc-*` dependencies.
- `npm test` works on Node 25 (turns off Node's built-in `localStorage`, which broke the localize tests).
- Added FORK.md and this changelog.

## 2.5.6-plus.1 (2026-12-14)

- First release of the fork. Same code as upstream 2.5.6; only the HACS name changes to "Logbook Card Plus".
