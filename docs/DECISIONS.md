# Decision log — StretchShop backend

Non-obvious rules that shape correct changes. Prefer updating this file when a rule is discovered again in review. Wiki pages expand the “why”; this list is the agent/human checklist.

## Product model vs CMS pages

- A **product** is a sellable, stock/price entity (`orderCode`, variations, cart line). It is **not** defined by a marketing URL alone.
- A **page** is CMS content (slug, Editor.js/HTML). Homepage and info pages are pages, not products.
- Page WYSIWYG HTML lives in `data.blocks[0][lang]`. `null` means that language has no editor content; detail rendering then leaves `<!-- {{editor_WYSIWYG}} //-->` empty.
- Variations may be separate product documents sharing `variationGroupId`, or one product with `properties` — both are valid; stock tracking drives the choice (see comment block in `services/products/products.service.js`).

## Identifiers

- **`orderCode`**: customer-facing SKU / line reference (also used by page function `getProductsById`).
- **`externalId`**: external systems (accounting); not for display.
- **`slug`**: URL segment for products/pages/categories.
- Product carousels on pages resolve by `orderCode` / keyword tokens, not Mongo `_id` alone ([docs/page-functions-products-slider.md](page-functions-products-slider.md)).

## Pricing

- Visitors see default `price`. Registered users may see `priceLevels.{type}.{subtype}` via `price.levels.mixin`.
- Shop-wide discount defaults live in `resources/settings/business.json`; per-product overrides win for that SKU.
- Always enrich displayed prices with the project’s `priceByUser` / price-level helpers — do not hardcode visitor price in new list endpoints.

## Cart vs order

- **Cart** = mutable shopping bag (cookie-backed, ~30 days, independent of login).
- Product `data.requirements.inputs` may set optional `pattern` and `endpoint`. Cart `add` enforces both from the catalog definition: regex match for `pattern`, and a local endpoint POST `{ "value" }` that must return `true`.
- **Order** = checkout process + persistence; progress API validates steps and fields.
- Checkout UI is three steps: User → Delivery & Payment → Summary ([Cart & Order](https://github.com/StretchShop/StretchShop/wiki/Cart-%26-Order)).
- Guest checkout is first-class; guest order access uses cookie `order_no_verif`.

## Status strings

- `order.status` is a free-form string; canonical payment summary values and values written to the document **do not fully overlap**.
- Spelling **`expeded`** (not “expedited”) is intentional in stored data.
- Nested product / subscription payment statuses are separate constants — never reuse `order.status` values for line items.
- Reference: [services/orders/README.order-statuses.md](../services/orders/README.order-statuses.md).

## Payments and after-paid

- Stripe webhooks and admin “mark paid” converge on `orderPaymentReceived` → `invokeAfterPaidActions`.
- Override **`afterPaidActions`** for SaaS/digital provisioning; `afterPaidUserUpdates` always runs first.
- Hook failures must not fail payment/invoice persistence.
- Reference: [services/orders/README.after-paid-actions.md](../services/orders/README.after-paid-actions.md).

## Auth, roles, restrictions

- Roles in practice: visitor, user, admin, developer (philosophy). Stored `user.type` includes `user`, `admin`, `author`.
- **`superadmined` is not a role** — it flags admin impersonation.
- Admin login requires password **plus** email one-time code.
- `restrictions[]` is a path denylist enforced by the API; profile API must not accept client edits to `restrictions`. Frontend guards are UX only.
- Cookies: HttpOnly `session` / `token` / `admin_token`; readable `csrf` paired with `x-xsrf-token`.

## HTTP surface

- Only paths aliased in `resources/routes/apiV1.js` are callable (`mappingPolicy: "restrict"`).
- Stripe raw body webhook is under `/apis/v1/...`, not `/api/v1/...`.
- OpenAPI UI is off in production by default; enable deliberately.

## Folder ownership

- Delivery suppliers (e.g. Packeta) stay under `services/orders/delivery/` — private to orders.
- Payment QR / e-invoice pipelines that are pure libraries live in `modules/`.
- Shared `this`-bound behavior stays in `mixins/`; do not convert a module into a mixin only for logging.

## SSR boundary

- Anonymous locale-prefixed public paths may be server HTML; cart/account/checkout/search/editors and any request with `token` / `admin_token` stay SPA.
- Cache invalidation after content writes is a **global** wipe of `.ssr-cache` (shared navigation/listings).
- Keep BE `services/api/ssr-paths.js` and FE `src/ssr/public-path.js` in sync.
- The renderer and `.ssr-cache` store HTML **without** a CSP nonce. On send, the API creates a per-response nonce, puts `'nonce-…'` on `script-src`, and stamps that nonce on the inline `window.__SSR_STATE__` script. Do not add `'unsafe-inline'` to the default shop CSP for hydration.
- `CONTENT_SECURITY_POLICY` may replace the shop header. The API still adds this response’s nonce to `script-src` so the state script can run. `CSP_SCRIPT_SRC` only appends extra hosts or tokens to the default policy.
- The private renderer is a second process or the `stretchshop-ssr` image. It must stay off the public shop vhost. In Docker, `SSR_RENDER_URL` and `SSR_API_ORIGIN` use container DNS names, not `127.0.0.1`.
- After a renderer or client rebuild, delete `.ssr-cache`. Cached HTML can otherwise keep an old script hash or an old empty Pinia payload.
- A public path whose CMS page or catalog payload is missing falls back to the client shell. Footer links such as `/en/page/aboutus` need the matching page slug in Mongo.

## Frontend boundary

- Do not edit Vue SFCs in this repo. `public/app/` is build output from stretchshop-front-vue.
- `public/project_dictionary.json` is the translation bridge copied with the FE build.

## Subprojects / SaaS forks

- `subproject.helper` may load overrides from a sibling path (`../../…`). Protective route merge never lets a subproject remove base aliases.
- Prefer overriding methods/hooks (e.g. `afterPaidActions`) over forking entire services.

## Testing bar

- Changing logic under `services/`, `mixins/`, or `modules/` requires Jest coverage to stay ≥ 60% statements/lines globally.
- Prefer extending existing `test/unit` patterns over one-off scripts.
