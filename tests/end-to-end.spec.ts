// Runs the real script, the way a person would, and checks its report.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Report } from '../skills/would-it-catch/run.mjs';

function runScript(config: string, args: string[]) {
  const reportFile = join(mkdtempSync(join(tmpdir(), 'would-it-catch-test-')), 'report.json');
  const script = 'skills/would-it-catch/run.mjs';
  const run = spawnSync(process.execPath, [script, ...args, '--jobs', '2', '--report', reportFile, '--', '--config', config], {
    encoding: 'utf8',
  });
  return {
    exitCode: run.status,
    output: run.stdout + run.stderr,
    report: () => JSON.parse(readFileSync(reportFile, 'utf8')) as Report,
  };
}

function namesOf(report: Report, result: string) {
  return report.results.filter((r) => r.result === result).map((r) => `${r.endpoint} ${r.kind} ${r.field}`);
}

const routing = 'tests/routing-suite/playwright.config.ts';

test('breaks reach the page however the test handles the request', () => {
  const run = runScript(routing, ['routing.spec.ts']);
  expect(run.exitCode, run.output).toBe(0);
  const { results } = run.report();

  const caughtBy = Object.fromEntries(
    results.filter((r) => r.kind === 'wrong-text').map((r) => [r.endpoint, r.caughtBy.join()]),
  );
  expect(caughtBy).toEqual({
    'GET /api/real': 'real response',
    'GET /api/body': 'fulfill with body',
    'GET /api/json': 'fulfill with json',
    'GET /api/edited': 'fulfill with an edited real response',
    'GET /api/continue': 'continue',
    'GET /api/fallback': 'fallback',
    'GET /api/context': 'context route',
    'GET /api/second-page': 'second page',
    'GET /api/unroute': 'unroute',
    'GET /api/unchecked': '',
  });
  // The aborted and mocked-error endpoints were never candidates.
  expect(results.map((r) => r.endpoint)).not.toContain('GET /api/error');
  expect(new Set(namesOf(run.report(), 'missed').map((name) => name.split(' ')[1]))).toEqual(
    new Set(['/api/unchecked']),
  );
});

test('--fail-on-missed exits with 1', () => {
  const run = runScript(routing, ['routing.spec.ts', '--endpoint', 'GET /api/unchecked', '--fail-on-missed']);
  expect(run.exitCode, run.output).toBe(1);
});

test('a break that never reaches a page is not counted as caught', () => {
  const run = runScript(routing, ['vanishing.spec.ts']);
  expect(run.exitCode, run.output).toBe(0);
  expect(run.report().summary).toMatchObject({ caught: 0, missed: 0, notApplied: 3 });
});

test('stops when the tests already fail', () => {
  const run = runScript(routing, ['failing.spec.ts']);
  expect(run.exitCode).toBe(2);
  expect(run.output).toContain('fails before anything is broken');
  expect(run.output).toContain('Expected: ');
});

test('stops when Playwright cannot start', () => {
  const run = runScript('does-not-exist.config.ts', []);
  expect(run.exitCode).toBe(2);
  expect(run.output).toContain('does-not-exist');
});

const demo = 'demo/playwright.config.ts';

test('demo: finds exactly what the weak tests let through', () => {
  const run = runScript(demo, ['weak.spec.ts']);
  expect(run.exitCode, run.output).toBe(0);
  expect(namesOf(run.report(), 'missed').sort()).toEqual([
    'GET /api/cart later-items-wrong items[].lbs',
    'GET /api/cart later-items-wrong items[].name',
    'GET /api/cart later-items-wrong items[].price',
    'GET /api/cart missing-field items[].lbs',
    'GET /api/cart missing-field items[].price',
    'GET /api/cart missing-field total',
    'GET /api/cart wrong-number items[].lbs',
    'GET /api/cart wrong-number items[].price',
    'GET /api/cart wrong-number total',
    'GET /api/cuts later-items-wrong [].name',
    'GET /api/cuts later-items-wrong [].pricePerLb',
    'GET /api/cuts missing-field [].name',
    'GET /api/cuts missing-field [].pricePerLb',
    'GET /api/cuts wrong-number [].pricePerLb',
    'GET /api/cuts wrong-text [].name',
  ]);
  expect(run.report().summary.notApplied).toBe(0);
});

test('demo: the strong tests miss nothing', () => {
  const run = runScript(demo, ['strong.spec.ts', '--fail-on-missed']);
  expect(run.exitCode, run.output).toBe(0);
  expect(run.report().summary).toMatchObject({ missed: 0, notApplied: 0 });
});

test('demo: the tests pass normally, with the fixture inactive', () => {
  // Its own output folder, because Playwright empties that folder first.
  const args = ['playwright', 'test', '--config', demo, '--reporter=line', '--output', test.info().outputPath('demo')];
  const run = spawnSync('npx', args, { encoding: 'utf8' });
  expect(run.status, run.stdout).toBe(0);
  expect(run.stdout).toContain('8 passed');
});
