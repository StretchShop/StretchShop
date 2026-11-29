# Page functions: Products slider (`getProductsById`)

CMS page HTML may embed product carousels via placeholders. The Vue admin **Products slider** Editor.js block writes these placeholders; the API resolves them when serving page detail (including the homepage).

## Placeholder format

```text
{{{getProductsById(CODE1;CODE2;latest-5)}}}
```

- Only **`getProductsById`** is allowlisted (`PAGE_FUNCTION_ALLOWLIST` in `services/pages/methods/helpers.methods.js`).
- Multiple placeholders on one page are supported; each call appends one entry to `result.data.functions[]`.
- Params are semicolon-separated.

Editors normally insert these via the frontend **Products slider** block, which stores:

```html
<div data-ejs-type="productsSlider">{{{getProductsById(...)}}}</div>
```

## Resolution (`getProductsById`)

Implemented in `services/pages/methods/core.methods.js`.

Each param is either:

| Token | Query |
|-------|--------|
| Exact `orderCode` | `orderCode: { $in: [...] }` |
| `latest-N` | Active products, sort `-dates.dateCreated`, limit N |
| `bestsellers-N` | Active products, sort `-data.stats.orderedNum`, limit N |
| `{tag}-N` | Active products with `data.tags` containing that tag, sort `-dates.dateCreated`, limit N |

- **N** is clamped to **1…12** (`MAXIMUM_KEYWORD_COUNT`). Invalid N or non-matching tokens are treated as exact order codes.
- Keyword pattern: `/^([a-z][a-z0-9]*)-(\d+)$/i`.
- Special keywords (not tags): `latest`, `bestsellers`. Any other keyword queries `data.tags`.
- Results are merged in token order and deduped by product `_id`, then enriched with `priceByUser` and `categoriesData`.

Indexes (created on products service start): `data.stats.orderedNum`, `data.tags`.

## Bestsellers counter

`data.stats.orderedNum` is incremented from `orderAfterAcceptedActions` via `products.incrementOrderedStats` (per order line amount). Without accepted orders, bestsellers rankings stay empty/low.

## Frontend companion docs

Admin usage of the Editor.js block: [stretchshop-front-vue `docs/editorjs-products-slider.md`](https://github.com/StretchShop/stretchshop-front-vue/blob/master/docs/editorjs-products-slider.md) (private frontend repo).

Wiki overview: [Products slider](https://github.com/StretchShop/StretchShop/wiki/Products-slider).
