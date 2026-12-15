import { readFileSync } from 'fs';
import { resolve } from 'path';
import * as ts from 'typescript';
import { beforeEach, describe, expect, test } from 'vitest';
import '../src/logbook-card';
import '../src/multiple-logbook-card';
import { FormField, FormSchema, MULTIPLE_YAML_ONLY_OPTIONS, YAML_ONLY_OPTIONS } from '../src/config-form';
import { toDurationConfig } from '../src/config-helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Config = Record<string, any>;

// As Home Assistant gets them: from the custom element registry.
const singleCard = customElements.get('logbook-card') as any;
const multipleCard = customElements.get('multiple-logbook-card') as any;

const cards = [
  { name: 'logbook-card', card: singleCard, yamlOnly: YAML_ONLY_OPTIONS },
  { name: 'multiple-logbook-card', card: multipleCard, yamlOnly: MULTIPLE_YAML_ONLY_OPTIONS },
];

interface Leaf {
  path: string[];
  field: FormField;
}

const isGroup = (schema: FormSchema): boolean => 'schema' in schema;

/** Every input of the form, with the path of its value in the config. */
const leaves = (schema: FormSchema[], path: string[] = []): Leaf[] =>
  schema.flatMap(item =>
    'schema' in item
      ? leaves(item.schema, item.name ? [...path, item.name] : path)
      : [{ path: [...path, item.name], field: item }],
  );

const allNodes = (schema: FormSchema[]): FormSchema[] =>
  schema.flatMap(item => ('schema' in item ? [item, ...allNodes(item.schema)] : [item]));

/** Options the form covers, as `option`, `section.option` or `list.option`. */
const formOptions = (schema: FormSchema[]): string[] =>
  leaves(schema).flatMap(({ path, field }) => {
    const fields = (field.selector.object as any)?.fields;
    const name = path.join('.');
    return fields ? Object.keys(fields).map(key => `${name}.${key}`) : [name];
  });

/**
 * What Home Assistant does with an edit: each nested `ha-form` spreads its data and sets the changed key
 * (`ha-form.ts`), then `hui-element-editor.ts` drops the top-level keys that are `undefined`.
 */
const editInForm = (config: Config, path: string[], value: unknown): Config => {
  const merge = (data: Config | undefined, [key, ...rest]: string[]): Config => ({
    ...data,
    [key]: rest.length ? merge(data?.[key], rest) : value,
  });
  const edited = merge(config, path);
  Object.keys(edited).forEach(key => edited[key] === undefined && delete edited[key]);
  return edited;
};

/**
 * Editing one item of an `object` selector: `ha-selector-object.ts` runs a form on the item and replaces it. A cleared
 * field stays in the item as `undefined` (until it is saved as JSON), and the card gets it like that for the preview.
 */
const editListItem = (config: Config, list: string, index: number, key: string, value: unknown): Config => {
  const items = config[list].concat();
  items[index] = { ...items[index], [key]: value };
  return editInForm(config, [list], items);
};

const clone = (config: Config): Config => JSON.parse(JSON.stringify(config));
const get = (config: Config, path: string[]): unknown => path.reduce((data: any, key) => data?.[key], config);
const without = (config: Config, path: string[]): Config => {
  const copy = clone(config);
  const parent = get(copy, path.slice(0, -1)) as Config;
  delete parent[path[path.length - 1]];
  return copy;
};

const setConfig = (card: any, config: Config): any => {
  const element = new card();
  element.setConfig(config);
  return element;
};

const perEntityOptions = {
  attributes: [{ value: 'brightness', label: 'Brightness' }],
  state_map: [{ value: 'on', label: 'On', icon: 'mdi:lamp', icon_color: 'red' }],
  hidden_state: ['unavailable', { state: 'off', attribute: { name: 'a', value: 'b' } }],
  custom_log_map: [{ name: 'x*', hidden: true }],
  custom_logs: true,
  show_history: true,
};

const commonConfig = {
  title: 'Title',
  history: 3,
  hours_to_show: 24,
  minimal_duration: 60,
  max_items: 20,
  collapse: 3,
  date_format: 'HH:mm',
  no_event: 'Nothing',
  group_by_day: true,
  desc: false,
  scroll: false,
  show: { state: true, end_date: false },
  duration: { largest: 2, units: ['h', 'm'], delimiter: ' ', labels: { hour: 'h', minute: 'min' } },
  duration_labels: { hour: '${value}h' },
  separator_style: { width: 2, style: 'dashed', color: 'red' },
  tap_action: { action: 'none' },
  hold_action: { action: 'more-info' },
  double_tap_action: { action: 'toggle' },
  // Owned by Home Assistant or other cards.
  grid_options: { columns: 'full' },
  visibility: [{ condition: 'user', users: ['1'] }],
  card_mod: { style: 'ha-card { color: red; }' },
};

const fullConfigs: Record<string, Config> = {
  'logbook-card': {
    type: 'custom:logbook-card',
    entity: 'light.kitchen',
    ...commonConfig,
    ...perEntityOptions,
    allow_copy: true,
  },
  'multiple-logbook-card': {
    type: 'custom:multiple-logbook-card',
    entities: [
      { entity: 'light.kitchen', label: 'Kitchen', minimal_duration: 10, max_items: 5, ...perEntityOptions },
      { entity: 'light.bedroom' },
    ],
    automations: {
      area: 'garage',
      include: ['automation.a'],
      exclude: ['automation.b'],
      icon: 'mdi:robot',
      icon_color: 'blue',
    },
    ...commonConfig,
    show_history: true,
  },
};

/** A value different from the one in `fullConfigs`, as the field's selector would send it. */
const newValue = (field: FormField, current: unknown): unknown => {
  const [type] = Object.keys(field.selector);
  switch (type) {
    case 'boolean':
      return !current;
    case 'number':
      return 4;
    case 'text':
      return 'new text';
    case 'entity':
      return (field.selector.entity as any).multiple ? ['automation.new'] : 'light.new';
    case 'area':
      return 'kitchen';
    case 'icon':
      return 'mdi:new';
    case 'ui_color':
      return 'red';
    case 'select':
      return ['m', 'd'];
    case 'ui_action':
      return { action: 'navigate', navigation_path: '/home' };
    case 'object':
      return [{ entity: 'light.new' }];
    default:
      throw new Error(`No sample value for the ${type} selector`);
  }
};

beforeEach(() => {
  localStorage.setItem('selectedLanguage', 'en');
});

describe.each(cards)('$name config form', ({ name, card, yamlOnly }) => {
  const { schema, computeLabel, computeHelper } = card.getConfigForm();

  test('replaces getConfigElement, which Home Assistant would use first', () => {
    expect(card.getConfigElement).toBeUndefined();
  });

  test('every item is a selector or a named section', () => {
    for (const item of allNodes(schema)) {
      if (isGroup(item)) {
        expect(['grid', 'expandable']).toContain((item as any).type);
        // Only an unnamed grid keeps its values at the parent's level.
        expect(item.name === '').toBe((item as any).type === 'grid');
      } else {
        expect(item.name).not.toBe('');
        expect(Object.keys((item as FormField).selector)).toHaveLength(1);
      }
    }
  });

  test('no option appears twice', () => {
    const options = formOptions(schema);
    expect(new Set(options).size).toBe(options.length);
  });

  test('every field and section has a label', () => {
    for (const item of allNodes(schema).filter(node => node.name !== '')) {
      const label = computeLabel(item);
      expect(label, `label of ${item.name}`).toBeTruthy();
      expect(label).not.toContain('editor.');
    }
  });

  test('every option of a select and field of a list has a label', () => {
    for (const { field } of leaves(schema)) {
      for (const option of (field.selector.select as any)?.options ?? []) {
        expect(option.label, `label of ${field.name}.${option.value}`).toBeTruthy();
      }
      for (const [key, value] of Object.entries<any>((field.selector.object as any)?.fields ?? {})) {
        expect(value.label, `label of ${field.name}.${key}`).toBeTruthy();
      }
    }
  });

  test('helpers are a text or undefined, never a missing key', () => {
    const helpers = allNodes(schema).map(item => computeHelper(item));
    expect(helpers.filter(helper => helper?.includes('editor.'))).toEqual([]);
    expect(helpers.filter(Boolean).length).toBeGreaterThan(5);
  });

  test('labels exist in every language, with English as the fallback', () => {
    localStorage.setItem('selectedLanguage', 'fr');
    const form = card.getConfigForm();
    expect(form.computeLabel({ name: 'title', selector: {} })).toBe('Titre');
    for (const item of allNodes(form.schema).filter(node => node.name !== '')) {
      expect(form.computeLabel(item)).toBeTruthy();
    }
  });

  test('defaults shown in the form are those of the card', () => {
    const required = name === 'logbook-card' ? { entity: 'a.b' } : { entities: [{ entity: 'a.b' }] };
    const effective = setConfig(card, required).config;
    for (const { path, field } of leaves(schema)) {
      const isKnownToSetConfig = get(effective, path) !== undefined;
      if (field.default !== undefined && isKnownToSetConfig) {
        expect(get(effective, path), path.join('.')).toEqual(field.default);
      }
    }
  });

  describe('editing a field of a full config', () => {
    const config = fullConfigs[name];

    test('the full config is valid and uses every YAML-only option', () => {
      expect(() => setConfig(card, config)).not.toThrow();
      for (const option of yamlOnly) {
        const [first, ...rest] = option.split('.');
        const parent = first === 'entities' ? config.entities[0] : config;
        expect(get(parent, first === 'entities' ? rest : [first, ...rest]), option).toBeDefined();
      }
    });

    test.each(leaves(schema).map(leaf => [leaf.path.join('.'), leaf] as [string, Leaf]))(
      '%s changes only that option',
      (_, { path, field }) => {
        const before = clone(config);
        const value = newValue(field, get(config, path));
        const edited = editInForm(config, path, value);

        expect(get(edited, path)).toEqual(value);
        expect(without(edited, path)).toEqual(without(config, path));
        expect(config).toEqual(before);
        expect(() => setConfig(card, edited)).not.toThrow();
      },
    );

    test.each(
      leaves(schema)
        .filter(({ field }) => !field.required)
        .map(leaf => [leaf.path.join('.'), leaf] as [string, Leaf]),
    )('%s can be cleared', (_, { path }) => {
      const edited = editInForm(config, path, undefined);
      expect(() => setConfig(card, edited)).not.toThrow();
      // Saving sends JSON, which drops nested undefined values.
      expect(clone(edited)).toEqual(without(config, path));
    });
  });
});

test('editing a section the config does not have yet creates it with only that option', () => {
  const config = { type: 'custom:logbook-card', entity: 'light.a' };
  const edited = editInForm(config, ['show', 'icon'], false);
  expect(edited).toEqual({ ...config, show: { icon: false } });
  expect(setConfig(singleCard, edited).config.show).toMatchObject({ icon: false, state: true, separator: false });
});

test('the automations section has its own icon label', () => {
  const { schema, computeLabel } = multipleCard.getConfigForm();
  const label = (path: string): string =>
    computeLabel(leaves(schema).find(leaf => leaf.path.join('.') === path)!.field);
  expect(label('automations.icon')).toBe('Icon');
  expect(label('show.icon')).toBe('Display icon');
});

describe('multiple-logbook-card entities list', () => {
  const config = fullConfigs['multiple-logbook-card'];
  const { schema } = multipleCard.getConfigForm();
  const selector = leaves(schema).find(({ field }) => field.name === 'entities')!.field.selector.object as any;

  test('uses a list of objects, showing the entity', () => {
    expect(selector.multiple).toBe(true);
    expect(selector.label_field).toBe('entity');
    expect(Object.keys(selector.fields)).toEqual(['entity', 'minimal_duration', 'max_items']);
  });

  test('every field has a helper', () => {
    for (const [key, field] of Object.entries<any>(selector.fields)) {
      expect(field.description, key).toBeTruthy();
    }
  });

  test('the limits are optional numbers that allow every value with a meaning', () => {
    expect(selector.fields.minimal_duration.selector.number).toMatchObject({ min: 0, step: 1 });
    expect(selector.fields.max_items.selector.number).toMatchObject({ min: -1, step: 1 });
    for (const key of ['minimal_duration', 'max_items']) {
      expect(selector.fields[key].required).toBeFalsy();
      // `ha-selector-object.ts` writes defaults to the added entities, where they would replace the card's options.
      expect(selector.fields[key]).not.toHaveProperty('default');
    }
  });

  test.each([
    ['minimal_duration', 0],
    ['minimal_duration', 30],
    ['max_items', 3],
    ['max_items', -1],
  ])('setting %s to %i changes only that option of that entity', (key, value) => {
    for (const index of [0, 1]) {
      const edited = editListItem(config, 'entities', index, key, value);
      const expected = clone(config);
      expected.entities[index][key] = value;
      expect(edited).toEqual(expected);
      expect(setConfig(multipleCard, edited).config.entities[index][key]).toBe(value);
    }
  });

  test.each(['minimal_duration', 'max_items'])('%s of an entity can be cleared', key => {
    const edited = editListItem(config, 'entities', 0, key, undefined);
    expect(setConfig(multipleCard, edited).config.entities[0][key]).toBeUndefined();
    expect(clone(edited)).toEqual(without(config, ['entities', '0', key]));
  });

  test('moving an entity keeps its options', () => {
    const edited = editInForm(config, ['entities'], [...config.entities].reverse());
    expect(setConfig(multipleCard, edited).config.entities[1]).toMatchObject({ minimal_duration: 10, max_items: 5 });
  });

  test('changing the entity keeps its other options and the other entities', () => {
    const edited = editListItem(config, 'entities', 0, 'entity', 'light.new');
    expect(edited).toEqual({
      ...config,
      entities: [{ ...config.entities[0], entity: 'light.new' }, config.entities[1]],
    });
    expect(() => setConfig(multipleCard, edited)).not.toThrow();
  });

  test('an added entity is valid', () => {
    const edited = editInForm(config, ['entities'], [...config.entities, { entity: 'light.new' }]);
    expect(setConfig(multipleCard, edited).config.entities[2].entity).toBe('light.new');
    expect(edited.entities.slice(0, 2)).toEqual(config.entities);
  });
});

/* Read from the sources, so an option added to the cards fails here until it is in the form or listed as YAML-only. */
describe('every option is in the form or YAML-only', () => {
  const source = (file: string): string => readFileSync(resolve(__dirname, '../src', file), 'utf8');
  const types = ts.createSourceFile('types.ts', source('types.ts'), ts.ScriptTarget.ES2017);

  const members = (interfaceName: string): string[] => {
    const declaration = types.statements.find(
      (node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === interfaceName,
    );
    if (!declaration) {
      throw new Error(`No interface ${interfaceName} in types.ts`);
    }
    return declaration.members.map(member => (member.name as ts.Identifier).text);
  };

  // `config.xyz` in the code too: the config type accepts any key, so an option can be read without being declared.
  const readIn = (...files: string[]): string[] => {
    const keys = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node)) {
        const target = node.expression;
        const targetName = ts.isIdentifier(target)
          ? target.text
          : ts.isPropertyAccessExpression(target)
          ? target.name.text
          : undefined;
        if (targetName === 'config') {
          keys.add(node.name.text);
        }
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        /\bconfig$/.test(node.initializer.getText())
      ) {
        node.name.elements.forEach(element => keys.add((element.propertyName ?? element.name).getText()));
      }
      ts.forEachChild(node, visit);
    };
    files.forEach(file => visit(ts.createSourceFile(file, source(file), ts.ScriptTarget.ES2017, true)));
    return [...keys];
  };

  const sharedFiles = ['logbook-base-card.ts', 'config-validator.ts', 'logbook-date.ts', 'logbook-duration.ts'];
  const sections = { show: 'ShowConfiguration', duration: 'DurationConfig', automations: 'AutomationsConfig' };
  const derived = ['hidden_state_regexp']; // computed by setConfig, not an option

  const expandSections = (keys: string[]): string[] =>
    keys.flatMap(key => (key in sections ? members(sections[key]).map(member => `${key}.${member}`) : [key]));

  const unique = (keys: string[]): string[] => [...new Set(keys)].sort();

  test('logbook-card', () => {
    const notUsed = ['label', 'show.entity_name']; // in the shared types, but only for the multiple card
    const options = expandSections([
      ...members('LogbookCardConfigBase'),
      ...members('EntityCardConfig'),
      ...readIn('logbook-card.ts', ...sharedFiles),
    ]).filter(option => ![...derived, ...notUsed].includes(option));
    const covered = [...formOptions(singleCard.getConfigForm().schema), ...YAML_ONLY_OPTIONS];

    expect(unique(covered)).toEqual(unique(options));
    expect(new Set(covered).size).toBe(covered.length);
  });

  test('multiple-logbook-card', () => {
    const notUsed = ['allow_copy']; // in the shared types, but only for the single card
    const options = expandSections([
      ...members('LogbookCardConfigBase'),
      ...members('MultipleLogbookCardConfig'),
      ...readIn('multiple-logbook-card.ts', ...sharedFiles),
    ])
      .filter(option => ![...derived, ...notUsed].includes(option))
      .flatMap(option =>
        option === 'entities' ? members('EntityCardConfig').map(member => `entities.${member}`) : [option],
      );
    const covered = [...formOptions(multipleCard.getConfigForm().schema), ...MULTIPLE_YAML_ONLY_OPTIONS];

    expect(unique(covered)).toEqual(unique(options));
    expect(new Set(covered).size).toBe(covered.length);
  });
});

describe('stub config', () => {
  const used = ['light.used'];

  test.each(cards)('$name is valid with the entities of the card picker', ({ card }) => {
    expect(() => setConfig(card, card.getStubConfig({}, ['light.a', 'light.b', 'light.c'], used))).not.toThrow();
  });

  test.each(cards)('$name falls back to entities already in use', ({ card }) => {
    const stub = card.getStubConfig({}, [], used);
    expect(JSON.stringify(stub)).toContain('light.used');
    expect(() => setConfig(card, stub)).not.toThrow();
  });

  test('has the shape each card reads', () => {
    expect(singleCard.getStubConfig({}, ['light.a', 'light.b'], used)).toEqual({ entity: 'light.a' });
    expect(multipleCard.getStubConfig({}, ['light.a', 'light.b', 'light.c'], used)).toEqual({
      entities: [{ entity: 'light.a' }, { entity: 'light.b' }],
    });
  });
});

describe('toDurationConfig', () => {
  test('uses the defaults for options that are missing or cleared', () => {
    const defaults = toDurationConfig(undefined);
    expect(defaults).toMatchObject({ largest: 1, units: ['w', 'd', 'h', 'm', 's'] });
    expect(toDurationConfig({ largest: undefined, units: [], delimiter: undefined })).toEqual(defaults);
  });

  test('sorts units from largest to smallest without changing the config', () => {
    const duration = { largest: 'full' as const, units: ['m', 'd', 'h'] as any[] };
    expect(toDurationConfig(duration)).toMatchObject({ largest: 'full', units: ['d', 'h', 'm'] });
    expect(duration.units).toEqual(['m', 'd', 'h']);
  });
});
