# Walkthrough

There are two pieces of code. The **fixture** runs inside your tests and can alter API responses. The **runner** starts the tests over and over and keeps score.

They talk in two ways: the runner sets an environment variable, `WOULD_IT_CATCH`, to say what to do, and the fixture writes what happened to a temporary folder.

## The fixture: `break-fixture.ts`

### Part 1: the breaks

`listBreaks` walks through a response and lists everything that could go wrong with it. For this response:

```json
{ "items": [{ "price": 5 }, { "price": 7 }], "total": 12 }
```

it finds breaks such as "empty list: items", "wrong number: items[].price" and "missing field: total". Each field gets its own break, so the report can name the exact one your tests ignore.

`applyBreak` makes one of those changes on a copy, and says whether it changed anything. That second part matters later, for scoring.

"Later items wrong" leaves the first value right and changes the rest. It exists because tests often check `.first()` and stop there.

### Part 2: the hook

The fixture needs to see every API response before the page does. There are two cases:

- **Real responses.** It registers a route that matches everything. Playwright gives a request to the newest matching route first, and this one is registered before any of yours, so it only gets what your tests did not handle.
- **Mocked responses.** Your test's own `page.route` handler would win, so the hook wraps it. Your handler gets a route object that looks the same, except that `fulfill` and `continue` pass through the breaker on the way out.

Responses that are already errors are left alone. A test that mocks a 500 is checking the error message, and changing that response would make no sense.

### Part 3: the fixture itself

It overrides Playwright's `context` fixture. If the environment variable is not set, it hands the context straight over, which is why normal runs are unaffected.

## The runner: `run.mjs`

1. **Baseline.** Runs the tests twice with nothing broken, while the fixture records each response. Any failure stops the run.
2. **Plan.** `planBreaks` merges the recordings into one list, without duplicates, and remembers which tests used each endpoint.
3. **Rerun.** For each break, runs only those tests. Retries are off, because a retry could hide a catch. Screenshot updates are off, because a broken page must never become the new reference image.
4. **Score.** `scoreBreak` is a few lines long and the heart of the tool:
   - The break reached no test: **not applied**.
   - It reached a test, and that test failed: **caught**.
   - It reached a test, and none of those failed: **missed**.

A failure in a test the break never touched does not count, so an unrelated problem cannot make your tests look better than they are.

## The skill: `SKILL.md`

This is what Claude reads. It covers the parts that need judgment: is a missed field something users would see, and what should the test check instead? It also sets the limits: never weaken an assertion, never edit app code, and never guess a result.

## The project's own tests

| File | What it proves |
|---|---|
| `tests/breaks.spec.ts` | each break changes what it should, and nothing else |
| `tests/score.spec.ts` | the scoring rules, including the ones that prevent false credit |
| `tests/routing-suite/` | breaks get through however a test handles requests |
| `tests/end-to-end.spec.ts` | the whole script gives exactly the expected report on the demo |

The demo is the most important check. If a change stopped the tool from finding the 15 known gaps in the weak tests, CI would fail.

## Decisions worth asking about

**Why change an import instead of patching Playwright?** Fixtures are a public feature. Patching internals would save one line per file and could break with any update.

**Why not use a proxy between the browser and the server?** A proxy never sees responses mocked with `page.route`, and well-built suites mock a lot.

**Why copy the fixture instead of publishing a package?** It has to use the project's own copy of Playwright. Two copies in one run cause errors.
