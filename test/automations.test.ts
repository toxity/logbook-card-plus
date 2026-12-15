import { beforeEach, describe, expect, test, vi } from 'vitest';
import '../src/multiple-logbook-card';
import { findAutomations, getAutomationRuns } from '../src/automations';
import { LogbookEntry } from '../src/custom-logs';
import { AutomationsConfig, CustomLogEvent } from '../src/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const LIGHT_OFF = 'automation.light_off';
const LIGHT_ON = 'automation.light_on';
const NO_AREA = 'automation.no_area';

const run = (entity_id: string, when: string, source = 'state of binary_sensor.motion'): LogbookEntry =>
  ({ entity_id, when, source, name: 'Old name', message: `triggered by ${source}`, domain: 'automation' } as any);

const buildHass = (entries: LogbookEntry[] = []): any => ({
  locale: { language: 'en', time_format: 'language' },
  states: {
    [LIGHT_OFF]: { entity_id: LIGHT_OFF, state: 'on', attributes: { friendly_name: 'Light off' } },
    [LIGHT_ON]: { entity_id: LIGHT_ON, state: 'on', attributes: { friendly_name: 'Light on' } },
    [NO_AREA]: { entity_id: NO_AREA, state: 'on', attributes: {} },
    'light.garage': { entity_id: 'light.garage', state: 'on', attributes: {} },
  },
  entities: {
    [LIGHT_OFF]: { area_id: 'garage' },
    [LIGHT_ON]: { area_id: 'garage' },
    [NO_AREA]: {},
    'automation.removed': { area_id: 'garage' },
    'automation.kitchen': { area_id: 'kitchen' },
    'light.garage': { area_id: 'garage' },
  },
  callApi: vi.fn((_method: string, uri: string) => Promise.resolve(uri.startsWith('logbook/') ? entries : [])),
});

const start = new Date('2026-12-14T00:00:00Z');
const runs = (entries: LogbookEntry[], config: AutomationsConfig = { area: 'garage' }): Promise<CustomLogEvent[]> =>
  getAutomationRuns(buildHass(entries), config, start);

beforeEach(() => {
  localStorage.setItem('selectedLanguage', 'en');
});

describe('findAutomations', () => {
  test.each<[string, AutomationsConfig, string[]]>([
    ['nothing without an area or a list', {}, []],
    ['existing automations of the area only', { area: 'garage' }, [LIGHT_OFF, LIGHT_ON]],
    ['nothing for an area without automations', { area: 'attic' }, []],
    ['the area minus the excluded ones', { area: 'garage', exclude: [LIGHT_ON] }, [LIGHT_OFF]],
    ['the area plus the included ones', { area: 'garage', include: [NO_AREA] }, [LIGHT_OFF, LIGHT_ON, NO_AREA]],
    ['included ones without an area', { include: [NO_AREA] }, [NO_AREA]],
    ['an included one of the area once', { area: 'garage', include: [LIGHT_ON] }, [LIGHT_OFF, LIGHT_ON]],
    ['exclude wins over include', { include: [NO_AREA, LIGHT_ON], exclude: [NO_AREA] }, [LIGHT_ON]],
    ['not an included one that was removed', { include: ['automation.gone'] }, []],
  ])('%s', (_, config, expected) => {
    expect(findAutomations(buildHass(), config)).toEqual(expected);
  });

  test('included ones work when Home Assistant gives no entity registry', () => {
    const hass = { ...buildHass(), entities: undefined };
    expect(findAutomations(hass, { area: 'garage', include: [NO_AREA] })).toEqual([NO_AREA]);
  });
});

describe('getAutomationRuns', () => {
  test.each([undefined, {}, { area: 'attic' }])('makes no request when there is nothing to show (%o)', async config => {
    const hass = buildHass();
    expect(await getAutomationRuns(hass, config, start)).toEqual([]);
    expect(hass.callApi).not.toHaveBeenCalled();
  });

  test('reads all the automations with one request', async () => {
    const hass = buildHass();
    await getAutomationRuns(hass, { area: 'garage', include: [NO_AREA] }, start);
    expect(hass.callApi).toHaveBeenCalledTimes(1);
    expect(hass.callApi.mock.calls[0][1]).toContain(
      `logbook/2026-12-14T00:00:00.000Z?entity=${LIGHT_OFF},${LIGHT_ON},${NO_AREA}&end_time=`,
    );
  });

  test.each(['state of binary_sensor.motion', 'time pattern', 'sun event sunset', undefined])(
    'says only that it was triggered, whatever the source (%s)',
    async source => {
      const [event] = await runs([run(LIGHT_OFF, '2026-12-14T21:25:00Z', source)]);
      expect(event).toEqual({
        type: 'customLog',
        start: new Date('2026-12-14T21:25:00Z'),
        entity: LIGHT_OFF,
        entity_name: 'Light off',
        name: '',
        message: 'triggered',
        icon: undefined,
        icon_color: 'var(--blue-color, blue)',
      });
    },
  );

  test('uses the entity id when the automation has no name', async () => {
    const [event] = await runs([run(NO_AREA, '2026-12-14T21:25:00Z')], { include: [NO_AREA] });
    expect(event.entity_name).toBe(NO_AREA);
  });

  test('leaves out everything that is not a run of these automations', async () => {
    const when = '2026-12-14T21:25:00Z' as any;
    const entries: LogbookEntry[] = [
      { when, entity_id: LIGHT_OFF, name: 'Light off', state: 'on' },
      { when, entity_id: LIGHT_OFF, name: 'Light off', message: 'written with logbook.log', context_service: 'log' },
      run('automation.other', when),
    ];
    expect(await runs(entries)).toEqual([]);
  });

  test.each([
    ['light-blue', 'var(--light-blue-color, light-blue)'],
    ['#ff0000', '#ff0000'],
    ['rgb(1, 2, 3)', 'rgb(1, 2, 3)'],
    ['var(--my-color)', 'var(--my-color)'],
    ['', 'var(--blue-color, blue)'],
  ])('icon_color %s becomes %s', async (icon_color, expected) => {
    const config = { area: 'garage', icon: 'mdi:flash', icon_color };
    const [event] = await runs([run(LIGHT_OFF, '2026-12-14T21:25:00Z')], config);
    expect(event).toMatchObject({ icon: 'mdi:flash', icon_color: expected });
  });

  test('translates the word', async () => {
    localStorage.setItem('selectedLanguage', 'fr');
    const [event] = await runs([run(LIGHT_OFF, '2026-12-14T21:25:00Z')]);
    expect(event.message).toBe('déclenchée');
  });
});

describe('multiple-logbook-card', () => {
  const render = async (entries: LogbookEntry[], config: Record<string, unknown>): Promise<any> => {
    const card = document.createElement('multiple-logbook-card') as any;
    card.hass = buildHass(entries);
    card.setConfig({ hours_to_show: 24, ...config });
    document.body.appendChild(card);
    await vi.waitFor(() => expect(card.shadowRoot.querySelector('ha-card')).toBeTruthy());
    card.remove();
    return card;
  };
  const lines = (card: any): string[] =>
    [...card.shadowRoot.querySelectorAll('.custom-log .item-content')].map((line: any) =>
      line.textContent.replace(/\s+/g, ' ').trim(),
    );
  const entities = [{ entity: 'light.garage' }];
  const older = run(LIGHT_ON, '2026-12-14T20:00:00Z');
  const newer = run(LIGHT_OFF, '2026-12-14T21:25:00Z');

  test('writes the name and "triggered", newest first', async () => {
    const card = await render([older, newer], { entities, automations: { area: 'garage' } });
    expect(lines(card)).toEqual(['Light off triggered', 'Light on triggered']);
    const badge = card.shadowRoot.querySelector('.custom-log state-badge');
    expect(badge.color).toBe('var(--blue-color, blue)');
    expect(badge.overrideIcon).toBeUndefined();
  });

  test("the card's max_items counts them", async () => {
    const card = await render([older, newer], { entities, max_items: 1, automations: { area: 'garage' } });
    expect(lines(card)).toEqual(['Light off triggered']);
  });

  test("an entity's max_items doesn't drop them", async () => {
    const limited = [{ entity: 'light.garage', max_items: 1 }];
    const card = await render([older, newer], { entities: limited, automations: { area: 'garage' } });
    expect(lines(card)).toHaveLength(2);
  });

  test('without the option, makes no request for them', async () => {
    const card = await render([older, newer], { entities });
    expect(lines(card)).toEqual([]);
    expect(card.hass.callApi.mock.calls.filter(([, uri]: string[]) => uri.startsWith('logbook/'))).toEqual([]);
  });

  test('custom logs of an entity keep their name and message', async () => {
    const card = await render([newer], {
      entities: [{ entity: LIGHT_OFF, label: 'Off', show_history: false, custom_logs: true }],
    });
    expect(lines(card)).toEqual(['Off Old name - triggered by state of binary_sensor.motion']);
  });

  test.each(['include', 'exclude'])('%s must be a list', key => {
    const card = document.createElement('multiple-logbook-card') as any;
    expect(() => card.setConfig({ entities, automations: { [key]: LIGHT_ON } })).toThrow('must be lists');
  });
});
