# Changelog

Logbook Card Plus releases. Upstream history before the fork: [royto/logbook-card releases](https://github.com/royto/logbook-card/releases).

## 2.5.6-plus.4 (2026-12-15)

### Fixed

- With `minimal_duration`, entities whose attributes change often (climate, for example) show the full duration and the right start. Short rows of the same state were dropped before they were added up.

## 2.5.6-plus.3 (2026-12-14)

### Fixed

- `multiple-logbook-card` without a `title` no longer leaves an empty header above the list, so the first line sits 20 px higher.

## 2.5.6-plus.2 (2026-12-14)

### Before you update

Existing configs keep working, but two options that used to be ignored now take effect:

- `tap_action`, `hold_action` and `double_tap_action`. Before, every action opened more-info, a long press too. Now a long press does nothing without a `hold_action`, and tapping an automation's name in `multiple-logbook-card` does nothing.
- `show_history` on an entity in `multiple-logbook-card`. An entity with `show_history: false` no longer shows its state changes.

### New

- **Visual editor** for both cards, built on Home Assistant's own form. `multiple-logbook-card` has one for the first time. Options that are only in YAML are kept.
- **Automation runs by area** (`automations`, multiple card): choose an area and the card shows when its automations ran. Use `exclude`, `include`, `icon` and `icon_color` to adjust it.
- **`minimal_duration` per entity** (multiple card): replaces the card's value, `0` turns it off. For example, show every door opening while short motion stays hidden (upstream issue #155).
- **`max_items` per entity** (multiple card): a frequent sensor no longer pushes rare events out of the list.

### Faster

- The cards reload about 6 seconds after a change, and every 5 minutes otherwise, instead of every 5 seconds. `logbook.log` entries without a state change can take up to 5 minutes to show.
- `multiple-logbook-card` reads the history of all its entities with one request.

### Fixed

- `multiple-logbook-card` added from the card picker starts with a valid config.
- `duration.units` can be listed in any order.

### Development

- Removed the old editor and the unused `@material/mwc-*` dependencies.
- `npm test` works on Node 25.
- Added FORK.md and this changelog.

## 2.5.6-plus.1 (2026-12-14)

- First release of the fork. Same code as upstream 2.5.6; only the HACS name changes to "Logbook Card Plus".
