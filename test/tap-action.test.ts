import { expect, test } from 'vitest';
import '../src/logbook-card';
import '../src/multiple-logbook-card';

/* eslint-disable @typescript-eslint/no-explicit-any */
const moreInfoEvents = (type: string, actions: Record<string, unknown>, action = 'tap'): number => {
  const element = document.createElement(type) as any;
  element.setConfig({ entity: 'light.a', entities: [{ entity: 'light.a' }], ...actions });
  element.hass = { states: {} };
  let count = 0;
  element.addEventListener('hass-more-info', () => count++);
  element._handleAction({ detail: { action }, target: { entity: 'light.a' } });
  return count;
};

test.each(['logbook-card', 'multiple-logbook-card'])('%s runs the configured actions', type => {
  expect(moreInfoEvents(type, {})).toBe(1);
  expect(moreInfoEvents(type, { tap_action: { action: 'more-info' } })).toBe(1);
  expect(moreInfoEvents(type, { tap_action: { action: 'none' } })).toBe(0);
  expect(moreInfoEvents(type, { hold_action: { action: 'none' } }, 'hold')).toBe(0);
  expect(moreInfoEvents(type, { double_tap_action: { action: 'none' } }, 'double_tap')).toBe(0);
});
