# would-it-catch

[![CI](https://github.com/pkouchu/would-it-catch/actions/workflows/ci.yml/badge.svg)](https://github.com/pkouchu/would-it-catch/actions/workflows/ci.yml)

**Would your Playwright tests catch a real bug?** This Claude skill breaks your app's API responses on purpose, reruns your tests, and shows you which breaks nobody noticed.

## What it found in my own project

I ran it on [recipe-helper](https://github.com/pkouchu/recipe-helper), a project I had already finished, with 13 passing end-to-end tests.

| | Breaks caught |
|---|---|
| Before | 15 of 20 |
| After strengthening one test | **20 of 20** |

The app shows three recipes, but the tests only read the text of the first. Recipes two and three could have been completely wrong and every test would still have passed:

```text
later items wrong: [].name                    MISSED
later items wrong: [].cookTime                MISSED
later items wrong: [].ingredients[].item      MISSED
later items wrong: [].ingredients[].quantity  MISSED
later items wrong: [].instructions[]          MISSED
```

[The pull request](https://github.com/pkouchu/recipe-helper/pull/1) shows it in CI: the first commit adds the check and the build fails, the second strengthens the test and the build passes.

## See it run

The demo is a small butcher-shop page with two sets of tests. Both sets pass. Only one of them notices when the order total is wrong.

![Demo: the weak tests catch 7 of 22 breaks, the strong tests catch 22 of 22](docs/demo.svg)

To try it yourself (Node 20 or later, no API key, under a minute to run):

```bash
git clone https://github.com/pkouchu/would-it-catch.git
cd would-it-catch
npm install
npm run demo
```

`npm install` also downloads the browser Playwright needs.

## How it works

1. **Run the tests twice, unbroken.** If anything fails, it stops: a flaky test could look like it caught a bug.
2. **Record** which API responses each test uses.
3. **Break one thing and rerun** the tests that use it. Repeat for every field.
4. **Report** what was caught and what was missed.

| Break | Example |
|---|---|
| Server error | the request returns a 500 |
| Empty list | the cart comes back with no items |
| Wrong number | the total is off by one |
| Wrong text | a name is replaced with `WRONG` |
| Later items wrong | only the first item in the list is right |
| Missing field | the price is not there |

A break counts as caught only if it reached the page and that test then failed. Anything else is reported as missed, or as not applied.

A script does the breaking and scoring, so the numbers never depend on an AI's opinion. Claude sets it up, explains which misses matter, and suggests stronger assertions.

The [walkthrough](docs/walkthrough.md) explains each piece in plain English.

## Use it on your project

**With Claude Code:** copy the skill, then ask "would my tests catch a real bug?"

```bash
cp -r skills/would-it-catch ~/.claude/skills/
```

**Without Claude:** copy [`break-fixture.ts`](skills/would-it-catch/break-fixture.ts) into your tests folder and change one import:

```diff
-import { test, expect } from '@playwright/test';
+import { test, expect } from './break-fixture';
```

Then run this from your project, using the path where you cloned this repo:

```bash
node ../would-it-catch/skills/would-it-catch/run.mjs
```

Add `--fail-on-missed` to use it as a CI check. The fixture does nothing in normal test runs.

## Limits

- It only sees JSON that a page loads with `fetch` or XHR. Tests that call an API directly are not covered, and neither are WebSockets, service workers or `routeFromHAR`.
- One rerun per field is slow on a big suite. Use `--endpoint` to check one endpoint, or `--jobs` to run several breaks at once.
- Tests must work on their own. If one relies on another having run first, its failure could be mistaken for a catch.
- Streamed responses are supported, but an altered one arrives all at once.
- Catching every break does not make a suite complete. It only covers wrong data from the API.

## Credits

Inspired by the evidence rules in [qa-automation-pro-skill](https://github.com/nickeynikolovv/qa-automation-pro-skill) by Nikolay Nikolov. No code is shared. [playwright-mutation-gate](https://github.com/VladyslavDmitriiev/playwright-mutation-gate) asks a related question by flipping assertions instead of breaking responses.

MIT licensed.
