// One test per way of handling a request. Each uses its own endpoint, so the
// report shows whether the break got through that kind of handling.
import type { Page } from '@playwright/test';
import { test, expect } from '../../skills/would-it-catch/break-fixture';

const mocked = '{"value":"mocked"}';

async function load(page: Page, name: string) {
  if (page.url() === 'about:blank') await page.goto('/');
  return page.evaluate(async (path) => {
    const response = await fetch(path);
    return { status: response.status, value: (await response.json()).value };
  }, `/api/${name}`);
}

test('real response', async ({ page }) => {
  expect((await load(page, 'real')).value).toBe('real');
});

test('fulfill with body', async ({ page }) => {
  await page.route('**/api/body', (route) => route.fulfill({ body: mocked }));
  expect((await load(page, 'body')).value).toBe('mocked');
});

test('fulfill with json', async ({ page }) => {
  await page.route('**/api/json', (route) => route.fulfill({ json: { value: 'mocked' } }));
  expect((await load(page, 'json')).value).toBe('mocked');
});

test('fulfill with an edited real response', async ({ page }) => {
  await page.route('**/api/edited', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { value: `${(await response.json()).value} edited` } });
  });
  expect((await load(page, 'edited')).value).toBe('real edited');
});

test('continue', async ({ page }) => {
  await page.route('**/api/continue', (route) => route.continue());
  expect((await load(page, 'continue')).value).toBe('real');
});

test('fallback', async ({ page }) => {
  await page.route('**/api/fallback', (route) => route.fallback());
  expect((await load(page, 'fallback')).value).toBe('real');
});

test('context route', async ({ context, page }) => {
  await context.route('**/api/context', (route) => route.fulfill({ body: mocked }));
  expect((await load(page, 'context')).value).toBe('mocked');
});

test('second page', async ({ context }) => {
  const second = await context.newPage();
  await second.route('**/api/second-page', (route) => route.fulfill({ body: mocked }));
  await second.goto('/');
  expect((await load(second, 'second-page')).value).toBe('mocked');
});

test('unroute', async ({ page }) => {
  const handler = (route: import('@playwright/test').Route) => route.fulfill({ body: mocked });
  await page.route('**/api/unroute', handler);
  await page.unroute('**/api/unroute', handler);
  expect((await load(page, 'unroute')).value).toBe('real');
});

test('abort', async ({ page }) => {
  await page.route('**/api/abort', (route) => route.abort());
  await page.goto('/');
  await expect(load(page, 'abort')).rejects.toThrow();
});

test('mocked error', async ({ page }) => {
  await page.route('**/api/error', (route) => route.fulfill({ status: 500, body: mocked }));
  expect((await load(page, 'error')).status).toBe(500);
});

test('checks nothing', async ({ page }) => {
  await load(page, 'unchecked');
});
