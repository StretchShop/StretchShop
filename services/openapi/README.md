# OpenAPI service

Serves Swagger UI and OpenAPI JSON when enabled. **No** collection.

## Layout

```
services/openapi/
  openapi.service.js
```

Related: `mixins/openapi.*.js`, `scripts/build-openapi-metadata.js`, `scripts/openapi-export.js`, [docs/openapi/README.md](../../docs/openapi/README.md).

## Responsibilities

- `/openapi/ui` and schema endpoints when `openapi.enabled` allows it.
- Action metadata is attached from domain services via `openapi.action-metadata.mixin`.

## Gotchas

- Off / restricted in production by default — do not assume docs are public.
- After changing action params/metadata, run `npm run openapi:build` (and export if you sync externally).

## Wiki

- [openapi.service](https://github.com/StretchShop/StretchShop/wiki/openapi.service)
