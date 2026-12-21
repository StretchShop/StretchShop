# Import-export service

Admin catalog migration. **No** Mongo collection. Mappers live in `modules/import-export`.

## Layout

```
services/import-export/
  import-export.service.js

modules/import-export/   # StretchShop JSON, Shoptet, WooCommerce mappers
```

## Responsibilities

- Orchestrate import/export jobs; call **products**, **categories**, and **pages**.
- Multipart import is accepted through the **api** gateway (`processImportExportUpload` / routed upload).

## Gotchas

- Format-specific parsing belongs in `modules/import-export`, not as new broker services.
- Large imports can thrash SSR cache if they save many content documents (global wipe on content writes).

## Wiki

- [import-export.service](https://github.com/StretchShop/StretchShop/wiki/import-export.service)
- [Import and export](https://github.com/StretchShop/StretchShop/wiki/Import-and-export)
