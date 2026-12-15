import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../src/logbook-card';
import '../src/multiple-logbook-card';

/*
 * When the cards load data and when they render, with fake timers and a small model of Home Assistant: the API only
 * returns what was recorded at least 5 s ago, the longest the recorder takes to write to its database.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const COMMIT = 5 * SECOND;
const NOW = new Date('2026-12-14T12:00:00Z').valueOf();
const AUTOMATION = 'automation.light_off';

const iso = (at: number): string => new Date(at).toISOString();

class House {
  rows: any[] = [];
  logs: any[] = [];
  states: Record<string, any> = {};
  cards: any[] = [];
  entities: Record<string, any> = {};
  callApi = vi.fn((_method: string, uri: string) => Promise.resolve(this.respond(uri)));

  constructor() {
    this.record('light.a', 'off', NOW - 3 * 60 * MINUTE);
    this.record('light.a', 'on', NOW - 10 * MINUTE);
    this.record(AUTOMATION, 'on', NOW - 3 * 60 * MINUTE);
    this.record('sensor.other', '1', NOW - 60 * MINUTE);
  }

  get hass(): any {
    return {
      language: 'en',
      locale: { language: 'en' },
      states: this.states,
      entities: this.entities,
      formatEntityState: (entity: any) => entity.state,
      callApi: this.callApi,
    };
  }

  record(entity_id: string, state: string, at = Date.now(), attributes = {}): void {
    const row = { entity_id, state, attributes, last_changed: iso(at), last_updated: iso(at) };
    this.rows.push(row);
    this.states = { ...this.states, [entity_id]: row };
  }

  respond(uri: string): any[] {
    const ids = (uri.match(/entity(?:_id)?=([^&]+)/) as string[])[1].split(',');
    const isWritten = (at: string): boolean => new Date(at).valueOf() <= Date.now() - COMMIT;
    // Like the real API, a new object every time, and no list for an entity without rows.
    return JSON.parse(
      JSON.stringify(
        uri.startsWith('history/')
          ? ids
              .map(id => this.rows.filter(row => row.entity_id === id && isWritten(row.last_changed)))
              .filter(rows => rows.length > 0)
          : this.logs.filter(log => ids.includes(log.entity_id) && isWritten(log.when)),
      ),
    );
  }

  push(): void {
    this.cards.forEach(card => (card.hass = this.hass));
  }

  setState(entity: string, state: string): void {
    this.record(entity, state);
    this.push();
  }

  setAttributes(entity: string, attributes: Record<string, unknown>): void {
    const last_updated = iso(Date.now());
    this.states = { ...this.states, [entity]: { ...this.states[entity], attributes, last_updated } };
    this.push();
  }

  log(entity_id: string, entry: Record<string, unknown>): void {
    this.logs.push({ when: iso(Date.now()), entity_id, name: 'Light off', ...entry });
  }

  runAutomation(): void {
    this.log(AUTOMATION, { domain: 'automation', message: 'triggered' });
    this.setAttributes(AUTOMATION, { last_triggered: iso(Date.now()) });
  }
}

const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

let house: House;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  house = new House();
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const requests = (): number => house.callApi.mock.calls.length;

describe.each(['logbook-card', 'multiple-logbook-card'])('%s', type => {
  const single = type === 'logbook-card';
  const configFor = (entity: string, options: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: `custom:${type}`,
    title: 'Activity',
    hours_to_show: 24,
    ...(single ? { entity, ...options } : { entities: [{ entity, ...options }] }),
  });

  /** In the order Home Assistant uses: config, hass, then attached. */
  const create = (config = configFor('light.a')): any => {
    const card = document.createElement(type) as any;
    card.renders = 0;
    const render = card.render;
    card.render = () => {
      card.renders++;
      return render.call(card);
    };
    card.setConfig(config);
    card.hass = house.hass;
    house.cards.push(card);
    document.body.appendChild(card);
    return card;
  };

  /** Open for a while, so that only what happens next is counted. */
  const createIdle = async (config = configFor('light.a')): Promise<any> => {
    const card = create(config);
    await wait(10 * SECOND);
    house.callApi.mockClear();
    card.renders = 0;
    return card;
  };

  const shownStates = (card: any): string[] =>
    [...card.shadowRoot.querySelectorAll('.state')].map((element: any) => element.textContent);
  const shownLogs = (card: any): string[] =>
    [...card.shadowRoot.querySelectorAll('.custom-log__message')].map((element: any) => element.textContent);
  const shownDuration = (card: any): string =>
    card.shadowRoot.querySelector('logbook-duration').shadowRoot.textContent.trim();

  const entity = AUTOMATION;
  const customLogs = { show_history: false, custom_logs: true };

  describe('loading', () => {
    test('an idle card loads when opened, once more after 6 s, then every 5 minutes', async () => {
      create();
      await wait(0);
      expect(requests()).toBe(1);
      await wait(10 * SECOND);
      expect(requests()).toBe(2);
      await wait(10 * MINUTE - 10 * SECOND);
      expect(requests()).toBe(4);
    });

    test('shows a change from just before it was opened', async () => {
      house.record('light.a', 'just now', Date.now() - SECOND);
      const card = create();
      await wait(0);
      expect(shownStates(card)).toEqual(['on', 'off']);
      await wait(6 * SECOND);
      expect(shownStates(card)).toEqual(['just now', 'on', 'off']);
    });

    test('loads when hass comes only after it was attached', async () => {
      const card = document.createElement(type) as any;
      card.setConfig(configFor('light.a'));
      document.body.appendChild(card);
      await wait(100);
      expect(requests()).toBe(0);
      card.hass = house.hass;
      await wait(0);
      expect(requests()).toBe(1);
      expect(shownStates(card)).toEqual(['on', 'off']);
    });

    test('loads when its entity appears later, and asks for nothing before that', async () => {
      const card = await createIdle(configFor('light.late'));
      await wait(10 * MINUTE);
      expect(requests()).toBe(0);
      house.setState('light.late', 'on');
      await wait(6 * SECOND);
      expect(shownStates(card)).toEqual(['on']);
    });

    test('a change of its entity shows after one reload, 6 s later', async () => {
      const card = await createIdle();
      house.setState('light.a', 'off again');
      await wait(5.9 * SECOND);
      expect(requests()).toBe(0);
      await wait(0.1 * SECOND);
      expect(requests()).toBe(1);
      expect(shownStates(card)).toEqual(['off again', 'on', 'off']);
      await wait(30 * SECOND);
      expect(requests()).toBe(1);
    });

    test('changes of other entities do nothing', async () => {
      const card = await createIdle(configFor('light.a', { hidden_state: ['on'] }));
      for (let i = 0; i < 40; i++) {
        house.setState('sensor.other', `${i}`);
        await wait(SECOND);
      }
      expect(requests()).toBe(0);
      expect(card.renders).toBe(0);
    });

    test('attributes that change every second do nothing', async () => {
      const card = await createIdle(configFor('light.a', { hidden_state: ['on'] }));
      for (let i = 0; i < 40; i++) {
        house.setAttributes('light.a', { current_temperature: i });
        await wait(SECOND);
      }
      expect(requests()).toBe(0);
      expect(card.renders).toBe(0);
    });

    test('a burst of changes gives one reload', async () => {
      const card = await createIdle();
      for (const state of ['1', '2', '3', '4', '5']) {
        house.setState('light.a', state);
        await wait(200);
      }
      await wait(30 * SECOND);
      expect(requests()).toBe(1);
      expect(shownStates(card)).toEqual(['5', '4', '3', '2', '1', 'on', 'off']);
    });

    test('a later change, too new for that reload, gets another one', async () => {
      const card = await createIdle();
      house.setState('light.a', 'first');
      await wait(3 * SECOND);
      house.setState('light.a', 'second');
      await wait(3 * SECOND);
      expect(shownStates(card)[0]).toBe('first');
      await wait(6 * SECOND);
      expect(shownStates(card)[0]).toBe('second');
      await wait(30 * SECOND);
      expect(requests()).toBe(2);
    });

    test('an entity that never stops changing reloads at most every 6 s, and nothing waits longer than 11 s', async () => {
      const card = await createIdle();
      for (let i = 0; i < 60; i++) {
        house.setState('light.a', `${i}`);
        await wait(SECOND);
        if (i > 12) {
          expect(Number(shownStates(card)[0])).toBeGreaterThanOrEqual(i - 11);
        }
      }
      expect(requests()).toBeLessThanOrEqual(10);
    });

    test('a run of an automation shows 6 s later', async () => {
      const card = await createIdle(configFor(entity, customLogs));
      house.runAutomation();
      await wait(6 * SECOND);
      expect(requests()).toBe(1);
      expect(shownLogs(card)).toEqual(['triggered']);
    });

    test('a logbook.log entry, which changes no state, shows within 5 minutes', async () => {
      const card = await createIdle(configFor('light.a', customLogs));
      house.log('light.a', { message: 'Rang', context_service: 'log' });
      await wait(5 * MINUTE);
      expect(requests()).toBe(1);
      expect(shownLogs(card)).toEqual(['Rang']);
    });

    test('the time window moves with each load', async () => {
      await createIdle();
      await wait(5 * MINUTE);
      const [, uri] = house.callApi.mock.calls[0];
      const [start, end] = (uri.match(/period\/([^?]+).*end_time=(.+)/) as string[]).slice(1);
      expect(Date.now() - new Date(end).valueOf()).toBe(10 * SECOND); // created 10 s before
      expect(new Date(end).valueOf() - new Date(start).valueOf()).toBe(24 * 60 * MINUTE);
    });
  });

  describe('rendering', () => {
    test('the same result does not render again', async () => {
      // Hides the last state: it is the only one whose duration grows.
      const card = await createIdle(configFor('light.a', { hidden_state: ['on'] }));
      expect(shownStates(card)).toEqual(['off']);
      await wait(20 * MINUTE);
      expect(requests()).toBe(4);
      expect(card.renders).toBe(0);
    });

    test('an attribute shown with a template does not break the comparison', async () => {
      house.record('light.a', 'link', NOW - 5 * MINUTE, { seen: iso(NOW), page: 'http://x' });
      const attributes = [
        { value: 'seen', type: 'date' },
        { value: 'page', type: 'url' },
      ];
      // The template of a relative date holds hass, which refers to itself in Home Assistant.
      const hass = { ...house.hass };
      hass.self = hass;
      vi.spyOn(house, 'hass', 'get').mockReturnValue(hass);
      house.record('light.a', 'on', NOW - 4 * MINUTE);
      const card = await createIdle({
        ...configFor('light.a', { attributes, hidden_state: ['on'] }),
        date_format: 'relative',
      });
      expect(shownStates(card)).toEqual(['link', 'off']);
      await wait(10 * MINUTE);
      expect(card.renders).toBe(0);
    });

    test('the duration of the last state grows every minute, without requests', async () => {
      const card = await createIdle();
      expect(shownDuration(card)).toMatch(/^10 minutes/);
      await wait(MINUTE);
      expect(shownDuration(card)).toMatch(/^11 minutes/);
      await wait(2 * MINUTE);
      expect(shownDuration(card)).toMatch(/^13 minutes/);
      expect(requests()).toBe(0);
      expect(card.renders).toBe(3);
    });

    test('a state shows once it reaches minimal_duration, without a request of its own', async () => {
      const card = await createIdle({ ...configFor('light.a'), minimal_duration: 60 });
      house.setState('light.a', 'long enough');
      await wait(30 * SECOND);
      expect(shownStates(card)).toEqual(['on', 'off']);
      expect(requests()).toBe(1);
      await wait(90 * SECOND);
      expect(shownStates(card)).toEqual(['long enough', 'on', 'off']);
      expect(requests()).toBe(1);
    });

    test('a new config shows at once, even when the list stays the same', async () => {
      const card = await createIdle();
      card.setConfig({ ...configFor('light.a'), title: 'New title' });
      await wait(0);
      expect(requests()).toBe(1);
      expect(card.shadowRoot.querySelector('.card-header').textContent.trim()).toBe('New title');
    });
  });

  describe('responses', () => {
    /** Holds back the responses until the returned functions are called. */
    const holdResponses = (): Array<() => void> => {
      const release: Array<() => void> = [];
      house.callApi.mockImplementation((_method, uri) => {
        const response = house.respond(uri);
        return new Promise(resolve => release.push(() => resolve(response)));
      });
      return release;
    };

    test('an older response does not replace a newer one', async () => {
      const card = await createIdle();
      const release = holdResponses();
      house.setState('light.a', 'first');
      await wait(6 * SECOND);
      house.setState('light.a', 'second');
      await wait(6 * SECOND);
      expect(release).toHaveLength(2);
      release[1]();
      await wait(0);
      expect(shownStates(card)[0]).toBe('second');
      release[0]();
      await wait(0);
      expect(shownStates(card)[0]).toBe('second');
    });

    test('a response for the previous config is ignored', async () => {
      const release = holdResponses();
      const card = create();
      card.setConfig(configFor('sensor.other'));
      expect(release).toHaveLength(2);
      release[1]();
      await wait(0);
      release[0]();
      await wait(0);
      expect(shownStates(card)).toEqual(['1']);
    });

    test('a failed load keeps the list and is tried again within a minute', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const card = await createIdle();
      house.callApi.mockImplementationOnce(() => Promise.reject(new Error('offline')));
      house.setState('light.a', 'missed');
      await wait(6 * SECOND);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(shownStates(card)).toEqual(['on', 'off']);
      await wait(MINUTE);
      expect(requests()).toBe(2);
      expect(shownStates(card)).toEqual(['missed', 'on', 'off']);
    });
  });

  describe('removing the card', () => {
    test('stops everything, even with a reload waiting', async () => {
      const card = await createIdle();
      house.setState('light.a', 'x');
      await wait(0);
      card.remove();
      expect(vi.getTimerCount()).toBe(0);
      house.setState('light.a', 'y');
      await wait(20 * MINUTE);
      expect(requests()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    test('and adding it again shows what it missed and resumes one set of timers', async () => {
      const card = await createIdle();
      card.remove();
      await wait(MINUTE);
      house.setState('light.a', 'missed');
      await wait(MINUTE);
      document.body.appendChild(card);
      await wait(0);
      expect(requests()).toBe(1);
      expect(shownStates(card)).toEqual(['missed', 'on', 'off']);
      await wait(10 * MINUTE);
      expect(requests()).toBe(4); // when added, 6 s later and the two of an idle card
      house.setState('light.a', 'after');
      await wait(6 * SECOND);
      expect(requests()).toBe(5);
      expect(shownStates(card)[0]).toBe('after');
    });
  });
});

describe('multiple-logbook-card with many entities', () => {
  const lights = ['light.a', 'light.b', 'light.c', 'light.d', 'light.e'];

  const createGarage = (): any => {
    lights.forEach(light => house.record(light, 'off', NOW - 5 * 60 * MINUTE));
    const card = document.createElement('multiple-logbook-card') as any;
    card.setConfig({
      entities: [...lights.map(entity => ({ entity })), { entity: AUTOMATION, show_history: false, custom_logs: true }],
    });
    card.hass = house.hass;
    house.cards.push(card);
    document.body.appendChild(card);
    return card;
  };

  test('a load is one history request for all of them and one per entity with custom logs', async () => {
    createGarage();
    await wait(0);
    const uris = house.callApi.mock.calls.map(([, uri]) => uri).sort();
    expect(uris).toHaveLength(2);
    expect(uris[0]).toContain(`filter_entity_id=${lights.join(',')}&`);
    expect(uris[1]).toContain(`?entity=${AUTOMATION}&`);
  });

  test('idle: 2 requests every 5 minutes', async () => {
    createGarage();
    await wait(10 * SECOND);
    house.callApi.mockClear();
    await wait(60 * MINUTE);
    expect(requests()).toBe(24);
  });

  test('a visit that changes several entities within a second is one reload', async () => {
    const card = createGarage();
    await wait(10 * SECOND);
    house.callApi.mockClear();
    house.setState('light.b', 'on');
    await wait(300);
    house.setState('light.c', 'on');
    house.runAutomation();
    await wait(6 * SECOND);
    expect(requests()).toBe(2);
    expect(card.history.filter((item: any) => item.start.valueOf() >= NOW).length).toBe(3);
  });

  test('runs of the automations of an area reload the list too', async () => {
    house.entities = { [AUTOMATION]: { area_id: 'garage' } };
    const card = document.createElement('multiple-logbook-card') as any;
    card.setConfig({ entities: [{ entity: 'light.a' }], automations: { area: 'garage' } });
    card.hass = house.hass;
    house.cards.push(card);
    document.body.appendChild(card);
    await wait(10 * SECOND);
    house.runAutomation();
    await wait(6 * SECOND);
    expect(card.history[0].entity).toBe(AUTOMATION);
  });
});
