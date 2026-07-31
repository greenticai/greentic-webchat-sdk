# Scaffold report — @greentic/webchat-sso (Task 1: Scaffold + tooling)

Date: 2026-07-31
Scope: repo skeleton + working build/test/lint/typecheck tooling only. No SDK
features (pkce/oidc/session/client/react hook) implemented — those land in
later tasks per `docs/plan.md`.

## Environment

- Node: v24.15.0
- npm: 11.12.1

## Tooling versions installed (`npm install -D ...`, latest compatible)

| package | version |
|---|---|
| tsup | 8.5.1 |
| typescript | 6.0.3 |
| vitest | 4.1.10 |
| jsdom | 30.0.1 |
| @testing-library/react | 16.3.2 |
| @testing-library/dom | 10.4.1 |
| react | 19.2.8 |
| react-dom | 19.2.8 |
| @types/react | 19.2.18 |
| @types/react-dom | 19.2.4 |
| eslint | 10.8.0 |
| @eslint/js | 10.0.1 |
| typescript-eslint | 8.65.0 |
| globals | 17.8.0 |

All installed as `^`-pinned devDependencies (npm's default caret range),
recorded + locked in the committed `package-lock.json`.

## Config tweaks made to go green

1. **`tsup.config.ts` uses two array entries, not one merged config.**
   The plan called out that mixed formats (core needs `iife`, react does
   not, and `iife` requires a `globalName`) might be awkward to express in
   a single `defineConfig`. Confirmed: `defineConfig([...])` with two build
   objects (core: `esm+cjs+iife`, `globalName: "GreenticSso"`; react:
   `esm+cjs`, `external: ["react"]`) is the clean way to do this in tsup 8.
   `clean: true` only on the first entry (react's `clean: false`) so the
   two parallel builds don't race each other's output-folder cleanup.

2. **`tsconfig.json`: added `"ignoreDeprecations": "6.0"`.**
   Root cause: tsup 8.5.1's internal `.d.ts` bundler (its bundled
   `rollup-plugin-dts` step) unconditionally injects
   `baseUrl: compilerOptions.baseUrl || "."` into the compiler options it
   feeds to TypeScript for declaration bundling (see
   `node_modules/tsup/dist/rollup.js` line ~6837). We're on TypeScript
   6.0.3, which now treats an explicit `baseUrl` compiler option as
   deprecated (`TS5101`) and this **failed the DTS build** (`tsup run`
   exited 1) even though our own `tsconfig.json` never sets `baseUrl` and
   we don't use baseUrl-relative imports anywhere in `src/`.
   Since tsup spreads our tsconfig's `compilerOptions` into the object it
   patches (`{...compilerOptions, baseUrl: ...}`), adding
   `ignoreDeprecations: "6.0"` to our own `tsconfig.json` flows through and
   silences just that injected-by-tooling warning. This does **not**
   relax any of our own strictness settings (`strict`, `noUncheckedIndexedAccess`,
   `verbatimModuleSyntax`, no-`any` lint rule are all untouched and
   verified below). This is a known tsup 8.x / TypeScript 6.x interaction,
   not a scaffold shortcut.

No other deviations from the spec (package.json fields/scripts/exports,
tsconfig strictness, vitest jsdom+globals, eslint flat config with
`@typescript-eslint/no-explicit-any: "error"`, `.gitignore` are all exactly
as specified).

## Gate results (all foreground, all green)

```
$ npm run typecheck   → tsc --noEmit                     PASS (no output, 0 errors)
$ npm run lint        → eslint .                          PASS (no output, 0 problems)
$ npm run test        → vitest run                        PASS — 1 test file, 1 test passed
$ npm run build       → tsup                               PASS — see dist/ contents below
```

`npm run check` (typecheck && lint && test && build chained) also verified
green end-to-end.

## `dist/` contents after `npm run build`

```
dist/index.cjs
dist/index.cjs.map
dist/index.d.cts
dist/index.d.ts
dist/index.global.js       (IIFE, global `GreenticSso`)
dist/index.global.js.map
dist/index.js
dist/index.js.map
dist/react/index.cjs
dist/react/index.cjs.map
dist/react/index.d.cts
dist/react/index.d.ts
dist/react/index.js
dist/react/index.js.map
```

All required artifacts present: `dist/index.js`, `dist/index.cjs`,
`dist/index.global.js`, `dist/index.d.ts`, `dist/react/index.js`.

## Note (non-blocking)

tsup prints `Generated an empty chunk: "index"` during the build — expected
and harmless. It's rollup noting the placeholder entry chunk has no content
beyond the re-exported `VERSION` const; this is normal for a near-empty
scaffold module and will go away naturally once real exports land in
Task 2+.

## Not done (by design — out of scope for Task 1)

pkce/config/session/popup/callback/oidc/chat/client modules, the
`useGreenticSso` React hook, examples/, CI workflow. Public
`src/index.ts` and `src/react/index.ts` are intentionally placeholder-only
and compile cleanly.
