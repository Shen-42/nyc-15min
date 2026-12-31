# For agents

How to run, test and deploy the project is in [docs/development.md](docs/development.md). These are the rules that the tests rely on.

## The site's tests share one page

`client/vite.config.js` runs the test files in `client/src` in a shared page, in random order. `client/src/testSetup.js` cleans up after them:

- After each test: what's rendered, stubs, spies, fake timers, `localStorage`, `sessionStorage`, and the address.
- After each file: the loaded modules, so that no file gets another's `vi.mock`.

What's left to you:

- Stub globals with `vi.stubGlobal` and spy with `vi.spyOn`. Both are undone for you.
- If a test sets a property on `navigator`, `AbortSignal` or a prototype such as `HTMLDialogElement.prototype`, because jsdom lacks it, delete it in that file's `afterEach`. The file fails if you don't.
- Set shared variables, such as the ones a `vi.mock` reads, in `beforeEach`, not once at the top. The tests in a file run in random order too.
- If the code under test changes the browser's objects for good, as `translated.js` does, add its test file to `OWN_PAGE` in `client/vite.config.js`.

## The server's tests run at once

`pytest -n auto` splits them over the cores, in random order. Undo changes to modules with `monkeypatch`. Never rely on the clock: the rate limit counts by the minute, so `server/conftest.py` stops its clock.

## When a test fails only sometimes

It has a bug. Repeat its order with the seed from the output (`bun run test --sequence.seed=<seed>`, `pytest --randomly-seed=<seed>`) and fix the cause. Don't retry it, skip it, or give it more time.
