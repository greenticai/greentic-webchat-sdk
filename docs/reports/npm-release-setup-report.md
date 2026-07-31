# npm publish + CI setup report — `@greentic/webchat-sso`

Branch: `chore/npm-release-setup` (base `main` @ `206cb1e`)
Scope: config/docs/CI only, no source-logic changes. `npm publish` was NOT run.

## 1. LICENSE

Added top-level `LICENSE` — standard MIT text, copyright line
`Copyright (c) 2026 Greentic`.

## 2. package.json

- `"license"`: `"UNLICENSED"` → `"MIT"`.
- Added `"author": "Greentic"`.
- Added `"repository"`, `"bugs"`, `"homepage"` pointing at
  `github.com/greenticai/greentic-webchat-sdk`.
- Added `"keywords"`: `greentic, sso, oidc, pkce, passkey, webchat, directline,
  sdk, authentication`.
- Added `"publishConfig": { "access": "public" }` (no `provenance` field here —
  provenance is passed as a CLI flag in the release workflow only, since it
  requires OIDC/CI context and fails in local `npm publish`).
- Added scripts:
  - `"prepare": "npm run build"` — ensures `dist/` exists on `git`-based
    installs and before publish/pack, since `dist/` is gitignored.
  - `"prepublishOnly": "npm run check"` — full gate (typecheck + lint + test +
    build) runs before any publish attempt.
- `"files": ["dist"]` unchanged/confirmed. Verified via `npm pack --dry-run`
  that only `dist/**`, `package.json`, `README.md`, `LICENSE` are included in
  the tarball (npm always adds package.json/README/LICENSE regardless of
  `files`).
- Package.json re-validated as parseable JSON after edits.

## 3. CI workflow — `.github/workflows/ci.yml`

New file (no `.github/workflows/` existed before). Triggers on `push` to
`main` and on `pull_request`. Single `ubuntu-latest` job:
`actions/checkout@v4` → `actions/setup-node@v4` (node 20) → `npm ci` →
`npm run check` (typecheck + lint + test + build).

## 4. Release workflow — `.github/workflows/release.yml`

New file. Triggers on `release: { types: [published] }`. Permissions:
`contents: read`, `id-token: write` (needed for npm provenance attestation).
Job: checkout → `actions/setup-node@v4` (node 20, `registry-url:
https://registry.npmjs.org`) → `npm ci` → `npm run check` → `npm publish
--provenance --access public`, with `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`.

A comment at the top of the workflow notes the two prerequisites:

- Repo secret `NPM_TOKEN` (npm automation token with publish rights to the
  `@greentic` org).
- The `@greentic` npm org must exist on npmjs.com with appropriate
  membership/ownership set up before this workflow can succeed.

## 5. README — "Releasing" section

Added after the existing "Development" section, covering:

- **Automated path**: bump `version` in `package.json`, tag/create a GitHub
  Release `vX.Y.Z`, CI (`release.yml`) publishes with provenance.
  Prerequisites: `NPM_TOKEN` secret + `@greentic` npm org membership.
- **Manual fallback**: `npm login` → `npm run check` → `npm publish --access
  public`.
- **Pre-publish consumption**: `npm install github:greenticai/greentic-webchat-sdk`
  works today because the `prepare` script builds `dist/` on install.

## 6. Verification (foreground)

### `npm run check`

All green: typecheck (tsc --noEmit) passed, lint (eslint .) passed, tests
(vitest run) — **10 test files, 119 tests, all passed** — and build (tsup)
succeeded producing ESM/CJS/IIFE + `.d.ts`/`.d.cts` for both `index` and
`react/index` entry points. Adding `prepare`/`prepublishOnly` did not break
anything.

### `npm run build` then `npm pack --dry-run`

Tarball contents (17 files total, package size 88.6 kB, unpacked 404.6 kB):

```
npm notice 1.1kB LICENSE
npm notice 7.1kB README.md
npm notice 19.5kB dist/index.cjs
npm notice 55.0kB dist/index.cjs.map
npm notice 4.5kB dist/index.d.cts
npm notice 4.5kB dist/index.d.ts
npm notice 20.7kB dist/index.global.js
npm notice 55.0kB dist/index.global.js.map
npm notice 19.4kB dist/index.js
npm notice 55.0kB dist/index.js.map
npm notice 19.9kB dist/react/index.cjs
npm notice 55.9kB dist/react/index.cjs.map
npm notice 4.6kB dist/react/index.d.cts
npm notice 4.6kB dist/react/index.d.ts
npm notice 19.8kB dist/react/index.js
npm notice 55.9kB dist/react/index.js.map
npm notice 2.1kB package.json
```

Confirmed: **only** `LICENSE`, `README.md`, `package.json`, and `dist/**` are
present. No `src/`, no `*.test.*`, no `examples/`, no `docs/`, no
`.github/`, no config files (`tsconfig.json`, `tsup.config.ts`,
`vitest.config.ts`, `eslint.config.js`) leaked into the tarball. No
`.npmignore` was needed — the existing `"files": ["dist"]` entry was
sufficient.

### package.json JSON validity

`node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"` ran
without error — package.json is valid JSON after all edits.

## Files touched

- `LICENSE` (new)
- `package.json` (edited)
- `README.md` (edited — added "Releasing" section)
- `.github/workflows/ci.yml` (new)
- `.github/workflows/release.yml` (new)
- `docs/reports/npm-release-setup-report.md` (this file, new)

`dist/` was rebuilt locally during verification but remains gitignored and
was not committed. `npm publish` was not run.
