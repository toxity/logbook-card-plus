import { expect, test } from 'vitest';
import '../src/multiple-logbook-card';

/* eslint-disable @typescript-eslint/no-explicit-any */
const header = async (config: Record<string, unknown>): Promise<HTMLElement | null> => {
  const card = document.createElement('multiple-logbook-card') as any;
  card.hass = { language: 'en', states: { 'light.a': { attributes: {} } }, callApi: () => Promise.resolve([]) };
  card.setConfig({ entities: [{ entity: 'light.a' }], ...config });
  document.body.appendChild(card);
  await new Promise(resolve => setTimeout(resolve, 10));
  await card.updateComplete;
  expect(card.shadowRoot.querySelector('.card-content')).not.toBeNull();
  card.remove();
  return card.shadowRoot.querySelector('.card-header');
};

test('shows the title', async () => {
  expect((await header({ title: 'Log' }))?.textContent?.trim()).toBe('Log');
});

test('leaves out the header, and its space, without a title', async () => {
  expect(await header({})).toBeNull();
});
