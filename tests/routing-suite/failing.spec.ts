import { test, expect } from '../../skills/would-it-catch/break-fixture';

test('fails before anything is broken', async ({ page }) => {
  await page.goto('/');
  expect(1).toBe(2);
});
