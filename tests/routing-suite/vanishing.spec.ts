import { test } from '../../skills/would-it-catch/break-fixture';

// Calls the API while recording, but not when a break is active. Then it fails,
// which must not be mistaken for catching the break.
test('stops calling the API', async ({ page }) => {
  await page.goto('/');
  const recording = process.env['WOULD_IT_CATCH']?.includes('"record"');
  if (!recording) throw new Error('unrelated failure');
  await page.evaluate(() => fetch('/api/vanishing').then((response) => response.text()));
});
