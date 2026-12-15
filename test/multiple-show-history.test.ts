import { expect, test } from 'vitest';
import '../src/multiple-logbook-card';

/* eslint-disable @typescript-eslint/no-explicit-any */
const requests = (config: Record<string, unknown>): string[] => {
  const calls: string[] = [];
  const card = document.createElement('multiple-logbook-card') as any;
  card.hass = {
    states: { 'light.a': { attributes: {} }, 'light.b': { attributes: {} } },
    callApi: (_method: string, uri: string) => {
      const [, entity] = uri.match(/entity(?:_id)?=([^&]+)/) ?? [];
      calls.push(`${uri.split('/')[0]} ${entity}`);
      return Promise.resolve([]);
    },
  };
  card.setConfig(config);
  return calls.sort();
};

test('loads the history of every entity by default', () => {
  expect(requests({ entities: [{ entity: 'light.a' }, { entity: 'light.b' }] })).toEqual([
    'history light.a',
    'history light.b',
  ]);
});

test('show_history: false on an entity leaves only its custom logs', () => {
  expect(
    requests({ entities: [{ entity: 'light.a', show_history: false, custom_logs: true }, { entity: 'light.b' }] }),
  ).toEqual(['history light.b', 'logbook light.a']);
});

test('the option of an entity wins over the one of the card', () => {
  expect(
    requests({ show_history: false, entities: [{ entity: 'light.a', show_history: true }, { entity: 'light.b' }] }),
  ).toEqual(['history light.a']);
});
