# StretchShop backend documentation

Deep guides live in the **[GitHub wiki](https://github.com/StretchShop/StretchShop/wiki)**. This folder holds in-repo references that travel with the code.

## In this repository

| Document | Contents |
|----------|----------|
| [../AGENTS.md](../AGENTS.md) | Orientation for humans and coding agents |
| [DECISIONS.md](DECISIONS.md) | Non-obvious rules (decision log) |
| [../README.md](../README.md) | Project intro, quick start |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Setup, tests, pull requests |
| [../SECURITY.md](../SECURITY.md) | Vulnerability reporting |
| [../CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community standards |
| [openapi/README.md](openapi/README.md) | Runtime Swagger UI, OpenAPI build/export |
| [../services/orders/README.md](../services/orders/README.md) | Orders domain index (+ status / after-paid docs) |
| [../services/orders/README.order-statuses.md](../services/orders/README.order-statuses.md) | `order.status` vs payment/product/subscription statuses |
| [../services/orders/README.after-paid-actions.md](../services/orders/README.after-paid-actions.md) | Unified `afterPaidActions` hook after payment (products + subscriptions) |
| [ssr.md](ssr.md) | Cached Vue SSR HTML for anonymous public pages |
| [ssr-docker.md](ssr-docker.md) | Workbook: turn on SSR for a containerized shop |
| [page-functions-products-slider.md](page-functions-products-slider.md) | Page placeholders `{{{getProductsById(...)}}}` — tokens, tags, bestsellers |
| [../resources/settings/README.md](../resources/settings/README.md) | Pointers to business / orders / locals JSON |
| `../services/*/README.md` | Per-domain notes (api, products, pages, cart, …) |

## Wiki map

Start at [Home](https://github.com/StretchShop/StretchShop/wiki/Home). The pages contributors use most:

- [Contributing](https://github.com/StretchShop/StretchShop/wiki/Contributing)
- [Installation](https://github.com/StretchShop/StretchShop/wiki/Installation)
- [Architecture](https://github.com/StretchShop/StretchShop/wiki/Architecture)
- [Code layout](https://github.com/StretchShop/StretchShop/wiki/Code-layout) — `services`, `modules`, `scripts`, `mixins`
- [Environment setup](https://github.com/StretchShop/StretchShop/wiki/Environment-setup)
- [Automated testing](https://github.com/StretchShop/StretchShop/wiki/Automated-testing)
- [API](https://github.com/StretchShop/StretchShop/wiki/API)
- [After paid actions](https://github.com/StretchShop/StretchShop/wiki/After-paid-actions)
- [Products slider](https://github.com/StretchShop/StretchShop/wiki/Products-slider) — Editor.js page carousels / `getProductsById`
- [Security](https://github.com/StretchShop/StretchShop/wiki/Security)
- [Server rendering](https://github.com/StretchShop/StretchShop/wiki/Server-rendering)
- [SSR on Docker](https://github.com/StretchShop/StretchShop/wiki/SSR-on-Docker)
