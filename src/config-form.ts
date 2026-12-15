/**
 * Visual editor of both cards, described as a Home Assistant config form (`static getConfigForm()`).
 *
 * Home Assistant renders the schema with its own `ha-form` and merges each change into the current config, so the
 * options that aren't in the form keep their value.
 */
import { DEFAULT_DURATION, DEFAULT_SHOW, DURATION_UNITS } from './const';
import { DEFAULT_HOURS_TO_SHOW } from './date-helpers';
import { localize } from './localize/localize';

/* The parts of Home Assistant's `HaFormSchema` and `LovelaceConfigForm` types used here. */
export interface FormField {
  name: string;
  selector: Record<string, unknown>;
  required?: boolean;
  /** Only shown as the placeholder: Home Assistant doesn't write it to the config. */
  default?: unknown;
  context?: Record<string, string>;
  /** For a name that has another meaning in another section. */
  translation_key?: string;
}

export interface FormSection {
  name: string;
  type: 'expandable' | 'grid';
  icon?: string;
  schema: FormSchema[];
}

export type FormSchema = FormField | FormSection;

export interface LovelaceConfigForm {
  schema: FormSchema[];
  computeLabel: (schema: FormSchema) => string | undefined;
  computeHelper: (schema: FormSchema) => string | undefined;
}

/**
 * Options the cards read that are deliberately left out of the form. A test checks that every option is either in the
 * form or listed here, so add new options to one of the two.
 */
const YAML_ONLY_COMMON = [
  'history', // deprecated, replaced by hours_to_show
  'duration_labels', // deprecated, replaced by duration.labels
  'duration.labels',
  'separator_style',
  'hold_action',
  'double_tap_action',
];

export const YAML_ONLY_OPTIONS = [
  ...YAML_ONLY_COMMON,
  'allow_copy',
  'attributes',
  'custom_log_map',
  'hidden_state',
  'state_map',
];

export const MULTIPLE_YAML_ONLY_OPTIONS = [
  ...YAML_ONLY_COMMON,
  'show_history',
  'entities.attributes',
  'entities.custom_log_map',
  'entities.custom_logs',
  'entities.hidden_state',
  'entities.label',
  'entities.show_history',
  'entities.state_map',
];

/** Translation keys (in the `editor` section, without `_label` / `_helper`) that differ from the field name. */
const TRANSLATION_KEYS: Record<string, string> = {
  state: 'display_state',
  duration: 'display_duration',
  start_date: 'display_start_date',
  end_date: 'display_end_date',
  icon: 'display_icon',
  separator: 'display_separator',
  entity_name: 'display_entity_name',
  custom_logs: 'display_custom_logs',
  largest: 'duration_largest',
  units: 'duration_units',
  delimiter: 'duration_delimiter',
};

const translate = (key: string): string | undefined => {
  const translated = localize(`editor.${key}`);
  return translated === `editor.${key}` ? undefined : translated;
};

// Sections have their own keys: `duration` is both a section and a switch of the `show` section.
const computeLabel = (schema: FormSchema): string | undefined =>
  'schema' in schema
    ? translate(`${schema.name}_option_name`)
    : translate(`${schema.translation_key ?? TRANSLATION_KEYS[schema.name] ?? schema.name}_label`);

const computeHelper = (schema: FormSchema): string | undefined =>
  'schema' in schema
    ? translate(`${schema.name}_option_description`)
    : translate(`${schema.translation_key ?? TRANSLATION_KEYS[schema.name] ?? schema.name}_helper`);

const toggle = (name: string, defaultValue: boolean): FormField => ({
  name,
  selector: { boolean: {} },
  default: defaultValue,
});

const integer = (name: string, min: number, unit?: string, defaultValue?: number): FormField => ({
  name,
  selector: { number: { min, step: 1, mode: 'box', ...(unit && { unit_of_measurement: unit }) } },
  ...(defaultValue !== undefined && { default: defaultValue }),
});

// Two fields side by side. Without a name, the values stay at the level of the parent.
const row = (...schema: FormField[]): FormSection => ({ name: '', type: 'grid', schema });

const contentFields = (): FormSchema[] => [
  { name: 'title', selector: { text: {} } },
  row(integer('hours_to_show', 1, 'h', DEFAULT_HOURS_TO_SHOW), integer('minimal_duration', 1, 's')),
  row(integer('max_items', -1, undefined, -1), integer('collapse', 1)),
  { name: 'date_format', selector: { text: {} } },
  { name: 'no_event', selector: { text: {} }, default: localize('common.default_no_event') },
  toggle('group_by_day', false),
  toggle('desc', true),
  toggle('scroll', true),
];

const showSection = (options: string[]): FormSection => ({
  name: 'show',
  type: 'expandable',
  icon: 'mdi:eye',
  schema: options.map(option => toggle(option, DEFAULT_SHOW[option])),
});

const durationSection = (): FormSection => ({
  name: 'duration',
  type: 'expandable',
  icon: 'mdi:timer-outline',
  schema: [
    integer('largest', 1, undefined, DEFAULT_DURATION.largest as number),
    {
      name: 'units',
      selector: {
        select: {
          multiple: true,
          mode: 'list',
          options: DURATION_UNITS.map(unit => ({ value: unit, label: translate(`unit_${unit}`) })),
        },
      },
    },
    { name: 'delimiter', selector: { text: {} } },
  ],
});

const automationsSection = (): FormSection => {
  const automationList = { entity: { multiple: true, filter: { domain: 'automation' } } };
  return {
    name: 'automations',
    type: 'expandable',
    icon: 'mdi:robot',
    schema: [
      { name: 'area', selector: { area: {} } },
      { name: 'exclude', selector: automationList },
      { name: 'include', selector: automationList },
      { name: 'icon', selector: { icon: {} }, translation_key: 'automations_icon' },
      { name: 'icon_color', selector: { ui_color: { default_color: 'blue' } } },
    ],
  };
};

// Only the actions the card can run: custom-card-helpers knows neither `perform-action` nor `assist`.
const tapAction = (context?: Record<string, string>): FormField => ({
  name: 'tap_action',
  selector: {
    ui_action: { actions: ['more-info', 'toggle', 'navigate', 'url', 'none'], default_action: 'more-info' },
  },
  ...(context && { context }),
});

const SHOW_OPTIONS = ['state', 'duration', 'start_date', 'end_date', 'icon', 'separator'];

export const getLogbookCardForm = (): LovelaceConfigForm => ({
  schema: [
    { name: 'entity', required: true, selector: { entity: {} } },
    ...contentFields(),
    toggle('show_history', true),
    toggle('custom_logs', false),
    showSection(SHOW_OPTIONS),
    durationSection(),
    tapAction({ entity_id: 'entity' }),
  ],
  computeLabel,
  computeHelper,
});

export const getMultipleLogbookCardForm = (): LovelaceConfigForm => ({
  schema: [
    {
      name: 'entities',
      required: true,
      // Not `entity: { multiple: true }`: that selector only handles plain entity ids, while each entry here is an
      // object. This one lists the objects and, when one is edited, keeps the properties that aren't in `fields`.
      selector: {
        object: {
          multiple: true,
          label_field: 'entity',
          fields: {
            entity: {
              label: translate('entity_label'),
              description: translate('entities_entity_helper'),
              required: true,
              selector: { entity: {} },
            },
            // No `default` here: Home Assistant would write it to every entity added in the editor.
            minimal_duration: {
              label: translate('minimal_duration_label'),
              description: translate('entities_minimal_duration_helper'),
              selector: integer('minimal_duration', 0, 's').selector,
            },
            max_items: {
              label: translate('max_items_label'),
              description: translate('entities_max_items_helper'),
              selector: integer('max_items', -1).selector,
            },
          },
        },
      },
    },
    automationsSection(),
    ...contentFields(),
    showSection(['entity_name', ...SHOW_OPTIONS]),
    durationSection(),
    tapAction(),
  ],
  computeLabel,
  computeHelper,
});
