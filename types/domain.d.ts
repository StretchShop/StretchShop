/**
 * Shared StretchShop domain shapes for JSDoc.
 * Runtime values stay plain JavaScript objects.
 */

export type StretchShopUserType = "user" | "admin" | "author" | string;

export interface StretchShopSessionUser {
	_id?: string;
	type?: StretchShopUserType;
	email?: string;
	username?: string;
	superadmined?: boolean;
	restrictions?: string[];
	data?: Record<string, any>;
	settings?: {
		language?: string | Record<string, any>;
		currency?: string | Record<string, any>;
		[key: string]: any;
	};
	[key: string]: any;
}

export interface StretchShopProduct {
	_id?: string;
	externalId?: string;
	orderCode?: string;
	variationGroupId?: string;
	slug?: string;
	type?: string;
	subtype?: string;
	name?: Record<string, string> | string;
	price?: number;
	tax?: number;
	priceLevels?: Record<string, unknown>;
	stockAmount?: number;
	categories?: string[];
	[key: string]: any;
}

export interface StretchShopCartLine {
	orderCode?: string;
	amount?: number;
	price?: number;
	product?: StretchShopProduct;
	[key: string]: any;
}

export interface StretchShopCart {
	_id?: string;
	items?: StretchShopCartLine[];
	[key: string]: any;
}

/**
 * Canonical `orderStatuses` plus values written onto the order document.
 * Stored shipped spelling is `expeded`.
 */
export type StretchShopOrderStatus =
	| "cart"
	| "saved"
	| "sent"
	| "prepared"
	| "paid"
	| "expeded"
	| "finished"
	| "stopped"
	| "failed"
	| "canceled"
	| "trial"
	| string;

export type StretchShopProductLineStatus =
	| "saved"
	| "prepared"
	| "paid"
	| "shipped"
	| "delivered"
	| "canceled"
	| "failed"
	| string;

export type StretchShopSubscriptionPaymentStatus =
	| "saved"
	| "prepared"
	| "trialing"
	| "active"
	| "completed"
	| "paused"
	| "canceled"
	| "failed"
	| string;

export interface StretchShopOrder {
	_id?: string;
	orderNo?: string | number;
	status?: StretchShopOrderStatus;
	user?: string | StretchShopSessionUser;
	products?: Array<Record<string, any>>;
	subscriptions?: Array<Record<string, any>>;
	addresses?: Record<string, any>;
	data?: Record<string, any>;
	dates?: Record<string, any>;
	prices?: Record<string, any>;
	items?: Array<Record<string, any>>;
	[key: string]: any;
}

/**
 * Moleculer context with StretchShop `ctx.meta`.
 */
export type StretchShopContext<P = Record<string, any>> = import("moleculer").Context<
	P,
	import("./moleculer").StretchShopMeta
>;
