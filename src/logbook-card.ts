/* eslint-disable @typescript-eslint/no-explicit-any */

import { html, TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { hasAction } from 'custom-card-helpers';

import './logbook-date';
import './logbook-duration';
import { LogbookCardConfig, ExtendedHomeAssistant, HistoryOrCustomLogEvent } from './types';
import { DEFAULT_SHOW, DEFAULT_SEPARATOR_STYLE } from './const';
import { getLogbookCardForm, LovelaceConfigForm } from './config-form';
import { localize } from './localize/localize';
import { actionHandler } from './action-handler-directive';
import { EntityCustomLogConfig, getCustomLogsPromise } from './custom-logs';
import { EntityHistoryConfig, fetchStates, toHistory } from './history';
import { toCustomLogMapRegex, toDurationConfig, toHiddenRegex, toStateMapRegex } from './config-helpers';
import { LogbookBaseCard } from './logbook-base-card';
import { checkBaseConfig } from './config-validator';
import { addCustomCard } from './ha/custom-card';
import { calculateStartDate, dayToHours } from './date-helpers';
import { classMap } from 'lit/directives/class-map.js';

addCustomCard('logbook-card', 'Logbook Card', 'A custom card to display entity history');

@customElement('logbook-card')
export class LogbookCard extends LogbookBaseCard {
  public static getConfigForm(): LovelaceConfigForm {
    return getLogbookCardForm();
  }

  public static getStubConfig(
    _hass: ExtendedHomeAssistant,
    entities: string[],
    entitiesFallback: string[] = [],
  ): Record<string, unknown> {
    return {
      entity: entities[0] ?? entitiesFallback[0],
    };
  }

  @state() protected config!: LogbookCardConfig;

  public setConfig(config: LogbookCardConfig): void {
    checkBaseConfig(config);
    if (!config.entity) {
      throw new Error(localize('logbook_card.missing_entity'));
    }
    if (config.hidden_state && !Array.isArray(config.hidden_state)) {
      throw new Error(localize('logbook_card.invalid_hidden_state'));
    }
    if (config.state_map && !Array.isArray(config.state_map)) {
      throw new Error(localize('logbook_card.invalid_state_map'));
    }
    if (config.custom_log_map && !Array.isArray(config.custom_log_map)) {
      throw new Error(localize('logbook_card.invalid_custom_log_map'));
    }
    if (config.attributes && !Array.isArray(config.attributes)) {
      throw new Error(localize('logbook_card.invalid_attributes'));
    }

    this.config = {
      history: 5,
      hidden_state: [],
      desc: true,
      max_items: -1,
      no_event: localize('common.default_no_event'),
      attributes: [],
      scroll: true,
      custom_logs: false,
      show_history: true,
      custom_log_map: [],
      allow_copy: false,
      ...config,
      hours_to_show: config.hours_to_show
        ? config.hours_to_show
        : config.history
        ? dayToHours(config.history)
        : undefined,
      state_map: config.state_map,
      hidden_state_regexp: toHiddenRegex(config.hidden_state),
      show: { ...DEFAULT_SHOW, ...config.show },
      duration: toDurationConfig(config.duration),
      duration_labels: { ...config.duration_labels },
      separator_style: { ...DEFAULT_SEPARATOR_STYLE, ...config.separator_style },
    };

    this.resetHistory();
  }

  protected getTrackedEntities(): string[] {
    return [this.config.entity!];
  }

  protected fetchEvents(): Promise<() => HistoryOrCustomLogEvent[]> | undefined {
    const config = this.config;
    const entity = config.entity!;
    const stateObj = this.hass.states[entity];
    if (!stateObj) {
      return undefined;
    }

    config.title =
      config.title ?? localize('logbook_card.default_title', '{entity}', stateObj.attributes.friendly_name);

    const startDate = calculateStartDate(config.hours_to_show);
    const entityConfig: EntityHistoryConfig = {
      attributes: config.attributes,
      entity,
      state_map: toStateMapRegex(config.state_map),
      hidden_state_regexp: config.hidden_state_regexp,
      date_format: config.date_format,
      minimal_duration: config.minimal_duration,
    };
    const customLogConfig: EntityCustomLogConfig = {
      entity,
      custom_logs: config.custom_logs === true || false,
      log_map: toCustomLogMapRegex(config.custom_log_map || []),
    };

    return Promise.all([
      fetchStates(this.hass, config.show_history ? [entity] : [], startDate),
      getCustomLogsPromise(this.hass, customLogConfig, startDate),
    ]).then(([states, customLogs]) => () => {
      const history = toHistory(states[entity] ?? [], this.hass, entityConfig);
      let historyAndCustomLogs = [...history, ...customLogs].sort((a, b) => a.start.valueOf() - b.start.valueOf());

      if (config.desc) {
        historyAndCustomLogs = historyAndCustomLogs.reverse();
      }

      if (config.max_items && config.max_items > 0) {
        historyAndCustomLogs = historyAndCustomLogs.splice(0, config.max_items);
      }

      return historyAndCustomLogs;
    });
  }

  protected render(): TemplateResult | void {
    if (!this.config || !this.hass || !this.lastHistoryChanged) {
      return html``;
    }

    const contentCardClass = this.config.scroll ? 'card-content-scroll' : '';
    const cardClass = { copy: this.config.allow_copy || false };

    return html`
      <ha-card class=${classMap(cardClass)} tabindex="0">
        <h1
          aria-label=${`${this.config.title}`}
          class="card-header"
          .entity=${`${this.config.entity}`}
          @action=${this._handleAction}
          .actionHandler=${actionHandler({
            hasHold: hasAction(this.config.hold_action),
            hasDoubleClick: hasAction(this.config.double_tap_action),
          })}
        >
          ${this.config.title}
        </h1>
        <div class="card-content ${contentCardClass} grid" style="[[contentStyle]]">
          ${this.renderHistory(this.history, this.config)}
        </div>
      </ha-card>
    `;
  }
}
