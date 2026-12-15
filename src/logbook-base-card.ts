import { CSSResultGroup, LitElement, PropertyValues, TemplateResult, css, html } from 'lit';
import {
  CustomLogEvent,
  ExtendedHomeAssistant,
  LogbookCardConfigBase,
  Attribute,
  History,
  HistoryOrCustomLogEvent,
} from './types';
import { property, state } from 'lit/decorators.js';
import { handleAction, ActionHandlerEvent, hasAction } from 'custom-card-helpers';
import { actionHandler } from './action-handler-directive';
import { styleMap, StyleInfo } from 'lit/directives/style-map.js';
import { isSameDay } from './date-helpers';
import { HassEntity } from 'home-assistant-js-websocket/dist/types';

// Home Assistant writes state changes to its database every 5 s (`commit_interval` of the recorder), and the history and
// logbook APIs only read the database. Reloading earlier can miss the change that caused the reload.
const RELOAD_DELAY = 6000;
// Changes this soon after the first one are written by then too, so they don't need a reload of their own.
const BURST = 1000;
const REFRESH_INTERVAL = 60 * 1000;
// Covers what changes no tracked state: `logbook.log` entries and the time window.
const REFRESHES_PER_RELOAD = 5;

type ListBuilder = () => HistoryOrCustomLogEvent[];

// `attributes` is made from `stateObj`, and can hold templates that can't be serialized.
const toComparable = (items: HistoryOrCustomLogEvent[]): string =>
  JSON.stringify(items.map(item => ({ ...item, attributes: undefined })));

// Other attributes, like a temperature, change often and aren't events. `last_triggered` is a run of an automation.
type Changes = Pick<HassEntity, 'last_changed' | 'attributes'> | undefined;
const hasNewEvent = (before: Changes, after: Changes): boolean =>
  before !== after &&
  (before?.last_changed !== after?.last_changed ||
    before?.attributes.last_triggered !== after?.attributes.last_triggered);

export abstract class LogbookBaseCard extends LitElement {
  @property({ attribute: false }) public hass!: ExtendedHomeAssistant;

  protected abstract config: LogbookCardConfigBase;
  protected mode: 'multiple' | 'single' = 'single';
  @state() protected history: HistoryOrCustomLogEvent[] = [];
  protected lastHistoryChanged?: Date;

  private trackedEntities: string[] = [];
  private buildList?: ListBuilder;
  private lastRequest = 0;
  private shownRequest = 0;
  private refreshTimer?: NodeJS.Timeout;
  private refreshesSinceReload = 0;
  private reloadTimer?: NodeJS.Timeout;
  private reloadScheduledAt = 0;
  private reloadAgain = false;

  protected _handleAction(ev: ActionHandlerEvent): void {
    if (this.hass && ev.detail.action && !!ev.target && ev.target['entity']) {
      const { tap_action, hold_action, double_tap_action } = this.config;
      // `handleAction` opens more-info for a hold that has no action.
      if (ev.detail.action === 'hold' && !hold_action) {
        return;
      }
      const actionConfig = { entity: ev.target['entity'], tap_action, hold_action, double_tap_action };
      handleAction(this, this.hass, actionConfig, ev.detail.action);
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.updateHistory();
    // Changes from just before the card was opened may not be in the database yet.
    this.scheduleReload();
    this.refreshTimer = setInterval(() => this.refresh(), REFRESH_INTERVAL);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this.refreshTimer);
    clearTimeout(this.reloadTimer);
    this.reloadTimer = undefined;
    this.reloadAgain = false;
  }

  /** The entities whose changes reload the list. */
  protected abstract getTrackedEntities(): string[];

  /** Requests the data. The result makes the list from it, as of the moment it is called. */
  protected abstract fetchEvents(): Promise<ListBuilder> | undefined;

  updateHistory(): void {
    if (!this.hass || !this.config) {
      return;
    }
    this.trackedEntities = this.getTrackedEntities();
    const events = this.fetchEvents();
    if (!events) {
      return;
    }

    const request = ++this.lastRequest;
    this.refreshesSinceReload = 0;
    events.then(
      buildList => {
        // A newer response is already shown.
        if (request <= this.shownRequest) {
          return;
        }
        this.shownRequest = request;
        this.buildList = buildList;
        this.updateList();
      },
      error => {
        console.warn('logbook-card: could not load the history, trying again within a minute', error);
        this.refreshesSinceReload = REFRESHES_PER_RELOAD;
      },
    );
  }

  /** For a new config: forgets what was loaded or is loading for the previous one. */
  protected resetHistory(): void {
    this.shownRequest = this.lastRequest;
    this.buildList = undefined;
    this.lastHistoryChanged = undefined;
    this.updateHistory();
  }

  /** The last state lasts until now, so its duration grows, and it can reach `minimal_duration`, without new data. */
  private updateList(): void {
    if (!this.buildList) {
      return;
    }
    const history = this.buildList();
    if (!this.lastHistoryChanged || toComparable(history) !== toComparable(this.history)) {
      this.history = history;
      this.lastHistoryChanged = new Date();
    }
  }

  private refresh(): void {
    this.refreshesSinceReload++;
    if (this.refreshesSinceReload >= REFRESHES_PER_RELOAD) {
      this.updateHistory();
    } else {
      this.updateList();
    }
  }

  private scheduleReload(): void {
    if (!this.isConnected) {
      return;
    }
    if (this.reloadTimer) {
      this.reloadAgain = this.reloadAgain || Date.now() - this.reloadScheduledAt > BURST;
      return;
    }
    this.reloadScheduledAt = Date.now();
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = undefined;
      this.updateHistory();
      if (this.reloadAgain) {
        this.reloadAgain = false;
        this.scheduleReload();
      }
    }, RELOAD_DELAY);
  }

  // Runs on every state change in the house, so it must stay cheap.
  protected shouldUpdate(changedProps: PropertyValues): boolean {
    if (changedProps.has('hass') && this.hass) {
      const before = changedProps.get('hass') as ExtendedHomeAssistant | undefined;
      if (!before) {
        if (this.lastRequest === 0) {
          this.updateHistory();
        }
      } else if (this.trackedEntities.some(id => hasNewEvent(before.states[id], this.hass.states[id]))) {
        this.scheduleReload();
      }
    }
    return changedProps.has('history');
  }

  renderHistory(items: HistoryOrCustomLogEvent[] | undefined, config: LogbookCardConfigBase): TemplateResult {
    if (!items || items?.length === 0) {
      return html`
        <p>
          ${config.no_event}
        </p>
      `;
    }

    if (config.collapse && items.length > config.collapse) {
      const elemId = `expander${Math.random()
        .toString(10)
        .substring(2)}`;
      return html`
        ${this.renderHistoryItems(items.slice(0, config.collapse), undefined, config)}
        <input type="checkbox" class="expand" id="${elemId}" />
        <label for="${elemId}"><div>&lsaquo;</div></label>
        <div>
          ${this.renderHistoryItems(items.slice(config.collapse), items[config.collapse], config)}
        </div>
      `;
    } else {
      return this.renderHistoryItems(items, undefined, config);
    }
  }

  protected renderHistoryItems(
    items: HistoryOrCustomLogEvent[],
    previousItem: HistoryOrCustomLogEvent | undefined,
    config: LogbookCardConfigBase,
  ): TemplateResult {
    return html`
      ${items?.map((item, index, array) => {
        const isLast = index + 1 === array.length;
        const shouldRenderDaySeparator = this.shouldRenderDaySeparator(items, previousItem, index);
        if (item.type === 'history') {
          return html`
            ${shouldRenderDaySeparator ? this.renderDaySeparator(item, config) : ``}
            ${this.renderHistoryItem(item, isLast, config)}
          `;
        }
        return html`
          ${shouldRenderDaySeparator ? this.renderDaySeparator(item, config) : ``}
          ${this.renderCustomLogEvent(item, isLast, config)}
        `;
      })}
    `;
  }

  protected shouldRenderDaySeparator(
    items: HistoryOrCustomLogEvent[],
    previousItem: HistoryOrCustomLogEvent | undefined,
    index: number,
  ): boolean {
    const item = items[index];
    return (
      (previousItem === undefined && index === 0) ||
      (previousItem !== undefined && index === 0 && !isSameDay(item.start, previousItem.start)) ||
      (index > 0 && !isSameDay(item.start, items[index - 1].start))
    );
  }

  protected renderHistoryItem(item: History, isLast: boolean, config: LogbookCardConfigBase): TemplateResult {
    return html`
      <div class="item history">
        ${this.renderHistoryIcon(item, config)}
        <div class="item-content">
          ${this.mode === 'multiple' && config.show?.entity_name
            ? this.renderEntity(item.stateObj.entity_id, item.entity_name, config)
            : ''}
          ${config?.show?.state
            ? html`
                <span class="state">${item.label}</span>
              `
            : html``}
          ${config?.show?.duration
            ? html`
                <span class="duration">
                  <logbook-duration .hass="${this.hass}" .config="${config}" .duration="${item.duration}">
                  </logbook-duration>
                </span>
              `
            : html``}
          ${this.renderHistoryDate(item, config)}${item.attributes?.map(this.renderAttributes)}
        </div>
      </div>
      ${!isLast ? this.renderSeparator(config) : ``}
    `;
  }

  protected renderCustomLogEvent(
    customLogEvent: CustomLogEvent,
    isLast: boolean,
    config: LogbookCardConfigBase,
  ): TemplateResult {
    return html`
      <div class="item custom-log">
        ${this.renderCustomLogIcon(customLogEvent, config)}
        <div class="item-content">
          ${this.mode === 'multiple' && config.show?.entity_name
            ? this.renderEntity(customLogEvent.entity, customLogEvent.entity_name, config)
            : ''}
          ${customLogEvent.name
            ? html`
                <span class="custom-log__name">${customLogEvent.name}</span>
                <span class="custom-log__separator">-</span>
              `
            : ''}
          <span class="custom-log__message">${customLogEvent.message}</span>
          <div class="date">
            <logbook-date .hass=${this.hass} .date=${customLogEvent.start} .config=${config}></logbook-date>
          </div>
        </div>
      </div>
      ${!isLast ? this.renderSeparator(config) : ``}
    `;
  }

  protected renderCustomLogIcon(customLog: CustomLogEvent, config: LogbookCardConfigBase): TemplateResult | void {
    if (config?.show?.icon) {
      const state = this.hass.states[customLog.entity] as HassEntity;
      return this.renderIcon(state, customLog.icon, customLog.icon_color);
    }
  }

  protected renderHistoryIcon(item: History, config: LogbookCardConfigBase): TemplateResult | void {
    if (config?.show?.icon) {
      return this.renderIcon(item.stateObj, item.icon?.icon, item.icon?.color);
    }
  }

  private renderIcon(state: HassEntity, icon: string | undefined, color: string | undefined): TemplateResult {
    return html`
      <div class="item-icon">
        <state-badge .hass=${this.hass} .stateObj=${state} .overrideIcon=${icon} .color=${color} .stateColor=${true}>
        </state-badge>
      </div>
    `;
  }

  protected renderDaySeparator(item: CustomLogEvent | History, config: LogbookCardConfigBase): TemplateResult {
    if (!config.group_by_day) {
      return html``;
    }
    return html`
      <div class="date-separator">
        ${new Intl.DateTimeFormat(this.hass.locale?.language ?? 'en', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        }).format(item.start)}
      </div>
    `;
  }

  protected renderSeparator(config: LogbookCardConfigBase): TemplateResult | void {
    const style: StyleInfo = {
      border: '0',
      'border-top': `${config?.separator_style?.width}px ${config?.separator_style?.style} ${config?.separator_style?.color}`,
    };
    if (config?.show?.separator) {
      return html`
        <hr class="separator" style=${styleMap(style)} aria-hidden="true" />
      `;
    }
  }

  protected renderEntity(entity: string, name: string, config: LogbookCardConfigBase): TemplateResult {
    // No actions on automations: a toggle would turn the automation off.
    if (entity.startsWith('automation.')) {
      return html`
        <span>${name}</span>
      `;
    }
    return html`
      <span
        class="entity"
        .entity=${entity}
        @action=${this._handleAction}
        .actionHandler=${actionHandler({
          hasHold: hasAction(config.hold_action),
          hasDoubleClick: hasAction(config.double_tap_action),
        })}
        >${name}</span
      >
    `;
  }

  protected renderAttributes(attribute: Attribute): TemplateResult {
    return html`
      <div class="attribute">
        <div class="key">${attribute.name}</div>
        <div class="value">${attribute.value}</div>
      </div>
    `;
  }

  renderHistoryDate(item: History, config: LogbookCardConfigBase): TemplateResult {
    if (config?.show?.start_date && config?.show?.end_date) {
      return html`
        <div class="date">
          <logbook-date .hass=${this.hass} .date=${item.start} .config=${config}></logbook-date> -
          <logbook-date .hass=${this.hass} .date=${item.end} .config=${config}></logbook-date>
        </div>
      `;
    }
    if (config?.show?.end_date) {
      return html`
        <div class="date">
          <logbook-date .hass=${this.hass} .date=${item.end} .config=${config}></logbook-date>
        </div>
      `;
    }
    if (config?.show?.start_date) {
      return html`
        <div class="date">
          <logbook-date .hass=${this.hass} .date=${item.start} .config=${config}></logbook-date>
        </div>
      `;
    }
    return html``;
  }

  static get styles(): CSSResultGroup {
    return css`
      .copy {
        user-select: text;
        background-color: red;
      }
      ha-card {
        overflow: clip;
      }
      .card-content-scroll {
        max-height: 345px;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-gutter: stable;
      }
      .item {
        clear: both;
        padding: 5px 0;
        display: flex;
        line-height: var(--paper-font-body1_-_line-height);
      }
      .item-content {
        flex: 1;
      }
      .item-icon {
        flex: 0 0 4rem;
        color: var(--paper-item-icon-color, #44739e);
        display: flex;
        justify-content: center;
      }
      .entity {
        color: var(--paper-item-icon-color);
        cursor: pointer;
      }
      state-badge {
        line-height: 1.5rem;
      }
      state-badge[icon] {
        height: fit-content;
      }
      .state {
        white-space: pre-wrap;
      }
      .duration {
        font-size: 0.85rem;
        font-style: italic;
        float: right;
      }
      .date,
      .attribute {
        font-size: 0.8rem;
        color: var(--secondary-text-color);
      }
      .attribute {
        display: flex;
        justify-content: space-between;
      }
      .expand {
        display: none;
      }
      .expand + label {
        display: block;
        text-align: right;
        cursor: pointer;
      }
      .expand + label > div {
        display: inline-block;
        transform: rotate(-90deg);
        font-size: 26px;
        height: 29px;
        width: 29px;
        text-align: center;
      }
      .expand + label > div,
      .expand + label + div {
        transition: 0.5s ease-in-out;
      }
      .expand:checked + label > div {
        transform: rotate(-90deg) scaleX(-1);
      }
      .expand + label + div {
        display: none;
        overflow: hidden;
      }
      .expand:checked + label + div {
        display: block;
      }
      .date-separator {
        display: block;
        border-block-end: 1px solid var(--divider-color);
        padding: 0.5rem 1rem;
        font-weight: bold;
        margin-block-end: 1rem;
      }
    `;
  }
}
