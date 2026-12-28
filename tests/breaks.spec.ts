import { test, expect } from '@playwright/test';
import { applyBreak, endpointName, listBreaks, parseBody } from '../skills/would-it-catch/break-fixture';

const cart = { items: [{ price: 5 }, { price: 7 }], total: 12 };

test('lists one break per field', () => {
  const found = listBreaks(cart).map((b) => `${b.kind} ${b.path.join('.')}`);
  expect(found.sort()).toEqual(
    [
      'empty-list items',
      'later-items-wrong items.[].price',
      'missing-field items',
      'missing-field items.[].price',
      'missing-field total',
      'wrong-number items.[].price',
      'wrong-number total',
    ].sort(),
  );
});

test('a one-item list has no later items to break', () => {
  const kinds = listBreaks({ items: [{ price: 5 }] }).map((b) => b.kind);
  expect(kinds).not.toContain('later-items-wrong');
});

test('wrong number changes every item and leaves the original alone', () => {
  const result = applyBreak(cart, { kind: 'wrong-number', path: ['items', '[]', 'price'] });
  expect(result).toEqual({ applied: true, data: { items: [{ price: 6 }, { price: 8 }], total: 12 } });
  expect(cart.items[0]?.price).toBe(5);
});

test('later items wrong keeps the first item correct', () => {
  const result = applyBreak(cart, { kind: 'later-items-wrong', path: ['items', '[]', 'price'] });
  expect(result.data).toEqual({ items: [{ price: 5 }, { price: 8 }], total: 12 });
});

test('later items wrong in nested lists keeps only the very first value', () => {
  const data = [{ steps: ['a', 'b'] }, { steps: ['c'] }];
  const result = applyBreak(data, { kind: 'later-items-wrong', path: ['[]', 'steps', '[]'] });
  expect(result.data).toEqual([{ steps: ['a', 'WRONG'] }, { steps: ['WRONG'] }]);
});

test('wrong text, missing field and empty list', () => {
  const data = [{ name: 'Ribeye' }, { name: 'Brisket' }];
  expect(applyBreak(data, { kind: 'wrong-text', path: ['[]', 'name'] }).data).toEqual([
    { name: 'WRONG' },
    { name: 'WRONG' },
  ]);
  expect(applyBreak(data, { kind: 'missing-field', path: ['[]', 'name'] }).data).toEqual([{}, {}]);
  expect(applyBreak(data, { kind: 'empty-list', path: [] }).data).toEqual([]);
});

test('says so when there was nothing to break', () => {
  expect(applyBreak(cart, { kind: 'wrong-number', path: ['tax'] }).applied).toBe(false);
  expect(applyBreak({ items: [] }, { kind: 'empty-list', path: ['items'] }).applied).toBe(false);
});

test('parses JSON and one-object-per-line JSON, but not plain text', () => {
  expect(parseBody('{"a":1}')).toEqual({ format: 'json', data: { a: 1 } });
  expect(parseBody('{"a":1}\n{"a":2}\n')).toEqual({ format: 'ndjson', data: [{ a: 1 }, { a: 2 }] });
  expect(parseBody('hello')).toBeNull();
  expect(parseBody('')).toBeNull();
});

test('names endpoints without IDs or query strings', () => {
  expect(endpointName('GET', 'http://localhost:3000/api/wines/12?a=1')).toBe('GET /api/wines/:id');
});
