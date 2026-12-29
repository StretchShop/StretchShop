# AGENTS.md — StretchShop backend

Guidance for humans and coding agents working in this repository. Prefer this file plus domain `README.md` files and [docs/DECISIONS.md](docs/DECISIONS.md) over rediscovering layout from scratch. Deep guides live in the [wiki](https://github.com/StretchShop/StretchShop/wiki).

## What this repo is

- **Moleculer REST API** for e-commerce (catalog, cart, checkout, CMS, users, subscriptions).
- Compiled Vue SPA lives under `public/` — **frontend source is not here**. Customize UI in [stretchshop-front-vue](https://github.com/StretchShop/stretchshop-front-vue) and copy the build into `public/app/`.
- Runtime: **Node.js 22.24+**, **MongoDB 7**, Moleculer **0.15**. Namespace: `stretchshop`.

## Quick commands

```bash
cp .env.example .env   # then set secrets for anything beyond local demo
npm install            # postinstall loads demo data
npm run dev            # monolith + REPL → http://localhost:3000
npm run lint
npm run typecheck      # tsc --noEmit; only files with // @ts-check
npm test               # Jest; coverage from services/, mixins/, modules/; fail < 60% statements/lines
```

## Where code goes

| The code… | Put it in |
|-----------|-----------|
| Broker service (collection or gateway node) | `services/<name>/` (`*.service.js`) |
| Private logic using service `this` | `services/<name>/methods/` or `services/<name>/mixins/` |
| Shared service behavior using `this` | `mixins/` |
| Runtime library a service calls (own I/O) | `modules/` |
| One-shot CLI job that exits | `scripts/` |

Do **not** drop helpers under `services/` without a `*.service.js` — the broker will try to load them. Detail: [Code layout](https://github.com/StretchShop/StretchShop/wiki/Code-layout).

### Service folder pattern

```
services/<name>/
  <name>.service.js   # name, settings, mixins wiring
  methods/            # private methods
  mixins/             # actions / behavior mixins
  models/             # when needed (orders)
  constants/          # when needed (orders)
```

`DbService("…")` / `db.mixin` should be **last** in the `mixins` array so it does not override actions.

## Request flow (mental model)

1. HTTP hits **`api`** (`moleculer-web`, port 3000).
2. Routes are **declared** in `resources/routes/apiV1.js` with `mappingPolicy: "restrict"` — only aliased paths exist.
3. Domain work is `ctx.call("service.action", …)` among Moleculer services.
4. Persistence is Mongo via `mixins/db.mixin.js`. Settings JSON is under `resources/settings/`.

Stripe raw webhook path uses **`/apis/v1/...`** (note the extra `s`), not `/api/v1`.

## Domains (start here)

Index: [services/README.md](services/README.md).

| Domain | Notes |
|--------|--------|
| Gateway / SSR | [services/api/README.md](services/api/README.md) |
| Products | [services/products/README.md](services/products/README.md) |
| Categories | [services/categories/README.md](services/categories/README.md) |
| Pages / CMS | [services/pages/README.md](services/pages/README.md) |
| Cart | [services/cart/README.md](services/cart/README.md) |
| Orders / payments | [services/orders/README.md](services/orders/README.md) |
| Subscriptions | [services/subscriptions/README.md](services/subscriptions/README.md) |
| Users / auth | [services/users/README.md](services/users/README.md) |
| Import-export | [services/import-export/README.md](services/import-export/README.md) |
| OpenAPI | [services/openapi/README.md](services/openapi/README.md) |
| Runtime libs | [modules/README.md](modules/README.md) |

## Conventions that are easy to break

- **JavaScript CommonJS**: tabs, double quotes, semicolons (`eslint.config.js`). Runtime stays `.js`; TypeScript is a dev-only checker.
- JSDoc: put `// @ts-check` on the **first line**, before `"use strict";`. Prefer named typedefs over `{Object}` / `{*}`. Moleculer methods need `@this`. Shared shapes live in `types/`. Detail: [docs/jsdoc.md](docs/jsdoc.md).
- Prefer `MoleculerClientError` for client-facing failures.
- **Products ≠ pages**: sellable SKUs are `products` (keyed by `orderCode` / stock model); CMS URLs are `pages`. See products README and [docs/DECISIONS.md](docs/DECISIONS.md).
- **Statuses**: `order.status`, product line statuses, and subscription payment statuses are **different lists**. Use [services/orders/README.order-statuses.md](services/orders/README.order-statuses.md).
- After payment: extend **`afterPaidActions`**, do not re-implement webhook → invoice plumbing. See [services/orders/README.after-paid-actions.md](services/orders/README.after-paid-actions.md).
- OpenAPI action metadata: services use `openapi.action-metadata.mixin`; rebuild with `npm run openapi:build` when action surface changes.
- Secrets stay out of git. Production rejects placeholder `JWT_SECRET` / `COOKIES_KEY`.
- Subproject overrides: `mixins/subproject.helper.js` can load sibling-repo files; do not assume a single-repo path is the only one that runs.
- SSR public-path allow-list is duplicated in FE `src/ssr/public-path.js` — change **both** when adding public SSR routes ([docs/ssr.md](docs/ssr.md)). Cache stores HTML without a nonce; the API stamps a per-response CSP nonce on send. Container deploy: [docs/ssr-docker.md](docs/ssr-docker.md).

## Tests and PRs

- Unit tests: `test/unit/**/*.spec.js`. Keep coverage threshold green when changing `services/`, `mixins/`, or `modules/`.
- Keep `npm run typecheck` green. New or edited functions in `@ts-check` files get JSDoc with real types.
- Do not commit `coverage/`, `.env`, or customer data.
- Larger behavior changes: open an issue first when practical ([CONTRIBUTING.md](CONTRIBUTING.md)).

## Related docs

| Doc | Role |
|-----|------|
| [docs/DECISIONS.md](docs/DECISIONS.md) | Non-obvious product/engineering rules |
| [docs/jsdoc.md](docs/jsdoc.md) | JSDoc, `@ts-check`, and `npm run typecheck` |
| [README.md](README.md) | Install pointers |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev setup, lint, PR checklist |
| [Wiki](https://github.com/StretchShop/StretchShop/wiki) | Architecture, setup, API, security |
| FE [AGENTS.md](https://github.com/StretchShop/stretchshop-front-vue/blob/master/AGENTS.md) | Frontend companion (private repo) |
| `../stretchshop-front-vue` | Local Vue source checkout |
| `../StretchShop-wiki` | Local wiki markdown clone; push that clone to publish |
