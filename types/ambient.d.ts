declare module "slug" {
	function slug(input: string, opts?: unknown): string;
	export = slug;
}

declare module "mkdirp" {
	export function sync(path: string): string | undefined;
}

declare module "bysquare/pay" {
	export const PaymentOptions: Record<string, unknown>;
	export const CurrencyCode: Record<string, any>;
	export function encode(data: unknown, options?: unknown): string;
}

declare module "dompurify" {
	function createDOMPurify(window: unknown): {
		sanitize: (source: string, options?: Record<string, unknown>) => string;
	};
	export = createDOMPurify;
}
