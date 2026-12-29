# Serving Vue SSR pages

Anonymous public pages can be served as HTML that the Vue app hydrates. StretchShop decides that per request, caches the document, and asks the renderer in [stretchshop-front-vue](https://github.com/StretchShop/stretchshop-front-vue) to fill a miss. The Vue render, the hydration boot, and the production build are documented in that repo at `docs/ssr.md`.

Cart, account, checkout, search, and editors stay a client-side app. So does any request that already sends a `token` or `admin_token` cookie. Anonymous `session` / `cart` / `csrf` cookies do not skip SSR.

Until `SSR_RENDER_URL` is set, every document is `public/index.html` and the browser renders the page itself.

For a shop that already runs in Docker, use the workbook in [ssr-docker.md](ssr-docker.md).

## Request path

```mermaid
sequenceDiagram
  participant Browser
  participant Shop as StretchShop
  participant Cache as .ssr-cache
  participant Renderer as Vue SSR :3900
  participant API as This API

  Browser->>Shop: GET /en/page/info
  Shop->>Shop: anonymous and public path
  Shop->>Cache: read SHA-256 of the path
  alt cache hit
    Cache-->>Shop: HTML with __SSR_STATE__
  else cache miss
    Shop->>Renderer: POST /render { path }
    Renderer->>API: coredata and page payload
    Renderer-->>Shop: index shell plus rendered app and state
    Shop->>Cache: write HTML
  end
  Shop-->>Browser: document
  Note over Browser: restore Pinia and hydrate #app
```

1. `services/api/api.service.js` stores the original path on the request (`__stretchshopPath`), then the history fallback rewrites extension-less URLs to `/index.html`.
2. Middleware after that rewrite calls `serveStorefrontHtml` (`services/api/ssr-html.js`). Aliases alone cannot do this: moleculer resolves them against the original URL (`/en`) before the rewrite, so a `/index.html` alias never runs for public pages.
3. Only locale-prefixed public paths are rendered (`/en`, `/en/page/…`, …). Bare `/` is not in that list, so it stays the client shell (or the SPA redirects to `/en`).
4. Server HTML is used when the URL has no query string, the cookie header has no login cookie, and `isPublicSsrPath` matches (`services/api/ssr-paths.js`).
5. `services/api/ssr-cache.js` reads `.ssr-cache/<sha256>.html`. Files older than `SSR_CACHE_TTL_MS` (default one hour) are removed. Files without `__SSR_STATE__` are ignored.
6. On a miss, the API `POST`s `{ "path": "/en/page/info" }` to `SSR_RENDER_URL` with `Authorization: Bearer <SSR_RENDER_SECRET>` when a secret is set. The wait is `SSR_RENDER_TIMEOUT_MS` (default 15 seconds).
7. A body that contains `id="app"` and `__SSR_STATE__` is stored without a nonce. When the document is sent, the API adds this response's CSP nonce to `script-src` and to the state script, then returns it with `Cache-Control: private, no-cache` and `Vary: Cookie`.
8. Any other outcome sends `public/index.html`. The visitor still gets the shop. A missing CMS page or empty route payload is one of those outcomes: the renderer answers 204 and the shop sends the client shell.

The same allow-list lives in the frontend as `src/ssr/public-path.js`. Change both files together.

| Served from cache or the renderer | Client shell |
|-----------------------------------|--------------|
| `/en` | `/` |
| `/en/products`, `/en/services` | `/en/cart`, `/en/login`, `/en/user` |
| `/en/products/books`, `/en/pages/news` | paths ending in `/edit` |
| `/en/products/books/product/bookmark/abc` | any path with `?` |
| `/en/page/info`, `/en/pages/news/page/hello` | a request with `token` or `admin_token` |

## Cache invalidation

Page, product, and category saves and deletes set `ctx.meta.afterCallAction` to `{ type: "render", ... }`. After the route handler writes the response, `resources/routes/apiV1.js` calls `afterCallAction`, and `services/api/methods/core.methods.js` deletes the whole cache directory.

The wipe is global because the hook carries the API URL, and navigation and listings are shared across public pages. The next anonymous request renders that URL again.

## Production

The renderer is a second process. It is not inside this repo and it must not be published on the shop vhost. It reads its own `dist/index.html` as a template and returns HTML only. The browser then loads `/app/*` from this app's `public/`.

### 1. Build and publish the client

In `stretchshop-front-vue`:

```bash
npm ci
npm run build
```

`postbuild` copies `dist/` into this repo's `public/` and builds the private `stretchshop-ssr` image for `linux/amd64` from that same `dist/` and `ssr-dist/`. It also writes `stretchshop-ssr.tar.gz`. Docker must be running. Confirm `public/index.html` still contains `<!--ssr-outlet-->`, `<!--ssr-state-->`, and a `/app/<hash>.js` script. `ssr-dist/` stays in the frontend checkout. That is what `npm run ssr` imports.

Rebuild the client and the server bundle in one `npm run build`. The template and the bundle have to match, and `public/app/` has to be that same client build. Then rebuild this API image so the deployed `public/` matches the renderer.

### 2. Run the renderer where the API can reach it

The renderer lives in [stretchshop-front-vue](https://github.com/StretchShop/stretchshop-front-vue). On a host checkout:

```bash
export SSR_API_ORIGIN=http://127.0.0.1:3000
export SSR_RENDER_SECRET='replace-with-a-long-random-string'
export SSR_HOST=127.0.0.1
export PORT=3900
npm run ssr
```

Or run the private `stretchshop-ssr` image on a Docker network (`SSR_HOST` defaults to `0.0.0.0` in the image). That image is part of the paid frontend distribution — keep it private; it contains the compiled Vue app. Local `npm run build` in the frontend repo copies `dist/` here and builds the image from that `dist/index.html` and `ssr-dist/`. The image does not compile the Vue app again.

```bash
# in stretchshop-front-vue
npm run build
docker run --rm --name stretchshop-ssr --network stretchshop \
  -e SSR_API_ORIGIN=http://stretchshop:3000 \
  -e SSR_RENDER_SECRET='replace-with-a-long-random-string' \
  stretchshop-ssr
```

Keep the renderer off the public vhost. Run it under the same process manager or compose stack as the API and restart it on boot. Renders are serialized inside one process. Several renderer processes can sit behind one URL; each has its own memory.

```bash
curl -sS -o /dev/null -D - \
  -H "Authorization: Bearer $SSR_RENDER_SECRET" \
  -H 'content-type: application/json' \
  -d '{"path":"/en"}' \
  http://127.0.0.1:3900/render
```

`200` is a rendered home page. `204` means the renderer refused the path and the shop will send the client shell. `401` means the secret does not match.

### 3. Turn it on in this API

From `.env.example`:

```bash
SSR_RENDER_URL=http://127.0.0.1:3900/render
SSR_RENDER_SECRET='the-same-secret'
SSR_RENDER_TIMEOUT_MS=15000
# SSR_CACHE_DIR=
# SSR_CACHE_TTL_MS=3600000
```

| Variable | Default | Purpose |
|----------|---------|---------|
| `SSR_RENDER_URL` | unset, SSR off | Renderer endpoint |
| `SSR_RENDER_SECRET` | empty | Bearer token sent on each render |
| `SSR_RENDER_TIMEOUT_MS` | `15000` | Then send `index.html` |
| `SSR_CACHE_DIR` | `<cwd>/.ssr-cache` | HTML files. Gitignored |
| `SSR_CACHE_TTL_MS` | `3600000` | Max age before a file is rendered again |

Set `SSR_CACHE_DIR` when the process cwd is not the repo root. Every worker that serves HTML, and the worker that handles content saves, has to see this directory. On more than one machine, use a shared filesystem. Deleting the directory on one host leaves the other host's files in place.

Restart the API after changing these. In Docker, `SSR_RENDER_URL` must be an address the API container can open, and `SSR_API_ORIGIN` on the renderer must be an address that reaches this API. Use compose service names, not `127.0.0.1`. The container checklist is [ssr-docker.md](ssr-docker.md).

Leave `CONTENT_SECURITY_POLICY` unset to keep the default shop policy. The API adds a per-response nonce to `script-src` and to the state script. A custom policy still receives that nonce on `script-src`. `CSP_SCRIPT_SRC` appends extra sources. Do not add `'unsafe-inline'` for hydration.

### 4. Proxy

Send shop URLs without a file extension to this Node process so `serveStorefrontHtml` runs. Serve `/app/*` from `public/` as static files. Do not route the public site at the renderer.

### 5. Check

In a private window, open `/en` or `/en/page/info`.

- The source of `#app` contains the page, and the source contains `<script nonce="…">window.__SSR_STATE__`.
- The `Content-Security-Policy` header includes the same `'nonce-…'` on `script-src`.
- In the console, `window.__SSR_STATE__` is the object from that script. `pinia.core.coredata` and `pinia.routePayload` stay filled on the next public URL as well.
- The same URL with a `token` cookie is the empty shell.
- `/en/cart` is the empty shell.
- After you save a page, product, or category, the next anonymous load shows the new content. The API log includes `afterCallAction` with `type: "render"`.
- After a renderer or client rebuild, delete `.ssr-cache` before you trust a cached document.

If the renderer is down, slow, or returns 204, the response is still `index.html` and the browser fetches the page itself.

## Code

| File | Role |
|------|------|
| `services/api/ssr-html.js` | Cache, renderer, or client shell; stamps the CSP nonce on send |
| `services/api/ssr-cache.js` | Files on disk and the HTTP call |
| `services/api/ssr-paths.js` | Public paths and login cookies |
| `services/api/api.service.js` | History fallback hands off to the helper |
| `services/api/methods/core.methods.js` | `type: "render"` deletes the cache |
| `resources/routes/apiV1.js` | Calls `afterCallAction` after a mapped route |
| `mixins/security.headers.js` | Per-response CSP nonce |

Tests: `npm test -- test/unit/services/ssr-cache.spec.js test/unit/services/ssr-html.spec.js`.

## Troubleshooting

| What you see | What to check |
|--------------|----------------|
| Source is always the empty `#app` | `SSR_RENDER_URL`, then the renderer process |
| API log `ssr render request failed` | Secret, timeout, and whether `127.0.0.1:3900` is reachable from this process |
| Renderer `ECONNREFUSED` | `SSR_API_ORIGIN` from the renderer |
| New content stays old for up to an hour | The mutation did not set `type: "render"`, or this process cannot delete `SSR_CACHE_DIR` |
| HTML references a missing `/app/*.js` | `public/` is not the `dist/` from the same `npm run build` as `ssr-dist/` |
| Page HTML is rendered, but the browser ignores `__SSR_STATE__` | The state script needs the same nonce as `script-src`. View-source can show the object even when CSP blocked the script. Restart the API after this change. A custom `CONTENT_SECURITY_POLICY` still receives that nonce on `script-src` |
| First public page hydrates, later pages have empty Pinia and refetch | The renderer image is older than the frontend Pinia store write-back. Rebuild `stretchshop-ssr` and delete `.ssr-cache` |
| A footer URL such as `/en/page/aboutus` is the client shell | That page slug is missing in this database |
| Docker API cannot reach the renderer | `SSR_RENDER_URL` uses the compose service name. See [ssr-docker.md](ssr-docker.md) |
