# Pages service

CMS pages (homepage, info, category-tied content). Collection: `pages`.

## Layout

```
services/pages/
  pages.service.js
  methods/          # core (incl. getProductsById), helpers
  mixins/           # list + content actions
```

## Model essentials

| Field | Meaning |
|-------|---------|
| `slug` | URL id (`info`, `homepage`, …) |
| `name` | Multilingual title |
| `data.blocks` / HTML | WYSIWYG content per language; `null` means that language has no editor HTML |
| `categories` | Parent category slug paths |
| `type` / `subtype` | Template selection |

Templates resolve under `resources/pages/` (group folders, `{name}-{lang}.html`, fallbacks). Homepage slug uses subtype `homepage`.

## Content pipeline

1. The Vue admin Editor.js UI saves HTML, or `null` for empty content, to `data.blocks[0][lang]`.
2. Page detail loads the subtype template and replaces `<!-- {{editor_WYSIWYG}} //-->` with that language HTML inside `<div data-editable data-name="content">`. A `null` or empty value leaves the slot empty.
3. The shop renders the returned `body`. Homepage slug `homepage` still shows template HTML when the WYSIWYG slot is empty.

Frontend editor and render notes: stretchshop-front-vue `src/components/pages/README.md`.

## Page functions

Only **`getProductsById`** is allowlisted in page HTML placeholders:

```text
{{{getProductsById(CODE1;latest-5;bestsellers-3;tag-4)}}}
```

Other `{{{…}}}` names are ignored (no settings/secrets leakage). Full token rules: [docs/page-functions-products-slider.md](../../docs/page-functions-products-slider.md).

## Gotchas

- Pages ≠ products. Linking catalog into CMS goes through placeholders / categories, not by treating a product as a page document.
- Saves should trigger SSR cache invalidation via gateway after-call hooks.

## Wiki

- [pages.service](https://github.com/StretchShop/StretchShop/wiki/pages.service)
- [Products slider](https://github.com/StretchShop/StretchShop/wiki/Products-slider)
