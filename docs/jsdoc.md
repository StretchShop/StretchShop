# JSDoc and checkJs

StretchShop stays on JavaScript CommonJS. TypeScript is a **dev-only checker** (`npm run typecheck`). Production still runs `.js` files with `moleculer-runner`.

## Check a file

Add this as the **first line of the file**, before `"use strict";`. TypeScript only honors `@ts-check` in the leading comment block:

```js
// @ts-check
"use strict";
```

`tsconfig.json` keeps `checkJs` off globally. Only files with `// @ts-check` are type-checked. CI runs `npm run typecheck`.

## JSDoc conventions

- Prefer named types over `{Object}` and `{*}`.
- Shared shapes live in [`types/domain.d.ts`](../types/domain.d.ts) and [`types/moleculer.d.ts`](../types/moleculer.d.ts).
- Moleculer methods and mixin functions should declare `@this`:

```js
/**
 * Reject unless ctx.meta.user.type is admin.
 * @this {import("moleculer").Service}
 * @param {import("../types/domain").StretchShopContext} ctx
 * @returns {Promise<never>|null}
 */
```

- Service schemas can use:

```js
/** @type {import("moleculer").ServiceSchema} */
module.exports = {
	name: "products",
};
```

- Keep tabs, double quotes, and semicolons.
- Client failures still use `MoleculerClientError`.

## Cron `onTick`

`@stretchshop/moleculer-cron` types `onTick` as `this: Context`. StretchShop cron handlers use service `this` (`this.logger`, `this.actions`). Annotate those handlers with `@this {import("moleculer").Service}`.

## Commands

```bash
npm run typecheck
npm run lint
npm test
```
