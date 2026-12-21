# Products service

Sellable catalog items (physical, digital, subscription types, etc.). Collection: `products`.

## Layout

```
services/products/
  products.service.js
  methods/          # core + helpers
  mixins/           # query + mutation actions
```

`DbService("products")` is last in the mixins list.

## Model essentials

| Field | Meaning |
|-------|---------|
| `orderCode` | Customer-facing SKU / line reference |
| `externalId` | External systems (accounting); not for display |
| `variationGroupId` | Groups color/size variants as related products |
| `slug` | URL segment |
| `type` / `subtype` | e.g. product vs subscription; physical vs digital |
| `price` / `tax` / `priceLevels` | Visitor default + tier prices |
| `properties` | Display attributes (color, size, …) |
| `data` | Custom / non-display payload (assets, tags, stats, …) |
| `categories` | Category **slugs** |
| `stockAmount` / expected* | Inventory signals |
| `activity` | Optional visibility window (admins still see) |

Products are a **price/stock model**, not “a page defined by URL”. See the comment block at the top of `products.service.js` and [docs/DECISIONS.md](../../docs/DECISIONS.md).

## Related behavior

- Price tiers: `mixins/price.levels.mixin.js` + [Price levels](https://github.com/StretchShop/StretchShop/wiki/PriceLevels).
- Bestsellers: `data.stats.orderedNum` incremented from accepted orders; used by page function `bestsellers-N`.
- Indexes on start include `data.stats.orderedNum` and `data.tags`.
- Page carousels resolve products by `orderCode` / keywords via pages service ([docs/page-functions-products-slider.md](../../docs/page-functions-products-slider.md)).

## Wiki

- [products.service](https://github.com/StretchShop/StretchShop/wiki/products.service)
