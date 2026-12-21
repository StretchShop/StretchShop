# Orders service

Checkout, payments, invoices, delivery integrations, guest order access. Collection: `orders`.

## Layout

```
services/orders/
  orders.service.js
  methods/            # payment, subscription hooks, …
  mixins/             # Stripe, webhooks, actions
  models/
  constants/          # order / related status lists
  delivery/           # Packeta and other suppliers (service-private)
  README.order-statuses.md
  README.after-paid-actions.md
```

## Domain notes (read these)

| Doc | Topic |
|-----|--------|
| [README.order-statuses.md](./README.order-statuses.md) | `order.status` vs product/subscription status lists (`expeded`, `cart`, …) |
| [README.after-paid-actions.md](./README.after-paid-actions.md) | Unified post-payment hook; override `afterPaidActions` |

## Responsibilities

- Checkout progress (validate steps/fields), persist order from cart.
- Stripe Payment Element / webhooks; admin mark paid.
- Bank-transfer QR (`modules/payments`), PDF invoice (`pdfprint.mixin`), optional e-invoice (`modules/einvoice`).
- Packeta pickup / labels under `delivery/`.
- Guest JWT / cookie `order_no_verif`.

## Gotchas

- Status string sets **do not** fully overlap — never invent synonyms (`expedited` ≠ stored `expeded`).
- Webhook path is on the **api** gateway under `/apis/v1/...`.
- Subscriptions ↔ orders call each other during billing (cycle in architecture diagram).
- Delivery code stays here, not under `modules/`, unless it becomes a reusable pure library.

## Wiki

- [orders.service](https://github.com/StretchShop/StretchShop/wiki/orders.service)
- [Order code flow](https://github.com/StretchShop/StretchShop/wiki/Order-code-flow)
- [After paid actions](https://github.com/StretchShop/StretchShop/wiki/After-paid-actions)
- [Bank transfer](https://github.com/StretchShop/StretchShop/wiki/Bank-transfer)
- [E-invoice](https://github.com/StretchShop/StretchShop/wiki/E-invoice)
- [Packeta](https://github.com/StretchShop/StretchShop/wiki/Packeta)
