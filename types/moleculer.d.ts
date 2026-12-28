import "moleculer";
import type { IncomingHttpHeaders } from "http";

/**
 * Session user stored on `ctx.meta.user` after API authentication.
 */
export interface StretchShopUser {
	_id?: string;
	type?: string;
	email?: string;
	username?: string;
	superadmined?: boolean;
	restrictions?: string[];
	data?: Record<string, any>;
	settings?: Record<string, any>;
	[key: string]: any;
}

/**
 * Cookie write requested by gateway methods and applied in `onAfterCall`.
 */
export interface StretchShopCookieWrite {
	value: unknown;
	options: Record<string, unknown>;
}

/**
 * StretchShop fields carried on Moleculer `ctx.meta`.
 */
export interface StretchShopMeta {
	user?: StretchShopUser | null;
	userID?: string;
	localsDefault?: Record<string, any>;
	cookies?: Record<string, string>;
	makeCookies?: Record<string, StretchShopCookieWrite>;
	headers?: IncomingHttpHeaders | Record<string, unknown>;
	rawbody?: string | Buffer;
	afterCallAction?: string;
	$responseType?: string;
	$responseHeaders?: Record<string, string>;
	remoteAddress?: string;
	cart?: any;
	token?: string | null;
	extraPath?: string;
	actAs?: boolean;
	adminId?: string;
	[key: string]: any;
}

/**
 * Minimal moleculer-db adapter surface used by StretchShop services.
 */
export interface StretchShopDbAdapter {
	stringToObjectID?: (id: string) => unknown;
	findById: (id: unknown) => Promise<any>;
	find: (query: Record<string, unknown>) => Promise<any[]>;
	findOne?: (query: Record<string, unknown>) => Promise<any>;
	updateById?: (id: unknown, update: unknown) => Promise<any>;
	collection?: {
		createIndex?: (...args: unknown[]) => Promise<unknown>;
		updateOne?: (...args: unknown[]) => Promise<unknown>;
		[key: string]: any;
	};
	[key: string]: any;
}

declare module "moleculer" {
	interface ActionSchema {
		auth?: "required" | null | undefined;
		authType?: string;
		openapi?: boolean | Record<string, unknown>;
	}

	interface ServiceSettingSchema {
		openapi?: boolean | Record<string, unknown>;
		cronJobs?: unknown[];
		[key: string]: any;
	}

	interface ServiceSchema {
		collection?: string;
	}

	interface Service {
		adapter: StretchShopDbAdapter;
		fixStringToId?: (idString: unknown) => unknown;
		idToString?: (id: unknown) => unknown;
		isObjectIdLike?: (value: unknown) => boolean;
		sanitizeForMongoUpdate?: (value: unknown) => unknown;
		fixRequestIds?: (request: unknown, idAnalysis?: boolean) => unknown;
		[key: string]: any;
	}
}
