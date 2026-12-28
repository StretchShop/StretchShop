# Cart service

Session shopping cart for visitors and users. Collection: `cart`.

## Layout

```
services/cart/
  cart.service.js
  methods/
  mixins/           # shop + admin actions
```

## Behavior

- Cart cookie is a **random 32-byte hex** id (signed, HttpOnly) — not derived from IP/time.
- Independent of login; cookie keeps items ~**30 days**. Unused carts cleaned after ~1 month.
- A cart already bound to a user is returned only to that user; others get a new empty cart.
- `add` validates against **products** (current pricing / availability).
- If a product input defines optional `pattern` or `endpoint`, `add` checks the submitted value on the server. `pattern` is compiled from the catalog (the shopper value is only tested, never used as regex source). `endpoint` must be a local `/api/v1/...` path; the cart POSTs `{ "value": "<shopper value>" }` and accepts the line only when the response is `true`.

## Key actions

| Action | Role |
|--------|------|
| `me` | Current cart (creates if missing) |
| `add` | Add/update line (`itemId`, `amount`, optional `requirements`) |
| `delete` | Remove line or clear |
| `cleanCarts` | Maintenance |

## Gotchas

- Cart is not an order. Checkout creates/updates an **order** and later clears or detaches cart on acceptance paths.
- Do not put payment or invoice logic here — that belongs in **orders**.

## Wiki

- [cart.service](https://github.com/StretchShop/StretchShop/wiki/cart.service)
- [Cart & Order](https://github.com/StretchShop/StretchShop/wiki/Cart-%26-Order)
