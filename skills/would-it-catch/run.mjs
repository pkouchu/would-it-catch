#!/usr/bin/env node
/**
 * would-it-catch: the runner.
 *
 *   node run.mjs [test files] [--endpoint "GET /api/cart"] [--fail-on-missed]
 *                [--report file.json] [--jobs 4] [-- any Playwright options]
 *
 * 1. Runs the tests twice, unbroken, recording the API responses they use.
 * 2. Reruns them once per break.
 * 3. Reports which breaks no test noticed.
 *
 * --jobs runs several breaks at once. Start your app first if you use it, and set
 * reuseExistingServer, or each run will try to start its own copy.
 *
 * Exit codes: 0 finished, 1 breaks were missed (with --fail-on-missed),
 * 2 the run could not be completed.
 *
 * @typedef {{ kind: string, path: string[] }} FieldBreak
 * @typedef {{ testId: string, endpoint: string, breaks: FieldBreak[] }} ResponseRecord
 * @typedef {{ endpoint: string, path: string, reason: string }} IgnoreEntry
 * @typedef {FieldBreak & { endpoint: string, testIds: string[] }} PlannedBreak
 * @typedef {'caught' | 'missed' | 'not-applied'} Result
 * @typedef {{ endpoint: string, kind: string, field: string, result: Result, caughtBy: string[] }} ReportRow
 * @typedef {{ endpoint: string, kind: string, field: string, reason: string }} IgnoredRow
 * @typedef {{
 *   summary: { caught: number, missed: number, notApplied: number, ignored: number },
 *   results: ReportRow[],
 *   ignored: IgnoredRow[],
 * }} Report
 * @typedef {{ id: string, title: string, location: string, failed: boolean, error: string }} TestResult
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const IGNORE_FILE = 'would-it-catch.config.json';

// --- Deciding (no side effects, unit tested) --------------------------------

/** @param {string[]} argv */
export function parseArgs(argv) {
  const split = argv.indexOf('--');
  const own = split === -1 ? argv : argv.slice(0, split);
  const args = {
    /** @type {string[]} */ files: [],
    /** @type {string | undefined} */ endpoint: undefined,
    failOnMissed: false,
    report: 'would-it-catch-report.json',
    jobs: 1,
    playwrightArgs: split === -1 ? [] : argv.slice(split + 1),
  };
  for (let i = 0; i < own.length; i++) {
    const arg = own[i] ?? '';
    if (arg === '--fail-on-missed') args.failOnMissed = true;
    else if (['--endpoint', '--report', '--jobs'].includes(arg)) {
      const value = own[++i];
      if (!value) throw new Error(`${arg} needs a value.`);
      if (arg === '--endpoint') args.endpoint = value;
      else if (arg === '--report') args.report = value;
      else args.jobs = Number(value);
      if (!Number.isInteger(args.jobs) || args.jobs < 1) throw new Error('--jobs needs a whole number, 1 or more.');
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option ${arg}. Put Playwright options after "--".`);
    } else args.files.push(arg);
  }
  return args;
}

/** ['items', '[]', 'price'] becomes 'items[].price'. @param {string[]} path */
export function formatPath(path) {
  if (path.length === 0) return 'whole response';
  return path.reduce((text, step) => (step === '[]' ? `${text}[]` : text ? `${text}.${step}` : step), '');
}

/** @param {string} json @returns {IgnoreEntry[]} */
export function loadIgnore(json) {
  const entries = JSON.parse(json).ignore ?? [];
  for (const entry of entries) {
    for (const key of ['endpoint', 'path', 'reason']) {
      if (!entry[key]) throw new Error(`${IGNORE_FILE}: entry needs a ${key}: ${JSON.stringify(entry)}`);
    }
  }
  return entries;
}

/**
 * Merges what the tests recorded into one list of breaks to try.
 * @param {ResponseRecord[]} records
 * @param {{ endpoint?: string | undefined, ignore: IgnoreEntry[] }} options
 */
export function planBreaks(records, { endpoint, ignore }) {
  /** @type {Map<string, PlannedBreak>} */
  const all = new Map();
  for (const record of records) {
    if (endpoint && record.endpoint !== endpoint) continue;
    for (const { kind, path } of record.breaks) {
      const key = JSON.stringify([record.endpoint, kind, path]);
      const entry = all.get(key) ?? { endpoint: record.endpoint, kind, path, testIds: [] };
      if (!entry.testIds.includes(record.testId)) entry.testIds.push(record.testId);
      all.set(key, entry);
    }
  }

  const planned = [];
  const ignored = [];
  for (const { testIds, ...item } of all.values()) {
    const rule = ignore.find((r) => r.endpoint === item.endpoint && r.path === formatPath(item.path));
    if (rule) ignored.push({ ...item, reason: rule.reason });
    else planned.push({ ...item, testIds });
  }
  planned.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
  return { planned, ignored };
}

/**
 * A failure only counts if the break reached the test that failed.
 * @param {{ failedIds: string[], appliedIds: string[] }} ids
 * @returns {Result}
 */
export function scoreBreak({ failedIds, appliedIds }) {
  if (appliedIds.length === 0) return 'not-applied';
  return failedIds.some((id) => appliedIds.includes(id)) ? 'caught' : 'missed';
}

/** @param {{ kind: string, field: string }} row */
function describe({ kind, field }) {
  const name = kind.replaceAll('-', ' ');
  return kind === 'server-error' ? name : `${name}: ${field}`;
}

/** @param {ReportRow} row */
function describeResult({ result, caughtBy }) {
  if (result === 'missed') return 'MISSED';
  if (result === 'not-applied') return 'NOT APPLIED (never reached a page)';
  const others = caughtBy.length > 1 ? ` and ${caughtBy.length - 1} more` : '';
  return `caught by "${caughtBy[0]}"${others}`;
}

/** @param {Report} report */
export function formatReport({ results, summary }) {
  const width = Math.max(...results.map((row) => describe(row).length), 0) + 2;
  const lines = [];
  for (const endpoint of new Set(results.map((row) => row.endpoint))) {
    lines.push('', endpoint);
    for (const row of results.filter((r) => r.endpoint === endpoint)) {
      lines.push(`  ${describe(row).padEnd(width)}${describeResult(row)}`);
    }
  }
  const total = summary.caught + summary.missed;
  lines.push('', `Caught ${summary.caught} of ${total} breaks. Missed ${summary.missed}.`);
  if (summary.notApplied) lines.push(`${summary.notApplied} never reached a page, so they are not scored.`);
  if (summary.ignored) lines.push(`${summary.ignored} ignored by ${IGNORE_FILE}.`);
  return lines.join('\n');
}

// --- Running Playwright -----------------------------------------------------

/** @param {any} report @returns {TestResult[]} */
function readTests(report) {
  /** @type {TestResult[]} */
  const tests = [];
  const visit = (/** @type {any} */ suite) => {
    for (const spec of suite.specs ?? []) {
      tests.push({
        id: spec.id,
        title: spec.title,
        location: `${resolve(report.config.rootDir, spec.file)}:${spec.line}`,
        failed: spec.tests.some((/** @type {any} */ t) => t.status === 'unexpected'),
        error: spec.tests[0]?.results[0]?.error?.message ?? '',
      });
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
  return tests;
}

/**
 * Runs the tests once and returns their results and what the fixture wrote.
 * @param {string[]} selection
 * @param {string[]} playwrightArgs
 * @param {object} mode
 */
async function runPlaywright(selection, playwrightArgs, mode) {
  // Use the project's own copy of Playwright.
  const require = createRequire(join(process.cwd(), 'package.json'));
  const cli = join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
  const outDir = mkdtempSync(join(tmpdir(), 'would-it-catch-'));
  const resultsFile = join(outDir, 'results.json');

  try {
    const args = [cli, 'test', ...selection, ...playwrightArgs];
    args.push('--reporter=json', '--retries=0', '--max-failures=0', '--update-snapshots=none');
    args.push(`--output=${join(outDir, 'artifacts')}`);
    const child = spawn(process.execPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PLAYWRIGHT_JSON_OUTPUT_NAME: resultsFile,
        WOULD_IT_CATCH: JSON.stringify({ ...mode, outDir }),
      },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    await new Promise((done, fail) => child.on('close', done).on('error', fail));

    if (!existsSync(resultsFile)) throw new Error(`Playwright did not run:\n${output}`);
    const report = JSON.parse(readFileSync(resultsFile, 'utf8'));
    const tests = readTests(report);
    const errors = (report.errors ?? []).map((/** @type {any} */ e) => e.message).join('\n');
    if (errors) throw new Error(`Playwright reported a problem:\n${errors}`);
    if (tests.length === 0) throw new Error(`No tests ran.\n${output}`);

    const lines = readdirSync(outDir)
      .filter((name) => name.endsWith('.jsonl'))
      .flatMap((name) => readFileSync(join(outDir, name), 'utf8').trim().split('\n'))
      .map((line) => JSON.parse(line));
    return { tests, lines };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

/** Playwright reads file arguments as regular expressions. @param {string} text */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Runs `work` on every item, at most `limit` at a time, keeping the order.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} work
 */
async function inParallel(items, limit, work) {
  /** @type {R[]} */
  const results = [];
  const queue = [...items.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) results[next[0]] = await work(next[1]);
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/** @param {string[]} argv */
async function main(argv) {
  const args = parseArgs(argv);
  const ignore = existsSync(IGNORE_FILE) ? loadIgnore(readFileSync(IGNORE_FILE, 'utf8')) : [];

  console.log('Running the tests twice, unbroken...');
  /** @type {TestResult[]} */
  let tests = [];
  /** @type {ResponseRecord[]} */
  const records = [];
  for (let i = 0; i < 2; i++) {
    const baseline = await runPlaywright(args.files, args.playwrightArgs, { mode: 'record' });
    const failed = baseline.tests.filter((t) => t.failed);
    if (failed.length > 0) {
      const names = failed.map((t) => `\n  ${t.title}\n${t.error.replace(/^/gm, '    ')}`).join('\n');
      throw new Error(`These tests fail before anything is broken. Fix them first:\n${names}`);
    }
    tests = baseline.tests;
    records.push(...baseline.lines);
  }

  const { planned, ignored } = planBreaks(records, { endpoint: args.endpoint, ignore });
  if (planned.length + ignored.length === 0) {
    throw new Error(
      'No JSON responses were recorded. Do the tests import from break-fixture, and does --endpoint match?',
    );
  }
  console.log(`${planned.length} breaks to try, one rerun each.`);

  let finished = 0;
  /** @param {PlannedBreak} planned @returns {Promise<ReportRow>} */
  const tryBreak = async ({ testIds, ...item }) => {
    const selection = tests.filter((t) => testIds.includes(t.id)).map((t) => escapeRegExp(t.location));
    const run = await runPlaywright(selection, args.playwrightArgs, { mode: 'break', break: item });
    const appliedIds = run.lines.map((line) => line.testId);
    const failed = run.tests.filter((t) => t.failed);
    const result = scoreBreak({ failedIds: failed.map((t) => t.id), appliedIds });
    const row = {
      endpoint: item.endpoint,
      kind: item.kind,
      field: formatPath(item.path),
      result,
      caughtBy: failed.filter((t) => appliedIds.includes(t.id)).map((t) => t.title),
    };
    console.log(`[${++finished}/${planned.length}] ${row.endpoint}, ${describe(row)}: ${result}`);
    return row;
  };
  const results = await inParallel(planned, args.jobs, tryBreak);

  const count = (/** @type {Result} */ result) => results.filter((row) => row.result === result).length;
  /** @type {Report} */
  const report = {
    summary: {
      caught: count('caught'),
      missed: count('missed'),
      notApplied: count('not-applied'),
      ignored: ignored.length,
    },
    results,
    ignored: ignored.map(({ path, ...item }) => ({ ...item, field: formatPath(path) })),
  };
  writeFileSync(args.report, `${JSON.stringify(report, null, 2)}\n`);
  console.log(formatReport(report));
  return args.failOnMissed && report.summary.missed > 0 ? 1 : 0;
}

// Only run when started directly, not when a test imports this file.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error) => {
      console.error(error.message);
      process.exitCode = 2;
    },
  );
}
