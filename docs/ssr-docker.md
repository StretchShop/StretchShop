# Workbook: SSR on a containerized shop

This is the deploy checklist for Vue SSR when StretchShop already runs in Docker. The request path, cache, and CSP nonce are in [ssr.md](ssr.md). Frontend hydration is in the frontend repo at `docs/ssr.md`.

SSR stays off until `SSR_RENDER_URL` is set. The public shop origin is still the API (or the reverse proxy in front of it). The renderer is a second container on the private Docker network.

## What you are adding

```mermaid
flowchart LR
  Browser["Browser"]
  Proxy["nginx / Traefik"]
  API["API container<br/>shop HTML + /app/*"]
  SSR["ssr container<br/>:3900 private"]
  Mongo[(MongoDB)]

  Browser --> Proxy
  Proxy --> API
  API --> SSR
  SSR --> API
  API --> Mongo
```

| Piece | Public? | Role |
|-------|---------|------|
| Reverse proxy | yes | Shop URLs and `/app/*` go to the API |
| API container | yes, through the proxy | Decides SSR vs client shell, serves HTML, stamps the CSP nonce |
| `stretchshop-ssr` | no | `POST /render` for one public path |
| `.ssr-cache` | no | Cached HTML without a nonce |

Official compose layouts under `docker/` do not include the renderer yet. Add the `ssr` service yourself. Keep port `3900` unpublished.

## Before you start

- Node 22+ on the machine that runs the frontend build.
- Docker running on that machine. Local `npm run build` copies `dist/` into StretchShop `public/` and builds `stretchshop-ssr` for `linux/amd64`.
- The API image you deploy must contain that same `public/` **and** the API code that adds a per-response CSP nonce to the state script.
- Footer and info pages that the shop links to must exist in Mongo (`aboutus`, `terms-conditions`, `return-policy`, `delivery-payment`, and any other slug in navigation). A missing page returns the client shell; the browser then shows Not found if the SPA cannot load it either.
- Generate one shared secret: `openssl rand -hex 32`. Put it in the API env and the renderer env. Do not commit it.

## 1. Build the client, the API image, and the renderer image

On the frontend repo:

```bash
npm ci
npm run build
```

That production build writes `dist/` and `ssr-dist/`, copies `dist/` into StretchShop `public/`, builds `stretchshop-ssr`, and writes `stretchshop-ssr.tar.gz`. Confirm:

- StretchShop `public/index.html` contains `<!--ssr-outlet-->`, `<!--ssr-state-->`, and `/app/<hash>.js`
- `ssr-dist/` is **not** copied into StretchShop `public/`
- `docker image inspect stretchshop-ssr` succeeds

Then build the API image from the StretchShop checkout that now has the new `public/`:

```bash
docker build -t stretchshop:local .
```

Tag and push the API image the way you already deploy the shop. Keep `stretchshop-ssr` private: load it on the server with `docker load`, or copy `stretchshop-ssr.tar.gz` and load that. Do not push the renderer image to a public registry.

If the build machine and the server are different hosts:

```bash
# on the server
docker load < stretchshop-ssr.tar.gz
docker image inspect stretchshop-ssr
```

Rebuild both images from the same `npm run build`. A new `/app/<hash>.js` in the API image with an old renderer image injects the previous script URL.

## 2. Add the renderer to compose

Use the compose service name and the port the API actually listens on inside the network.

| Layout | API service name | Typical `PORT` |
|--------|------------------|----------------|
| `docker/mono/` | `stretchshop` | `3000` |
| `docker/micro/`, `docker/mixed/` | `api` | `3000` |

If your stack sets a different `PORT` (for example `3100`), use that port in `SSR_API_ORIGIN`.

Monolith example (`docker/mono/`):

```yaml
  stretchshop:
    environment:
      PORT: 3000
      SSR_RENDER_URL: http://ssr:3900/render
      SSR_RENDER_SECRET: ${SSR_RENDER_SECRET}
      SSR_CACHE_DIR: /app/.ssr-cache
    volumes:
      - ./.ssr-cache:/app/.ssr-cache

  ssr:
    image: stretchshop-ssr
    restart: unless-stopped
    environment:
      SSR_API_ORIGIN: http://stretchshop:3000
      SSR_RENDER_SECRET: ${SSR_RENDER_SECRET}
      SSR_HOST: 0.0.0.0
      PORT: 3900
    networks:
      - internal
    # do not publish 3900
```

Micro or mixed example (`docker/micro/` or `docker/mixed/`):

```yaml
  api:
    environment:
      PORT: 3000
      SSR_RENDER_URL: http://ssr:3900/render
      SSR_RENDER_SECRET: ${SSR_RENDER_SECRET}
      SSR_CACHE_DIR: /app/.ssr-cache
    volumes:
      - ./.ssr-cache:/app/.ssr-cache

  ssr:
    image: stretchshop-ssr
    restart: unless-stopped
    environment:
      SSR_API_ORIGIN: http://api:3000
      SSR_RENDER_SECRET: ${SSR_RENDER_SECRET}
      SSR_HOST: 0.0.0.0
      PORT: 3900
    networks:
      - internal
```

Put `SSR_RENDER_SECRET` in the env file the API already uses, or export it for compose. The renderer does not need Mongo, Redis, or JWT secrets.

Rules for the addresses:

- `SSR_RENDER_URL` is the renderer **service name**, not `127.0.0.1`. Inside the API container, localhost is the API itself.
- `SSR_API_ORIGIN` is the API **service name and container port**, not the public shop URL and not Traefik’s host port unless that is also the container port.
- Both containers must share the private network (`internal` in the official stacks).

Mount `SSR_CACHE_DIR` on a volume the API can write and delete. Recreating the API container without that mount throws the cache away, which is safe; leaving an old cache after a rebuild is not.

## 3. Leave CSP on the default nonce policy

The shop default `Content-Security-Policy` already allows `'self'` and a per-response `'nonce-…'` on `script-src`. The API stamps that nonce on `<script nonce="…">window.__SSR_STATE__`.

Leave `CONTENT_SECURITY_POLICY` unset unless you have a custom header. A custom header still receives this response’s nonce on `script-src`. `CSP_SCRIPT_SRC` is for extra hosts, not for the Vite filename and not for `'unsafe-inline'`.

## 4. Proxy only the shop origin

The public vhost (nginx, Caddy, or Traefik) must send extension-less shop URLs to the API so `serveStorefrontHtml` runs. `/app/*` is static from the API `public/` tree. Do not add a public route to the `ssr` container.

If nginx sits in front of Traefik, nginx still talks only to Traefik or the API. The renderer stays on the Docker network.

## 5. Start, then clear the cache

```bash
docker compose up -d
docker compose ps
```

The `ssr` service should be running and should not list a host port for `3900`.

Delete cached HTML after every renderer or client rebuild, and after the first time you turn SSR on:

```bash
# from the compose directory, if you mounted ./.ssr-cache
rm -rf .ssr-cache
docker compose exec stretchshop rm -rf /app/.ssr-cache
# micro / mixed: replace stretchshop with api
```

An old cache file can keep a previous `/app/<hash>.js` or an empty Pinia payload even after the new images are running.

## 6. Check from inside the network

Call the renderer from the API container. Replace the service name and secret.

```bash
docker compose exec stretchshop wget -qO- \
  --header="Authorization: Bearer $SSR_RENDER_SECRET" \
  --header="content-type: application/json" \
  --post-data='{"path":"/en"}' \
  http://ssr:3900/render | head
```

`wget` in Alpine may need `--header` twice as above. A public page returns HTML with `#app` filled and `window.__SSR_STATE__`. `/en/cart` should be refused (the shop then sends the client shell).

From a private browser window on the public shop URL:

1. Open `/en`. View source: `#app` contains the home page, and the state script is `<script nonce="…">window.__SSR_STATE__`.
2. The `Content-Security-Policy` response header has the same `'nonce-…'` on `script-src`.
3. In the console, `window.__SSR_STATE__` is that object. `pinia.core.coredata` and `pinia.routePayload` are filled.
4. Open `/en/page/info`, `/en/products`, a category, and a product. Each anonymous load is server HTML with full state. Later pages must not serialize empty `coredata`.
5. `/en/cart` is the empty client shell.
6. The same `/en` with a `token` cookie is the empty client shell.
7. Save a CMS page. The next anonymous load shows the new body.

View-source showing `__SSR_STATE__` only proves the HTML arrived. Hydration also needs the browser to execute that script, which is why the nonce on the tag and on `script-src` must match.

## 7. Turn SSR off

Unset `SSR_RENDER_URL` and recreate the API container. Every document becomes `public/index.html` again. You can leave the `ssr` container stopped.

## Troubleshooting

| What you see | What to check |
|--------------|----------------|
| Every URL is the empty SPA shell | `SSR_RENDER_URL` on the API container; `ssr` is up; secret matches |
| API log `ssr render request failed` | URL uses the compose service name; both containers are on `internal` |
| Renderer cannot load core data | `SSR_API_ORIGIN` is `http://<api-service>:<container-port>` |
| Source has the page, console has no `__SSR_STATE__` | API image is too old to stamp the nonce, or a custom CSP dropped `script-src` |
| First page hydrates, later pages refetch everything | Renderer image is older than the Pinia store write-back; rebuild `stretchshop-ssr` and delete `.ssr-cache` |
| HTML references a missing `/app/*.js` | API `public/` and the renderer image are not from the same `npm run build` |
| `/en/page/aboutus` is the client shell or Not found | That page slug is missing in this Mongo database |
| New content stays old | Cache volume was not wiped, or the API cannot delete `SSR_CACHE_DIR` |
