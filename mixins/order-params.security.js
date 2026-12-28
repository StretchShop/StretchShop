// @ts-check
"use strict";


const { DANGEROUS_KEYS } = require("./mongo.security");

/**
 * Top-level order fields a client may send in orderParams.
 * Prices, items, status, totals, and payment dates are never client-writable.
 */
const TOP_LEVEL_KEYS = new Set([
	"lang",
	"country",
	"addresses",
	"dates",
	"data",
	"notes",
]);

const ADDRESS_KEYS = new Set(["invoiceAddress", "deliveryAddress"]);

const ADDRESS_FIELD_KEYS = new Set([
	"type",
	"email",
	"name",
	"nameFirst",
	"nameLast",
	"street",
	"street2",
	"zip",
	"city",
	"country",
	"phone",
	"state",
	"companyName",
	"companyOrgId",
	"companyTaxId",
	"companyTaxVatId",
]);

/** Only customer confirmation timestamp — never datePaid or other server dates. */
const DATE_KEYS = new Set(["userConfirmation"]);

/** Delivery/payment method selection only — never prices or subscription terms. */
const DATA_KEYS = new Set(["deliveryData", "paymentData"]);

const DELIVERY_DATA_KEYS = new Set(["codename", "destination"]);

/** Pickup point chosen by the customer. Prices and tracking stay server-owned. */
const DESTINATION_KEYS = new Set([
	"supplier",
	"externalId",
	"name",
	"street",
	"city",
	"zip",
	"country",
]);

/** Payment method id only; name/price/taxData come from shop settings. */
const PAYMENT_DATA_KEYS = new Set(["codename"]);

/** Delivery option id only; price/taxData come from shop settings. */
const DELIVERY_OPTION_KEYS = new Set(["value"]);

const NOTE_KEYS = new Set(["customerNote"]);

const LANG_COUNTRY_KEYS = new Set(["code", "longCode", "name"]);

/** Paths where clients may supply new object keys (e.g. product-type buckets). */
const DYNAMIC_OBJECT_PATHS = new Set([
	"data.deliveryData.codename",
]);

/** @type {Record<string, Set<string>>} */
const PATH_ALLOWED_KEYS = {
	addresses: ADDRESS_KEYS,
	"addresses.invoiceAddress": ADDRESS_FIELD_KEYS,
	"addresses.deliveryAddress": ADDRESS_FIELD_KEYS,
	dates: DATE_KEYS,
	data: DATA_KEYS,
	"data.deliveryData": DELIVERY_DATA_KEYS,
	"data.deliveryData.destination": DESTINATION_KEYS,
	"data.paymentData": PAYMENT_DATA_KEYS,
	notes: NOTE_KEYS,
	lang: LANG_COUNTRY_KEYS,
	country: LANG_COUNTRY_KEYS,
};

/**
 * @param {*} value
 * @returns {boolean}
 */
function isPlainObject(value) {
	return (
		value !== null &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		!(value instanceof Date)
	);
}

/**
 * @param {string} key
 * @returns {boolean}
 */
function isDangerousKey(key) {
	return DANGEROUS_KEYS.has(key) || key.startsWith("$");
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function isDynamicPath(path) {
	return DYNAMIC_OBJECT_PATHS.has(path);
}

/**
 * @param {string} path
 * @param {string} key
 * @returns {boolean}
 */
function isKeyAllowed(path, key) {
	if (isDangerousKey(key)) {
		return false;
	}
	if (!path) {
		return TOP_LEVEL_KEYS.has(key);
	}
	if (isDynamicPath(path)) {
		return true;
	}
	const allowed = PATH_ALLOWED_KEYS[path];
	if (allowed) {
		return allowed.has(key);
	}
	if (path.startsWith("data.deliveryData.codename.")) {
		return DELIVERY_OPTION_KEYS.has(key);
	}
	return false;
}

/**
 * @param {string} path
 * @param {string} key
 * @returns {boolean}
 */
function canAssignKey(path, key) {
	if (isDynamicPath(path)) {
		return true;
	}
	if (!path && TOP_LEVEL_KEYS.has(key)) {
		return true;
	}
	if (PATH_ALLOWED_KEYS[path]?.has(key)) {
		return true;
	}
	if (path.startsWith("data.deliveryData.codename.") && DELIVERY_OPTION_KEYS.has(key)) {
		return true;
	}
	return false;
}

/**
 * Pick only client-allowed order fields from a request payload.
 * @param {*} source
 * @param {string} [path]
 * @returns {Record<string, any>}
 */
function pickAllowedOrderParams(source, path = "") {
	if (!isPlainObject(source)) {
		return {};
	}

	/** @type {Record<string, any>} */
	const out = {};
	for (const key of Object.keys(source)) {
		if (!isKeyAllowed(path, key)) {
			continue;
		}

		const value = source[key];
		const nextPath = path ? `${path}.${key}` : key;

		if (isPlainObject(value)) {
			const nested = pickAllowedOrderParams(value, nextPath);
			if (Object.keys(nested).length > 0 || isDynamicPath(nextPath)) {
				out[key] = nested;
			}
			continue;
		}

		if (Array.isArray(value)) {
			// Never accept client arrays (items, etc.) — only scalar/object checkout fields.
			continue;
		}

		if (canAssignKey(path, key)) {
			out[key] = value;
		}
	}

	return out;
}

/**
 * @param {Record<string, any>} source
 * @returns {boolean}
 */
function hasAllowedOrderParamUpdates(source) {
	return Object.keys(pickAllowedOrderParams(source)).length > 0;
}

/**
 * Merge only allowlisted client fields into an order template/document.
 * @param {Record<string, any>} target
 * @param {Record<string, any>} source
 * @param {string} [path]
 * @returns {Record<string, any>}
 */
function mergeAllowedOrderParams(target, source, path = "") {
	if (!isPlainObject(target) || !isPlainObject(source)) {
		return target;
	}

	const picked = pickAllowedOrderParams(source, path);
	for (const key of Object.keys(picked)) {
		const value = picked[key];
		const nextPath = path ? `${path}.${key}` : key;

		if (isPlainObject(value)) {
			if (!isPlainObject(target[key])) {
				target[key] = {};
			}
			mergeAllowedOrderParams(target[key], value, nextPath);
			continue;
		}

		target[key] = value;
	}

	return target;
}

module.exports = {
	DANGEROUS_KEYS,
	TOP_LEVEL_KEYS,
	pickAllowedOrderParams,
	hasAllowedOrderParamUpdates,
	mergeAllowedOrderParams,
};
