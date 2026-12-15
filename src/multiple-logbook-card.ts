/* eslint-disable @typescript-eslint/no-explicit-any */

import { html, TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

import './logbook-date';
import './logbook-duration';
import { EntityCardConfig, ExtendedHomeAssistant, HistoryOrCustomLogEvent, MultipleLogbookCardConfig } from './types';
import { findAutomations, getAutomationRuns } from './automations';
import { DEFAULT_SHOW, DEFAULT_SEPARATOR_STYLE } from './const';
import { getMultipleLogbookCardForm, LovelaceConfigForm } from './config-form';
import { EntityCustomLogConfig, getCustomLogsPromise } from './custom-logs';
import { EntityHistoryConfig, fetchStates, toHistory } from './history';
import { toStateMapRegex, toHiddenRegex, toCustomLogMapRegex, toDurationConfig } from './config-helpers';
import { LogbookBaseCard } from './logbook-base-card';
import { checkBaseConfig } from './config-validator';
import { addCustomCard } from './ha/custom-card';
import { localize } from './localize/localize';
import { calculateStartDate, dayToHours } from './date-helpers';

const byStart = (a: HistoryOrCustomLogEvent, b: HistoryOrCustomLogEvent): number =>
  a.start.valueOf() - b.start.valueOf();

addCustomCard(
  'multiple-logbook-card',
  'Multiple entity Logbook Card',
  'A custom card to display history for multiple entities',
);

@customElement('multiple-logbook-card')
export class MultipleLogbookCard extends LogbookBaseCard {
  public static getConfigForm(): LovelaceConfigForm {
    return getMultipleLogbookCardForm();
  }

  public static getStubConfig(
    _hass: ExtendedHomeAssistant,
    entities: string[],
    entitiesFallback: string[] = [],
  ): Record<string, unknown> {
    return {
      entities: [...entities, ...entitiesFallback].slice(0, 2).map(entity => ({ entity })),
    };
  }

  // Add any properties that should cause your element to re-render here
  @property({ type: Object }) public hass!: ExtendedHomeAssistant;
  @state() protected config!: MultipleLogbookCardConfig;

  constructor() {
    super();
    this.mode = 'multiple';
  }

  public setConfig(config: MultipleLogbookCardConfig): void {
    checkBaseConfig(config);

    if (!config.entities && !Array.isArray(config.entities)) {
      throw new Error(localize('multiple_logbook_card.missing_entities'));
    }

    if (config.entities.length === 0) {
      throw new Error(localize('multiple_logbook_card.missing_entities'));
    }

    for (const { entity, max_items, minimal_duration } of config.entities) {
      if (minimal_duration != null && typeof minimal_duration !== 'number') {
        throw new Error(`${localize('common.invalid_minimal_duration')} (${entity})`);
      }
      if (max_items !== undefined && !Number.isInteger(max_items)) {
        throw new Error(`${localize('common.invalid_max_items')} (${entity})`);
      }
    }

    for (const list of [config.automations?.include, config.automations?.exclude]) {
      if (list && !Array.isArray(list)) {
        throw new Error(localize('multiple_logbook_card.invalid_automations'));
      }
    }

    //Check for attributes / states / hidden_state

    this.config = {
      desc: true,
      max_items: -1,
      no_event: localize('common.default_no_event'),
      attributes: [],
      scroll: true,
      custom_logs: false,
      show_history: true,
      ...config,
      hours_to_show: config.hours_to_show
        ? config.hours_to_show
        : config.history
        ? dayToHours(config.history)
        : undefined,
      entities: config.entities?.map(e => ({
        attributes: e.attributes ?? [],
        entity: e.entity,
        label: e.label,
        state_map: e.state_map,
        hidden_state: e.hidden_state,
        custom_logs: e.custom_logs,
        custom_log_map: e.custom_log_map,
        show_history: e.show_history,
        minimal_duration: e.minimal_duration,
        max_items: e.max_items,
      })),
      show: { ...DEFAULT_SHOW, ...config.show },
      duration: toDurationConfig(config.duration),
      duration_labels: { ...config.duration_labels },
      separator_style: { ...DEFAULT_SEPARATOR_STYLE, ...config.separator_style },
    };
    this.resetHistory();
  }

  protected getTrackedEntities(): string[] {
    const automations = this.config.automations ? findAutomations(this.hass, this.config.automations) : [];
    return [...this.config.entities!.map(entity => entity.entity!), ...automations];
  }

  protected fetchEvents(): Promise<() => HistoryOrCustomLogEvent[]> | undefined {
    const config = this.config;
    const existingEntities = config.entities!.filter(entity => !!entity.entity && !!this.hass.states[entity.entity]);
    if (existingEntities.length === 0) {
      return undefined;
    }

    const startDate = calculateStartDate(config.hours_to_show);
    const showsHistory = (entity: EntityCardConfig): boolean => entity.show_history ?? config.show_history ?? true;

    const historyConfigs = existingEntities.map(
      (entity): EntityHistoryConfig => ({
        attributes: entity.attributes,
        entity: entity.entity!,
        entity_name: entity.label,
        hidden_state_regexp: toHiddenRegex(entity.hidden_state),
        state_map: toStateMapRegex(entity.state_map),
        date_format: config.date_format,
        minimal_duration: entity.minimal_duration ?? config.minimal_duration,
      }),
    );
    const customLogs = existingEntities.map(entity => {
      const customLogConfig: EntityCustomLogConfig = {
        entity: entity.entity!,
        entity_name: entity.label ?? this.hass.states[entity.entity!].attributes.friendly_name,
        custom_logs: entity.custom_logs === true || false,
        log_map: toCustomLogMapRegex(entity.custom_log_map),
      };
      return getCustomLogsPromise(this.hass, customLogConfig, startDate);
    });

    return Promise.all([
      fetchStates(
        this.hass,
        existingEntities.filter(showsHistory).map(entity => entity.entity!),
        startDate,
      ),
      Promise.all(customLogs),
      getAutomationRuns(this.hass, config.automations, startDate),
    ]).then(([states, logs, automationRuns]) => () => {
      const histories = existingEntities.map((entity, i) =>
        showsHistory(entity) ? toHistory(states[entity.entity!] ?? [], this.hass, historyConfigs[i]) : [],
      );
      let allHistory: HistoryOrCustomLogEvent[] = [...histories, ...logs, automationRuns].flat().sort(byStart);

      existingEntities.forEach((entity, i) => {
        if (entity.max_items && entity.max_items > 0) {
          const events = [...histories[i], ...logs[i]].sort(byStart);
          const dropped = new Set(events.slice(0, -entity.max_items));
          allHistory = allHistory.filter(event => !dropped.has(event));
        }
      });

      if (config.desc) {
        allHistory = allHistory.reverse();
      }
      if (config.max_items && config.max_items > 0) {
        allHistory = allHistory.splice(0, config.max_items);
      }
      return allHistory;
    });
  }

  protected render(): TemplateResult | void {
    if (!this.config || !this.hass || !this.lastHistoryChanged) {
      return html``;
    }

    const contentCardClass = this.config.scroll ? 'card-content-scroll' : '';

    return html`
      <ha-card tabindex="0">
        ${this.config.title
          ? html`
              <h1 aria-label=${this.config.title} class="card-header">${this.config.title}</h1>
            `
          : ''}
        <div class="card-content ${contentCardClass} grid" style="[[contentStyle]]">
          ${this.renderHistory(this.history, this.config)}
        </div>
      </ha-card>
    `;
  }
}
