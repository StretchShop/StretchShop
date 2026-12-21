# Users service

Registration, login (incl. admin MFA email code), profile, translations payload, impersonation. Collection: `users`.

## Layout

```
services/users/
  users.service.js
  methods/
  mixins/
```

## Roles and fields

| Concept | Notes |
|---------|--------|
| `type` | `user`, `admin`, `author` (data model) |
| `subtype` | Used with price levels (`user.partner`, …) |
| `restrictions[]` | API path denylist — **not** writable via profile API |
| `superadmined` | Impersonation flag, not a role |

Philosophy roles (visitor / user / admin / developer): [4 Roles](https://github.com/StretchShop/StretchShop/wiki/4-Roles).

## Responsibilities

- Auth credentials, profile, addresses.
- Admin **login-as** / restore (pairs with api cookies `token` + `admin_token`).
- Content dependencies after paid products (`addContentDependencies` used from orders after-paid path).
- Email via `email.mixin`.

## Gotchas

- Admin sign-in needs password **and** one-time email code.
- Frontend may hide restricted nav, but **API denylist is authoritative**.
- Do not expose or accept `restrictions` from normal profile update payloads.

## Wiki

- [users.service](https://github.com/StretchShop/StretchShop/wiki/users.service)
- [Admin impersonation](https://github.com/StretchShop/StretchShop/wiki/Admin-impersonation)
- [Route restrictions](https://github.com/StretchShop/StretchShop/wiki/Route-restrictions)
- [Security](https://github.com/StretchShop/StretchShop/wiki/Security)
