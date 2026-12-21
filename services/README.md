# Services

Moleculer broker services for StretchShop. Folder rules: [Code layout](https://github.com/StretchShop/StretchShop/wiki/Code-layout). Agent orientation: [AGENTS.md](../AGENTS.md).

| Service | Domain notes |
|---------|----------------|
| [api](./api/README.md) | HTTP gateway, auth, SSR HTML |
| [cart](./cart/README.md) | Session cart |
| [categories](./categories/README.md) | Category tree |
| [import-export](./import-export/README.md) | Admin catalog migration |
| [openapi](./openapi/README.md) | Swagger UI / OpenAPI JSON |
| [orders](./orders/README.md) | Checkout, payments, invoices |
| [pages](./pages/README.md) | CMS pages + `getProductsById` |
| [products](./products/README.md) | Catalog / stock / price |
| [subscriptions](./subscriptions/README.md) | Recurring billing |
| [users](./users/README.md) | Auth, profile, impersonation |
| `metrics.service.js` | Health / Prometheus (single file at this directory root) |

Runtime libraries used by services: [modules/README.md](../modules/README.md).
