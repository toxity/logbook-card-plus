import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../src/multiple-logbook-card';

/*
 * `minimal_duration` and `max_items` of an entity, through the card's own data path: setConfig, the API calls (only
 * `hass.callApi` is mocked), filters, merging, sorting and limits.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Config = Record<string, unknown>;
/** Seconds after 10:00, then the state or the custom log message. */
type Events = [number, string][];
interface EntityData {
  states?: Events;
  logs?: Events;
}

const BASE = new Date('2026-12-14T10:00:00Z').valueOf();
const time = (seconds: number): string => new Date(BASE + seconds * 1000).toISOString();

const createCard = (data: Record<string, EntityData>, config: Config): any => {
  const card = document.createElement('multiple-logbook-card') as any;
  card.hass = {
    language: 'en',
    locale: { language: 'en' },
    states: Object.fromEntries(Object.keys(data).map(id => [id, { entity_id: id, attributes: {} }])),
    formatEntityState: (entity: any) => entity.state,
    callApi: (_method: string, uri: string) => {
      const [, ids] = uri.match(/entity(?:_id)?=([^&]+)/) ?? [];
      return Promise.resolve(
        uri.startsWith('history/')
          ? (ids as string).split(',').map(entity =>
              (data[entity].states ?? []).map(([at, state]) => ({
                entity_id: entity,
                state,
                attributes: {},
                last_changed: time(at),
              })),
            )
          : (data[ids as string].logs ?? []).map(([at, message]) => ({
              when: time(at),
              name: ids,
              message,
              context_service: 'log',
            })),
      );
    },
  };
  card.setConfig({ type: 'custom:multiple-logbook-card', ...config });
  return card;
};

const describeEvent = (event: any): string =>
  event.type === 'history' ? `${event.stateObj.entity_id} ${event.state}` : `${event.entity} "${event.message}"`;

/** Everything the card does after setConfig, except its timers, is in promises that are already running. */
const settled = (): Promise<void> => new Promise(done => setTimeout(done));

/** The lines of the card, top to bottom, as `entity state` or `entity "custom log"`. */
const lines = async (data: Record<string, EntityData>, config: Config): Promise<string[]> => {
  const card = createCard(data, config);
  await settled();
  expect(card.lastHistoryChanged).toBeDefined();
  return card.history.map(describeEvent);
};

beforeEach(() => {
  // Only the date: the last state of an entity lasts until now.
  vi.useFakeTimers({ toFake: ['Date'], now: BASE + 1000 * 1000 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('minimal_duration of an entity', () => {
  // The door is open for 19 s, the motion lasts 30 s, then 90 s.
  const data = {
    door: {
      states: [
        [0, 'closed'],
        [100, 'open'],
        [119, 'closed'],
      ] as Events,
    },
    motion: {
      states: [
        [0, 'clear'],
        [200, 'detected'],
        [230, 'clear'],
        [400, 'detected'],
        [490, 'clear'],
      ] as Events,
    },
  };
  const show = (card: Config, door: Config = {}, motion: Config = {}): Promise<string[]> =>
    lines(data, {
      desc: false,
      ...card,
      entities: [
        { entity: 'door', ...door },
        { entity: 'motion', ...motion },
      ],
    });

  const doorWithOpening = ['door closed', 'door open', 'door closed'];
  const allMotion = ['motion clear', 'motion detected', 'motion clear', 'motion detected', 'motion clear'];
  const longMotion = ['motion clear', 'motion detected', 'motion clear'];
  const only = (result: string[], entity: string): string[] => result.filter(line => line.startsWith(entity));

  test("entities without it use the card's", async () => {
    const result = await show({ minimal_duration: 60 });
    expect(only(result, 'door')).toEqual(['door closed']);
    expect(only(result, 'motion')).toEqual(longMotion);
  });

  test('0 turns the filter of the card off for that entity only', async () => {
    const result = await show({ minimal_duration: 60 }, { minimal_duration: 0 });
    expect(only(result, 'door')).toEqual(doorWithOpening);
    expect(only(result, 'motion')).toEqual(longMotion);
  });

  test('works without one on the card', async () => {
    const result = await show({}, {}, { minimal_duration: 60 });
    expect(only(result, 'door')).toEqual(doorWithOpening);
    expect(only(result, 'motion')).toEqual(longMotion);
  });

  test('two entities can have different values, below and above the one of the card', async () => {
    const result = await show({ minimal_duration: 60 }, { minimal_duration: 10 }, { minimal_duration: 100 });
    expect(only(result, 'door')).toEqual(doorWithOpening);
    expect(only(result, 'motion')).toEqual(['motion clear']);
  });

  test('is in seconds, and an event of exactly that duration stays', async () => {
    expect(only(await show({}, { minimal_duration: 19 }), 'door')).toEqual(doorWithOpening);
    expect(only(await show({}, { minimal_duration: 20 }), 'door')).toEqual(['door closed']);
  });

  test.each([undefined, null])("%s, as when cleared, uses the card's", async value => {
    const result = await show({ minimal_duration: 60 }, { minimal_duration: value });
    expect(only(result, 'door')).toEqual(['door closed']);
  });

  test('filters before merging: the states around a hidden event become one', async () => {
    const card = createCard(data, { entities: [{ entity: 'door', minimal_duration: 60 }] });
    await settled();
    expect(card.history).toHaveLength(1);
    expect(card.history[0].start.toISOString()).toBe(time(0));
    expect(card.history[0].end.toISOString()).toBe(time(1000));
    // The time of the hidden opening isn't counted, as with the option of the card.
    expect(card.history[0].duration).toBe((1000 - 19) * 1000);
  });

  test("gives the same result as the card's option with the same value", async () => {
    const onCard = await show({ minimal_duration: 60 });
    const onEntities = await show({}, { minimal_duration: 60 }, { minimal_duration: 60 });
    expect(onEntities).toEqual(onCard);
  });

  test("doesn't hide custom logs", async () => {
    const withLogs = { door: { ...data.door, logs: [[105, 'Rang']] as Events } };
    expect(
      await lines(withLogs, { desc: false, entities: [{ entity: 'door', custom_logs: true, minimal_duration: 60 }] }),
    ).toEqual(['door closed', 'door "Rang"']);
  });
});

describe('max_items of an entity', () => {
  // Six motion events after the only change of the thermostat.
  const data = {
    thermostat: {
      states: [
        [0, '20'],
        [50, '21'],
      ] as Events,
    },
    motion: {
      states: [
        [100, 'm1'],
        [200, 'm2'],
        [300, 'm3'],
        [400, 'm4'],
        [500, 'm5'],
        [600, 'm6'],
      ] as Events,
    },
  };
  const show = (card: Config, motion: Config = {}, thermostat: Config = {}): Promise<string[]> =>
    lines(data, {
      ...card,
      entities: [
        { entity: 'motion', ...motion },
        { entity: 'thermostat', ...thermostat },
      ],
    });

  test('keeps the newest events of that entity, newest first', async () => {
    expect(await show({}, { max_items: 2 })).toEqual(['motion m6', 'motion m5', 'thermostat 21', 'thermostat 20']);
  });

  test('keeps the newest events when the oldest come first too', async () => {
    expect(await show({ desc: false }, { max_items: 2 })).toEqual([
      'thermostat 20',
      'thermostat 21',
      'motion m5',
      'motion m6',
    ]);
  });

  test('two entities can have different limits', async () => {
    expect(await show({}, { max_items: 3 }, { max_items: 1 })).toEqual([
      'motion m6',
      'motion m5',
      'motion m4',
      'thermostat 21',
    ]);
  });

  test('leaves room for rare events in the limit of the card', async () => {
    expect(await show({ max_items: 4 })).toEqual(['motion m6', 'motion m5', 'motion m4', 'motion m3']);
    expect(await show({ max_items: 4 }, { max_items: 2 })).toEqual([
      'motion m6',
      'motion m5',
      'thermostat 21',
      'thermostat 20',
    ]);
  });

  test('is an extra limit: the one of the card still applies to the whole list', async () => {
    expect(await show({ max_items: 3 }, { max_items: 2 })).toEqual(['motion m6', 'motion m5', 'thermostat 21']);
    expect(await show({ max_items: 1 }, { max_items: 5 })).toEqual(['motion m6']);
  });

  test('the limit of the card keeps its meaning in ascending order: the first lines', async () => {
    expect(await show({ desc: false, max_items: 3 }, { max_items: 2 })).toEqual([
      'thermostat 20',
      'thermostat 21',
      'motion m5',
    ]);
  });

  test.each([undefined, 0, -1, 2, 10])('%s on an entity with two events or fewer changes nothing', async value => {
    expect(await show({}, {}, { max_items: value })).toEqual(await show({}));
  });

  test.each([undefined, 0, -1])('%s means no limit', async value => {
    expect(await show({}, { max_items: value })).toHaveLength(8);
    // The same convention as the option of the card.
    expect(await show({ max_items: value })).toHaveLength(8);
  });

  test('counts after hidden_state', async () => {
    expect(await show({}, { max_items: 2, hidden_state: ['m6', 'm4'] }, { max_items: 1 })).toEqual([
      'motion m5',
      'motion m3',
      'thermostat 21',
    ]);
  });

  test('counts after minimal_duration and merging', async () => {
    const door = {
      states: [
        [0, 'closed'],
        [100, 'open'],
        [200, 'closed'],
        [300, 'open'], // 5 s: hidden, so the closed states around it are one line
        [305, 'closed'],
        [400, 'unknown'], // merged into the previous line
      ] as Events,
    };
    const entity = { entity: 'door', minimal_duration: 60 };
    expect(await lines({ door }, { entities: [entity] })).toEqual(['door closed', 'door open', 'door closed']);

    const card = createCard({ door }, { entities: [{ ...entity, max_items: 2 }] });
    await settled();
    expect(card.history.map(describeEvent)).toEqual(['door closed', 'door open']);
    expect(card.history[0].start.toISOString()).toBe(time(200));
    expect(card.history[0].end.toISOString()).toBe(time(1000));
  });

  describe('with custom logs', () => {
    const doorData = {
      door: {
        states: [
          [100, 'open'],
          [300, 'closed'],
        ] as Events,
        logs: [
          [0, 'A'],
          [200, 'B'],
          [400, 'C'],
        ] as Events,
      },
      light: { states: [[50, 'on']] as Events, logs: [[250, 'L']] as Events },
    };
    const door = { entity: 'door', custom_logs: true };
    const light = { entity: 'light', custom_logs: true };

    test.each([
      [1, ['door "C"']],
      [2, ['door "C"', 'door closed']],
      [3, ['door "C"', 'door closed', 'door "B"']],
      [5, ['door "C"', 'door closed', 'door "B"', 'door open', 'door "A"']],
    ])('counts state changes and custom logs together: %i', async (max_items, expected) => {
      expect(await lines(doorData, { entities: [{ ...door, max_items }] })).toEqual(expected);
    });

    test('counts only the events of that entity', async () => {
      expect(await lines(doorData, { entities: [{ ...door, max_items: 2 }, light] })).toEqual([
        'door "C"',
        'door closed',
        'light "L"',
        'light on',
      ]);
      expect(await lines(doorData, { entities: [door, { ...light, max_items: 1 }] })).toEqual([
        'door "C"',
        'door closed',
        'light "L"',
        'door "B"',
        'door open',
        'door "A"',
      ]);
    });

    test('limits custom logs alone', async () => {
      expect(await lines(doorData, { entities: [{ ...door, show_history: false, max_items: 2 }] })).toEqual([
        'door "C"',
        'door "B"',
      ]);
    });
  });

  test('entities that do not exist do not shift the limits of the others', async () => {
    expect(
      await lines(data, {
        entities: [{ entity: 'gone', max_items: 5 }, { entity: 'motion', max_items: 1 }, { entity: 'thermostat' }],
      }),
    ).toEqual(['motion m6', 'thermostat 21', 'thermostat 20']);
  });

  test('the same entity listed twice has a limit per entry', async () => {
    const result = await lines(data, {
      entities: [
        { entity: 'motion', label: 'One', max_items: 1 },
        { entity: 'motion', label: 'Two', max_items: 2 },
      ],
    });
    expect(result.sort()).toEqual(['motion m5', 'motion m6', 'motion m6']);
  });

  test.each([1.5, '3', null])('%s is refused, as on the card, naming the entity', value => {
    const config = { type: 'custom:multiple-logbook-card', entities: [{ entity: 'light.a', max_items: value }] };
    const card = document.createElement('multiple-logbook-card') as any;
    expect(() => card.setConfig(config)).toThrow('max_items must be an integer (light.a)');
  });
});

describe('both options', () => {
  test('are shown in the card', async () => {
    const data = {
      door: {
        states: [
          [0, 'closed'],
          [100, 'open'],
          [119, 'closed'],
        ] as Events,
      },
      motion: {
        states: [
          [0, 'clear'],
          [200, 'detected'],
          [230, 'clear'],
          [400, 'detected'],
          [490, 'clear'],
        ] as Events,
      },
    };
    const card = createCard(data, {
      minimal_duration: 60,
      entities: [
        { entity: 'door', minimal_duration: 0, max_items: 2 },
        { entity: 'motion', max_items: 1 },
      ],
    });
    document.body.appendChild(card);
    try {
      await settled();
      expect(card.shadowRoot.querySelectorAll('.item')).toHaveLength(3);
      const text = [...card.shadowRoot.querySelectorAll('.item')].map(item =>
        ['.entity', '.state'].map(selector => (item as Element).querySelector(selector)?.textContent).join(' '),
      );
      expect(text).toEqual(['motion clear', 'door closed', 'door open']);
    } finally {
      card.remove();
    }
  });
});

/* The expected lists were checked against the card before these options were added. */
describe('a config without the options is not affected', () => {
  const data = {
    door: {
      states: [
        [0, 'closed'],
        [100, 'open'],
        [119, 'closed'],
        [300, 'open'],
        [400, 'closed'],
      ] as Events,
      logs: [
        [100, 'D1'],
        [400, 'D2'],
      ] as Events,
    },
    // Same times as the door: the order of simultaneous events must not change either.
    lamp: {
      states: [
        [0, 'off'],
        [100, 'on'],
        [300, 'unavailable'],
        [400, 'off'],
      ] as Events,
      logs: [[100, 'L1']] as Events,
    },
  };
  const entities = [
    { entity: 'door', custom_logs: true },
    { entity: 'lamp', custom_logs: true, hidden_state: ['unavailable'] },
  ];
  const ascending = [
    'door closed',
    'lamp off',
    'door open',
    'lamp on',
    'door "D1"',
    'lamp "L1"',
    'door closed',
    'door open',
    'door closed',
    'lamp off',
    'door "D2"',
  ];

  test('all events, in both orders', async () => {
    expect(await lines(data, { desc: false, entities })).toEqual(ascending);
    expect(await lines(data, { entities })).toEqual([...ascending].reverse());
  });

  test('with the options of the card', async () => {
    expect(await lines(data, { entities, max_items: 4, minimal_duration: 60 })).toEqual([
      'door "D2"',
      'lamp off',
      'door closed',
      'door open',
    ]);
  });
});

test.each(['60', 'one minute'])('refuses the text %o as minimal_duration of an entity', minimal_duration => {
  const card = document.createElement('multiple-logbook-card') as any;
  const config = { entities: [{ entity: 'light.a', minimal_duration }] };
  expect(() => card.setConfig(config)).toThrow('minimal_duration must be a positive integer (light.a)');
});

test.each([undefined, null, 0, 1.5])('accepts %o as minimal_duration of an entity', minimal_duration => {
  const card = document.createElement('multiple-logbook-card') as any;
  expect(() => card.setConfig({ entities: [{ entity: 'light.a', minimal_duration }] })).not.toThrow();
});
