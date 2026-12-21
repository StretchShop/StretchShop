# Categories service

Category tree for products and pages (filters, CMS links, listing URLs). Collection: `categories`.

## Layout

```
services/categories/
  categories.service.js
  methods/
  mixins/
```

## Responsibilities

- CRUD and tree/list queries used by catalog and CMS.
- Slugs appear on product `categories[]` and page category paths — keep slug renames consistent across collections when changing URLs.
- Interacts with **products** and **pages** (and is called from them).

## Gotchas

- Category URLs are part of the public SSR allow-list patterns; changing path shapes may require FE router + `ssr-paths` updates.
- Admin edits should participate in SSR cache invalidation like other content writes.

## Wiki

- [categories.service](https://github.com/StretchShop/StretchShop/wiki/categories.service)
