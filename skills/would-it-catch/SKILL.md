---
name: would-it-catch
description: Use when someone asks whether their Playwright tests are any good, would catch a real bug, or have weak assertions, or wants proof that a passing suite checks what matters. Breaks the app's API responses on purpose, reruns the tests, and reports which breaks no test noticed.
---

# Would it catch a real bug?

A test can pass because the app works, or because the test does not look closely.
This skill tells the two apart by breaking API responses and rerunning the tests.

The script does the breaking and scoring. Your job is to set it up, judge what
the misses mean, and help fix the real ones.

## 1. Set up

Check that the project uses `@playwright/test` (tested with 1.61 and 1.66) and that its pages
load JSON from an API. If not, say this skill does not fit, and stop.

1. Copy `break-fixture.ts` from this folder into the project's tests folder.
2. Change where the tests get `test` and `expect`:
   - Tests that import from `@playwright/test`: import from the copied file.
   - Projects with their own fixture file: change the import in that file only.
3. Show the user the diff. The fixture does nothing in normal runs.

## 2. Run

From the project's root:

```bash
node <this folder>/run.mjs [test files]
```

- `--endpoint "GET /api/cart"` tries one endpoint. Use it first on a large suite,
  because every field of every response means another rerun.
- `--jobs 4` runs several breaks at once. Start the app first, and check the
  Playwright config has `reuseExistingServer` on.
- Playwright's own options go after `--`, such as `-- --project chromium`.

Leave out tests that only use the `request` fixture. The script cannot break those.

If it stops with exit code 2, fix the cause it prints. Never estimate a result or
fill in a report by hand.

## 3. Judge each miss

For every `MISSED` line, read the page's code and say which it is:

- **Real gap:** a user would see the wrong value. Say what they would see.
- **Not visible:** nothing on the page uses the field, such as an internal ID.
  Offer to add it to `would-it-catch.config.json`, always with a reason:

```json
{ "ignore": [{ "endpoint": "GET /api/cart", "path": "items[].id", "reason": "Never shown to the customer" }] }
```

`NOT APPLIED` means the break never reached a page. It says nothing about the
tests, so do not report it as caught or missed.

## 4. Close real gaps

1. Suggest one stronger assertion per gap, using what the user actually reads.
2. Apply it only when the user agrees.
3. Rerun with `--endpoint` for that endpoint.
4. The gap is closed when the script says caught and the normal suite passes.

## Never

- Weaken or delete an assertion.
- Edit app code to change a result.
- Ignore a field because it is hard to test.
