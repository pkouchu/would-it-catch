import { test, expect } from '@playwright/test';
import { formatPath, loadIgnore, parseArgs, planBreaks, scoreBreak } from '../skills/would-it-catch/run.mjs';

const total = { kind: 'wrong-number', path: ['total'] };

test('caught: a test failed after the break reached it', () => {
  expect(scoreBreak({ failedIds: ['a'], appliedIds: ['a', 'b'] })).toBe('caught');
});

test('missed: the break reached a test and nothing failed', () => {
  expect(scoreBreak({ failedIds: [], appliedIds: ['a'] })).toBe('missed');
});

test('a failure in a test the break never reached does not count', () => {
  expect(scoreBreak({ failedIds: ['b'], appliedIds: ['a'] })).toBe('missed');
  expect(scoreBreak({ failedIds: ['b'], appliedIds: [] })).toBe('not-applied');
});

test('plans each break once and remembers which tests used it', () => {
  const records = [
    { testId: 'a', endpoint: 'GET /cart', breaks: [total] },
    { testId: 'b', endpoint: 'GET /cart', breaks: [total] },
    { testId: 'b', endpoint: 'GET /cuts', breaks: [total] },
  ];
  expect(planBreaks(records, { ignore: [] }).planned).toEqual([
    { endpoint: 'GET /cart', ...total, testIds: ['a', 'b'] },
    { endpoint: 'GET /cuts', ...total, testIds: ['b'] },
  ]);
  expect(planBreaks(records, { endpoint: 'GET /cuts', ignore: [] }).planned).toHaveLength(1);
});

test('ignored fields are left out of the plan but still counted', () => {
  const records = [{ testId: 'a', endpoint: 'GET /cart', breaks: [total] }];
  const ignore = [{ endpoint: 'GET /cart', path: 'total', reason: 'never shown' }];
  const plan = planBreaks(records, { ignore });
  expect(plan.planned).toEqual([]);
  expect(plan.ignored).toEqual([{ endpoint: 'GET /cart', ...total, reason: 'never shown' }]);
});

test('every ignore entry needs a reason', () => {
  expect(() => loadIgnore('{"ignore":[{"endpoint":"GET /cart","path":"total"}]}')).toThrow(/reason/);
});

test('shows paths the way people write them', () => {
  expect(formatPath(['items', '[]', 'price'])).toBe('items[].price');
  expect(formatPath(['[]', 'name'])).toBe('[].name');
  expect(formatPath([])).toBe('whole response');
});

test('separates its own options from Playwright options', () => {
  expect(parseArgs(['tests/e2e', '--endpoint', 'GET /cart', '--fail-on-missed', '--', '--project', 'chromium'])).toEqual({
    files: ['tests/e2e'],
    endpoint: 'GET /cart',
    failOnMissed: true,
    report: 'would-it-catch-report.json',
    jobs: 1,
    playwrightArgs: ['--project', 'chromium'],
  });
  expect(() => parseArgs(['--nope'])).toThrow(/--nope/);
  expect(() => parseArgs(['--jobs', 'lots'])).toThrow(/--jobs/);
});
