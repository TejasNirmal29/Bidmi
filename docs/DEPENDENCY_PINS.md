# Intentionally pinned dependencies

Packages held below their latest published version on purpose. Do not bump these
in a routine upgrade pass without working through the reason listed here.

Last reviewed: 2026-08-31 (Node 24 LTS upgrade).

## backend

### `prisma` / `@prisma/client` / `@prisma/adapter-pg` — held at 7.10.x

`npm outdated` reports `8.0.0-rc.12` as latest because the 8.x line is still a
release candidate and currently holds the `latest` dist-tag. Do not ship an RC.

Beyond the RC status, the tenant isolation guarantees depend on Prisma extension
behaviour that must be re-verified before any 8.x move:

- `src/lib/tenantPrisma.mts` uses `$extends({ query: { $allModels } })` to inject
  `organizationId` into every query for the 11 org-owning models. A change to
  extension argument mutation or operation naming silently breaks isolation.
- The upsert/update ownership pre-check selects `organizationId` rather than `id`
  specifically because `EntityCounter` has a compound primary key
  (`@@id([organizationId, entityType, year])`) and no `id` column.

When 8.x goes stable, upgrade it on its own branch and re-run the isolation
checks, not just the unit suite — the tests do not touch a database.

### `typescript` — held at 6.0.x

7.x is the native (Go) port, which is a far larger change than a normal major.
It needs its own evaluation window rather than being folded into a dependency
sweep. `tsconfig.json` also sets `"ignoreDeprecations": "6.0"`, which must be
revisited at the same time.

### `@types/node` — held at ^24, deliberately below latest

Must track the Node runtime, not the newest published types. Latest is 26.x but
the project targets Node 24 LTS. Bump this only together with the runtime.

### `@types/nodemailer` — held at ^8 while `nodemailer` is 9.x

`nodemailer` 9 ships no bundled type definitions and DefinitelyTyped has not
published a v9 package. The v8 types still compile against our usage
(`createTransport` + `sendMail` in `src/utils/mailer.mts` and
`src/lib/nodeMailerService.mts`), but a passing typecheck does not prove v9 API
compatibility. Verify SMTP send paths against a real server after changes here.

## frontend

### `eslint` — held at 9.x

There is no `eslint.config.*` in `frontend/` and no `lint` script in
`package.json`, so ESLint is currently unused. Upgrading to 10.x means a flat
config migration and plugin peer-dependency churn for no current benefit. Either
wire up a config and lint script first, or drop the dependency.

## Overrides

Both `backend/package.json` and `frontend/package.json` pin `ws` to `^8.21.3`
via `overrides` to resolve GHSA-96hv-2xvq-fx4p (memory exhaustion DoS), which
reaches the project transitively through `socket.io` / `socket.io-client`.
Remove the override once the upstream `engine.io` / `socket.io` releases depend
on a patched `ws` range on their own.
