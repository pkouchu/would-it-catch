// The same four tests, checking what the customer actually reads.
import { test, expect } from '../../skills/would-it-catch/break-fixture';

test('shows the cuts', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('list', { name: "Today's cuts" }).getByRole('listitem')).toHaveText([
    'Ribeye $24.50/lb',
    'Short Ribs $11.25/lb',
    'Brisket $9.00/lb',
  ]);
});

test('shows the order', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Your order' }).getByRole('listitem')).toHaveText([
    '2 lb Ribeye $49.00',
    '5 lb Brisket $45.00',
  ]);
  await expect(page.getByTestId('total')).toHaveText('Total: $94.00');
});

test('shows a one-item order', async ({ page }) => {
  await page.route('**/api/cart', (route) =>
    route.fulfill({ json: { items: [{ name: 'Oxtail', lbs: 3, price: 27 }], total: 27 } }),
  );
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Your order' }).getByRole('listitem')).toHaveText(['3 lb Oxtail $27.00']);
  await expect(page.getByTestId('total')).toHaveText('Total: $27.00');
});

test('shows an error when the order cannot load', async ({ page }) => {
  await page.route('**/api/cart', (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Please try again.');
});
