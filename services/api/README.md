# API service (gateway)

HTTP entry for StretchShop. Built on `moleculer-web`. No Mongo collection.

## Layout

```
services/api/
  api.service.js
  ssr-html.js      # serve cached HTML, call renderer, or client shell
  ssr-cache.js
  ssr-paths.js     # public SSR allow-list + login cookies that skip SSR
  methods/
    core.methods.js    # auth, cookies, uploads, SSR cache wipe
    helpers.methods.js
    settings.methods.js
```

## Responsibilities

- Mount `/api/v1` from `resources/routes/apiV1.js` (`mappingPolicy: "restrict"`).
- JWT / cookie auth, CSRF (`session` + readable `csrf` / `x-xsrf-token`).
- Enforce `user.restrictions` path denylist.
- Static SPA from `public/` + optional SSR via `SSR_RENDER_URL` ([docs/ssr.md](../../docs/ssr.md)).
- Security headers (`mixins/security.headers.js`).
- Global search / coredata-related gateway helpers as routed.

## Gotchas

- Stripe raw webhook: **`/apis/v1/order/payment/webhook-raw`** (not `api`).
- SSR path allow-list must match FE `src/ssr/public-path.js`.
- Content saves set `ctx.meta.afterCallAction`; route after-hooks wipe **all** of `.ssr-cache`.
- SSR cache stores HTML without a nonce. `serveStorefrontHtml` stamps `res.cspNonce` on the state script when it sends the document.
- Impersonation may set both `token` and `admin_token` in one response.

## Wiki

- [api.service](https://github.com/StretchShop/StretchShop/wiki/api.service)
- [API](https://github.com/StretchShop/StretchShop/wiki/API)
- [Server rendering](https://github.com/StretchShop/StretchShop/wiki/Server-rendering)
- [SSR on Docker](https://github.com/StretchShop/StretchShop/wiki/SSR-on-Docker)
- [Route restrictions](https://github.com/StretchShop/StretchShop/wiki/Route-restrictions)
