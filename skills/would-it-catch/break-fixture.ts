/**
 * would-it-catch: the fixture.
 *
 * Copy this file into your tests folder and import `test` and `expect` from it
 * instead of from '@playwright/test'. In a normal run it does nothing. When
 * run.mjs starts the tests, it records the API responses each test receives,
 * then alters one of them per rerun.
 */
import { test as base, expect } from '@playwright/test';
import type { BrowserContext, Page, Request, Route } from '@playwright/test';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export { expect };

// ---------------------------------------------------------------------------
// 1. The breaks: what can go wrong with a response
// ---------------------------------------------------------------------------

export type BreakKind =
  | 'server-error'
  | 'empty-list'
  | 'wrong-number'
  | 'wrong-text'
  | 'later-items-wrong'
  | 'missing-field';

/** '[]' in a path means "each item of this list", as in ['items', '[]', 'price']. */
export type FieldBreak = { kind: BreakKind; path: string[] };
export type Break = FieldBreak & { endpoint: string };

type Body = { format: 'json' | 'ndjson'; data: unknown };
type JsonObject = Record<string, unknown>;

const EACH = '[]';

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Reads JSON, or NDJSON (one JSON object per line), which is treated as a list. */
export function parseBody(text: string): Body | null {
  const whole = parseJson(text);
  if (isObject(whole) || Array.isArray(whole)) return { format: 'json', data: whole };

  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const items = lines.map(parseJson);
  if (items.length > 1 && items.every(isObject)) return { format: 'ndjson', data: items };
  return null;
}

function writeBody(body: Body): string {
  if (body.format === 'json') return JSON.stringify(body.data);
  return (body.data as unknown[]).map((item) => JSON.stringify(item)).join('\n');
}

/** Lists every field-level break that would change this response. */
export function listBreaks(data: unknown): FieldBreak[] {
  const found = new Map<string, FieldBreak>();
  const add = (kind: BreakKind, path: string[]) => found.set(JSON.stringify([kind, path]), { kind, path });

  const visit = (value: unknown, path: string[], isLater: boolean) => {
    if (Array.isArray(value)) {
      if (value.length > 0) add('empty-list', path);
      value.forEach((item, index) => visit(item, [...path, EACH], isLater || index > 0));
    } else if (isObject(value)) {
      for (const [key, child] of Object.entries(value)) {
        add('missing-field', [...path, key]);
        visit(child, [...path, key], isLater);
      }
    } else if (typeof value === 'number' || typeof value === 'string') {
      add(typeof value === 'number' ? 'wrong-number' : 'wrong-text', path);
      if (isLater) add('later-items-wrong', path);
    }
  };

  visit(data, [], false);
  return [...found.values()];
}

/** Returns an altered copy, and whether there was anything to alter. */
export function applyBreak(data: unknown, { kind, path }: FieldBreak): { data: unknown; applied: boolean } {
  let applied = false;

  const breakValue = (value: unknown, isLater: boolean): unknown => {
    if (kind === 'empty-list' && Array.isArray(value) && value.length > 0) {
      applied = true;
      return [];
    }
    if (kind === 'later-items-wrong' && !isLater) return value;
    if (typeof value === 'number' && kind !== 'wrong-text' && kind !== 'empty-list') {
      applied = true;
      return value + 1;
    }
    if (typeof value === 'string' && kind !== 'wrong-number' && kind !== 'empty-list') {
      applied = true;
      return 'WRONG';
    }
    return value;
  };

  const visit = (value: unknown, depth: number, isLater: boolean): unknown => {
    const step = path[depth];
    if (step === undefined) return breakValue(value, isLater);
    if (step === EACH) {
      if (!Array.isArray(value)) return value;
      return value.map((item, index) => visit(item, depth + 1, isLater || index > 0));
    }
    if (!isObject(value) || !(step in value)) return value;
    if (kind === 'missing-field' && depth === path.length - 1) {
      applied = true;
      return Object.fromEntries(Object.entries(value).filter(([key]) => key !== step));
    }
    return { ...value, [step]: visit(value[step], depth + 1, isLater) };
  };

  return { data: visit(data, 0, false), applied };
}

/** 'GET /api/wines/:id': no host, no query string, no numeric IDs. */
export function endpointName(method: string, url: string): string {
  const path = new URL(url).pathname.replace(/\/\d+(?=\/|$)/g, '/:id');
  return `${method} ${path}`;
}

// ---------------------------------------------------------------------------
// 2. The hook: seeing every response on its way to the page
// ---------------------------------------------------------------------------

type Mode = { mode: 'record'; outDir: string } | { mode: 'break'; outDir: string; break: Break };
type Handler = (route: Route, request: Request) => unknown;
type FulfillOptions = NonNullable<Parameters<Route['fulfill']>[0]>;
type ContinueOptions = Parameters<Route['continue']>[0];

/** Looks at one response. Returns a replacement, or null to leave it as it is. */
type Inspect = (request: Request, status: number, text: string) => { status: number; body: string } | null;

function createInspector(mode: Mode, testId: string): Inspect {
  // One file per worker process, so parallel workers cannot overwrite each other.
  const file = join(mode.outDir, `${process.pid}.jsonl`);
  const write = (line: object) => appendFileSync(file, `${JSON.stringify({ testId, ...line })}\n`);

  return (request, status, text) => {
    // An error response means this test is simulating a failure on purpose.
    if (status >= 400) return null;
    const body = parseBody(text);
    if (!body) return null;
    const endpoint = endpointName(request.method(), request.url());

    if (mode.mode === 'record') {
      write({ endpoint, breaks: [{ kind: 'server-error', path: [] }, ...listBreaks(body.data)] });
      return null;
    }

    if (mode.break.endpoint !== endpoint) return null;
    if (mode.break.kind === 'server-error') {
      write({ applied: true });
      return { status: 500, body: JSON.stringify({ error: 'would-it-catch' }) };
    }
    const broken = applyBreak(body.data, mode.break);
    if (!broken.applied) return null;
    write({ applied: true });
    return { status, body: writeBody({ format: body.format, data: broken.data }) };
  };
}

function isApiCall(request: Request): boolean {
  return ['fetch', 'xhr'].includes(request.resourceType());
}

/** Does what route.fulfill() does, but lets `inspect` replace the response first. */
async function fulfill(route: Route, inspect: Inspect, options: FulfillOptions = {}): Promise<void> {
  if (!isApiCall(route.request())) return route.fulfill(options);

  const { json, body, path, response, ...rest } = options;
  let text = '';
  if (json !== undefined) text = JSON.stringify(json);
  else if (body !== undefined) text = body.toString();
  else if (path !== undefined) text = readFileSync(path, 'utf8');
  else if (response) text = await response.text();

  const replacement = inspect(route.request(), rest.status ?? response?.status() ?? 200, text);
  if (!replacement) return route.fulfill(options);

  const headers = { ...(rest.headers ?? response?.headers()) };
  for (const name of Object.keys(headers)) {
    // These described the original body, not the replacement.
    if (['content-length', 'content-encoding'].includes(name.toLowerCase())) delete headers[name];
  }
  if (json !== undefined && !rest.contentType) headers['content-type'] ??= 'application/json';
  return route.fulfill({ ...rest, ...replacement, headers });
}

/** Lets a real request through to the server, then inspects what comes back. */
async function fetchAndFulfill(route: Route, inspect: Inspect, options?: ContinueOptions): Promise<void> {
  let response;
  try {
    response = await route.fetch(options);
  } catch {
    // Server unreachable, or the test ended first. The page sees a failed request.
    return route.abort().catch(() => {});
  }
  return fulfill(route, inspect, { response });
}

/** The route object a test's own handler receives. Only fulfill and continue differ. */
function wrapRoute(route: Route, inspect: Inspect): Route {
  return new Proxy(route, {
    get(target, name) {
      if (name === 'fulfill') return (options?: FulfillOptions) => fulfill(target, inspect, options);
      if (name === 'continue' && isApiCall(target.request())) {
        return (options?: ContinueOptions) => fetchAndFulfill(target, inspect, options);
      }
      const value: unknown = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

async function hookContext(context: BrowserContext, inspect: Inspect): Promise<void> {
  const wrappers = new WeakMap<Handler, Handler>();
  const wrap = (handler: Handler): Handler => {
    const wrapped = wrappers.get(handler) ?? ((route, request) => handler(wrapRoute(route, inspect), request));
    wrappers.set(handler, wrapped);
    return wrapped;
  };

  // From here on, handlers registered by the test are wrapped. unroute() is
  // given the same wrapper, so removing a handler still works.
  const wrapRouting = (target: BrowserContext | Page) => {
    const route = target.route.bind(target);
    const unroute = target.unroute.bind(target);
    target.route = (url, handler, options) => route(url, wrap(handler), options);
    target.unroute = (url, handler) => unroute(url, handler && wrap(handler));
  };

  // Playwright runs the newest matching route first. This one is registered
  // before any of the test's own, so it only sees requests nothing else handled.
  await context.route('**/*', (route) =>
    isApiCall(route.request()) ? fetchAndFulfill(route, inspect) : route.fallback(),
  );
  wrapRouting(context);
  context.on('page', wrapRouting);
}

// ---------------------------------------------------------------------------
// 3. The fixture
// ---------------------------------------------------------------------------

export const test = base.extend({
  context: async ({ context }, provide, testInfo) => {
    const setting = process.env['WOULD_IT_CATCH'];
    if (setting) await hookContext(context, createInspector(JSON.parse(setting) as Mode, testInfo.testId));
    await provide(context);
  },
});
