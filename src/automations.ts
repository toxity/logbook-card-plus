import { LogbookEntry } from './custom-logs';
import { localize } from './localize/localize';
import { AutomationsConfig, CustomLogEvent, ExtendedHomeAssistant } from './types';

/** The automations assigned to the area in Home Assistant, plus the included ones, minus the excluded ones. */
export const findAutomations = (hass: ExtendedHomeAssistant, config: AutomationsConfig): string[] => {
  const entities = hass.entities ?? {};
  const inArea = config.area
    ? Object.keys(entities).filter(id => id.startsWith('automation.') && entities[id].area_id === config.area)
    : [];
  return [...new Set([...inArea, ...(config.include ?? [])])].filter(
    id => !!hass.states[id] && !config.exclude?.includes(id),
  );
};

// The color picker gives names of theme colors (`light-blue`), YAML can have any CSS color.
const toCssColor = (color: string): string => (/^[a-z-]+$/.test(color) ? `var(--${color}-color, ${color})` : color);

/** One event per run, whatever triggered it. All the automations are read with a single request. */
export const getAutomationRuns = async (
  hass: ExtendedHomeAssistant,
  config: AutomationsConfig | undefined,
  startDate: Date,
): Promise<CustomLogEvent[]> => {
  const automations = config ? findAutomations(hass, config) : [];
  if (!config || automations.length === 0) {
    return [];
  }

  const entries = await hass.callApi<LogbookEntry[]>(
    'GET',
    `logbook/${startDate.toISOString()}?entity=${automations.join(',')}&end_time=${new Date().toISOString()}`,
  );

  return entries
    .filter(entry => entry.domain === 'automation' && !!entry.entity_id && automations.includes(entry.entity_id))
    .map(entry => {
      const entity = entry.entity_id!;
      return {
        type: 'customLog',
        start: new Date(entry.when),
        entity,
        entity_name: hass.states[entity]?.attributes.friendly_name ?? entity,
        name: '',
        message: localize('common.triggered'),
        icon: config.icon || undefined,
        icon_color: toCssColor(config.icon_color || 'blue'),
      };
    });
};
