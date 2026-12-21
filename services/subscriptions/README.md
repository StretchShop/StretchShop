# Subscriptions service

Recurring billing lifecycle for subscription-type products. Collection: `subscriptions`.

## Layout

```
services/subscriptions/
  subscriptions.service.js
  methods/
  mixins/
```

## Responsibilities

- Create/manage subscriptions tied to orders and users.
- Stripe (or configured) invoice payment lifecycle.
- Calls into **orders** when subscription payments complete (and orders call subscriptions) — treat the cycle as intentional.

## Statuses

Subscription **payment** statuses live in `services/orders/constants/subscription.constants.js` (or the subscriptions constants mirrored there — see order status README). They are **not** `order.status` values.

Reference: [services/orders/README.order-statuses.md](../orders/README.order-statuses.md).

## After paid

Subscription invoice success can reach `invokeAfterPaidActions` with `action: "subscription"` when the order’s remaining total is settled. Override provisioning in orders `afterPaidActions`, not by forking webhook parsers. See [services/orders/README.after-paid-actions.md](../orders/README.after-paid-actions.md).

## Wiki

- [subscriptions.service](https://github.com/StretchShop/StretchShop/wiki/subscriptions.service)
- [After paid actions](https://github.com/StretchShop/StretchShop/wiki/After-paid-actions)
