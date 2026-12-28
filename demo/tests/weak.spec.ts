// These tests pass, and look reasonable in a code review.
// Run would-it-catch on them to see what they let through.
import { test, expect } from '../../skills/would-it-catch/break-fixture';

test('shows the cuts', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('list', { name: "Today's cuts" }).getByRole('listitem')).toHaveCount(3);
});

test('shows the order', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Your order' }).getByRole('listitem').first()).toContainText('Ribeye');
  await expect(page.getByTestId('total')).toBeVisible();
});

test('shows a one-item order', async ({ page }) => {
  await page.route('**/api/cart', (route) =>
    route.fulfill({ json: { items: [{ name: 'Oxtail', lbs: 3, price: 27 }], total: 27 } }),
  );
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Your order' }).getByRole('listitem')).toHaveCount(1);
});

test('shows an error when the order cannot load', async ({ page }) => {
  await page.route('**/api/cart', (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
});
