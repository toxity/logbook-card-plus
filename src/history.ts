import { HassEntity } from 'home-assistant-js-websocket/dist/types';
import { History, ExtendedHomeAssistant, AttributeConfig, HiddenRegExp, StateMapRegexp } from './types';

import {
  extractAttributes,
  filterEntry,
  filterIfDurationIsLessThanMinimal,
  mapIcon,
  mapState,
  squashSameState,
} from './entity-helper';

export interface EntityHistoryConfig {
  attributes?: AttributeConfig[];
  date_format?: string | 'relative';
  entity: string;
  entity_name?: string;
  hidden_state_regexp: Array<HiddenRegExp>;
  minimal_duration?: number;
  state_map?: StateMapRegexp[];
}

export const toHistory = (
  entityHistory: HassEntity[],
  hass: ExtendedHomeAssistant,
  config: EntityHistoryConfig,
): History[] => {
  return (
    entityHistory //empty if no history
      //an attribute change repeats the state: keep the first row only, so the duration is the whole state's
      .filter((h, i, arr) => i === 0 || h.state !== arr[i - 1].state)
      .map(h => ({
        type: 'history',
        stateObj: h,
        entity_name: config.entity_name || h.attributes.friendly_name || config.entity,
        state: h.state,
        label: mapState(hass, h, config.state_map || []),
        start: new Date(h.last_changed),
        attributes: extractAttributes(h, config, hass),
        icon: mapIcon(h, config.state_map || []),
      }))
      .map((x, i, arr) => {
        if (i < arr.length - 1) {
          return {
            ...x,
            end: arr[i + 1].start,
          };
        }
        return { ...x, end: new Date() };
      })
      .map(
        x =>
          ({
            ...x,
            duration: x.end.valueOf() - x.start.valueOf(),
          } as History),
      )
      .filter(entry => filterIfDurationIsLessThanMinimal(config, entry))
      //squash same state or unknown with previous state
      .reduce(squashSameState, [])
      .filter(entry => filterEntry(config, entry))
  );
};

/** The recorded states by entity id, read with a single request. Entities without any are left out. */
export const fetchStates = async (
  hass: ExtendedHomeAssistant,
  entities: string[],
  startDate: Date,
): Promise<Record<string, HassEntity[]>> => {
  if (entities.length === 0) {
    return {};
  }

  const uri =
    'history/period/' +
    startDate.toISOString() +
    '?filter_entity_id=' +
    [...new Set(entities)].join(',') +
    '&end_time=' +
    new Date().toISOString();

  const response = await hass.callApi<Array<HassEntity[]>>('GET', uri);
  return Object.fromEntries(response.filter(states => states.length > 0).map(states => [states[0].entity_id, states]));
};
