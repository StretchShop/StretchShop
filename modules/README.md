# Modules — runtime libraries

Libraries the running API **imports**. The broker does **not** load these as services (no `*.service.js`, no actions of their own).

| Module | Typical caller | Role |
|--------|----------------|------|
| `modules/payments` | orders | Bank-transfer QR (PAY by square / EPC SEPA) |
| `modules/einvoice` | orders | EN 16931 / Peppol BIS Billing XML (+ optional submit) |
| `modules/import-export` | import-export service | Catalog format mappers |

## Rules

- Pass a logger in when needed — do not turn a module into a mixin only for `this.logger`.
- Service-private integrations (e.g. Packeta) stay under `services/orders/delivery/`, not here.
- Covered by `npm run lint` and Jest coverage with `services/` and `mixins/`.

See [Code layout](https://github.com/StretchShop/StretchShop/wiki/Code-layout).
