import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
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

/*
 * The same through the real elements, so a handler that isn't attached anymore is noticed: the title of the single card
 * and the entity name in the multiple card.
 */
const HOLD = 600;

const render = async (type: string, config: Record<string, unknown>): Promise<{ target: HTMLElement; opened: any }> => {
  const card = document.createElement(type) as any;
  card.hass = {
    language: 'en',
    locale: { language: 'en' },
    states: { 'light.a': { entity_id: 'light.a', state: 'on', attributes: { friendly_name: 'Lamp' } } },
    formatEntityState: (entity: any) => entity.state,
    callApi: () =>
      Promise.resolve([
        [{ entity_id: 'light.a', state: 'on', attributes: {}, last_changed: new Date(Date.now() - 4000e3).toISOString() }],
      ]),
  };
  card.setConfig({ title: 'Log', entity: 'light.a', entities: [{ entity: 'light.a' }], ...config });
  const opened = vi.fn();
  card.addEventListener('hass-more-info', (ev: any) => opened(ev.detail.entityId));
  document.body.appendChild(card);
  await vi.advanceTimersByTimeAsync(10);
  await card.updateComplete;
  const target = card.shadowRoot.querySelector(type === 'logbook-card' ? '.card-header' : '.entity');
  expect(target).not.toBeNull();
  return { target, opened };
};

const press = async (target: HTMLElement, duration = 0): Promise<void> => {
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await vi.advanceTimersByTimeAsync(duration);
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
};

describe.each(['logbook-card', 'multiple-logbook-card'])('%s, on the element', type => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    document.body.querySelectorAll(type).forEach(card => card.remove());
    vi.useRealTimers();
  });

  test('a tap opens more-info by default', async () => {
    const { target, opened } = await render(type, {});
    await press(target);
    expect(opened.mock.calls).toEqual([['light.a']]);
  });

  test('a tap does nothing with none', async () => {
    const { target, opened } = await render(type, { tap_action: { action: 'none' } });
    await press(target);
    expect(opened).not.toHaveBeenCalled();
  });

  test.each([{}, { tap_action: { action: 'none' } }])('a hold without hold_action does nothing (%o)', async config => {
    const { target, opened } = await render(type, config);
    await press(target, HOLD);
    expect(opened).not.toHaveBeenCalled();
  });

  test('a hold runs hold_action', async () => {
    const { target, opened } = await render(type, {
      tap_action: { action: 'none' },
      hold_action: { action: 'more-info' },
    });
    await press(target);
    expect(opened).not.toHaveBeenCalled();
    await press(target, HOLD);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  test('a double tap runs double_tap_action', async () => {
    const { target, opened } = await render(type, {
      tap_action: { action: 'none' },
      double_tap_action: { action: 'more-info' },
    });
    await press(target);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    expect(opened).toHaveBeenCalledTimes(1);
  });

  test('duration.units can be in any order', async () => {
    const { target } = await render(type, { duration: { units: ['s', 'm', 'h'], largest: 3 } });
    const card = (target.getRootNode() as ShadowRoot).host as any;
    const duration = card.shadowRoot.querySelector('logbook-duration') as any;
    await duration.updateComplete;
    expect(duration.shadowRoot.textContent.trim()).toBe('1 hour, 6 minutes, 40 seconds');
  });
});

test.each([
  ['the automations section', { entities: [{ entity: 'light.a' }], automations: { include: ['automation.a'] } }],
  ['entities', { entities: [{ entity: 'automation.a', show_history: false, custom_logs: true }] }],
])('an automation from %s has no actions, so a tap can not turn it off', async (_source, config) => {
  vi.useFakeTimers();
  const callService = vi.fn();
  const card = document.createElement('multiple-logbook-card') as any;
  card.hass = {
    language: 'en',
    locale: { language: 'en' },
    callService,
    states: Object.fromEntries(
      ['light.a', 'automation.a'].map(id => [id, { entity_id: id, state: 'on', attributes: { friendly_name: id } }]),
    ),
    formatEntityState: (entity: any) => entity.state,
    callApi: (_method: string, uri: string) =>
      Promise.resolve(
        uri.startsWith('logbook/')
          ? [
              {
                when: new Date().toISOString(),
                name: 'automation.a',
                message: 'triggered',
                domain: 'automation',
                entity_id: 'automation.a',
              },
            ]
          : [[]],
      ),
  };
  const toggle = { action: 'toggle' };
  card.setConfig({ ...config, tap_action: toggle, hold_action: toggle, double_tap_action: toggle });
  const opened = vi.fn();
  card.addEventListener('hass-more-info', opened);
  document.body.appendChild(card);
  await vi.advanceTimersByTimeAsync(10);
  await card.updateComplete;
  const names = [...card.shadowRoot.querySelectorAll('.item-content span')].filter(
    (span: any) => span.textContent === 'automation.a',
  ) as HTMLElement[];
  expect(names.length).toBeGreaterThan(0);

  await press(names[0]);
  await press(names[0], HOLD);
  await vi.advanceTimersByTimeAsync(1000);
  expect(callService).not.toHaveBeenCalled();
  expect(opened).not.toHaveBeenCalled();
  card.remove();
  vi.useRealTimers();
});
