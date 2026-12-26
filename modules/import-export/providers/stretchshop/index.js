// @ts-check
"use strict";


/**
 * StretchShop native JSON provider — round-trip { products, categories, pages }.
 */

/** @param {Buffer|string} buffer */
function parse(buffer) {
	const text = Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer || "");
	let data;
	try {
		data = JSON.parse(text);
	} catch (err) {
		throw new Error("Invalid StretchShop JSON: " + (/** @type {Error} */ (err)).message, { cause: err });
	}
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		throw new Error("StretchShop export must be a JSON object");
	}
	return {
		products: Array.isArray(data.products) ? data.products : [],
		categories: Array.isArray(data.categories) ? data.categories : [],
		pages: Array.isArray(data.pages) ? data.pages : []
	};
}

/**
 * @param {{ products?: any[], categories?: any[], pages?: any[] }} [data]
 * @param {Record<string, any>} [opts]
 */
function serialize({ products = [], categories = [], pages = [] } = {}, opts = {}) {
	const entities = opts.entities || ["products", "categories", "pages"];
	/** @type {Record<string, any>} */
	const payload = {};
	if (entities.includes("products")) {
		payload.products = products;
	}
	if (entities.includes("categories")) {
		payload.categories = categories;
	}
	if (entities.includes("pages")) {
		payload.pages = pages;
	}
	const json = JSON.stringify(payload, null, 2);
	return {
		filename: "stretchshop-export.json",
		contentType: "application/json",
		buffer: Buffer.from(json, "utf8")
	};
}

module.exports = {
	id: "stretchshop",
	label: "StretchShop",
	entities: {
		products: true,
		categories: true,
		pages: true
	},
	import: {
		accept: [".json"],
		parse
	},
	export: {
		serialize
	},
	mapToStretch: {
		product: (/** @type {any} */ p) => p,
		category: (/** @type {any} */ c) => c,
		page: (/** @type {any} */ p) => p
	},
	mapFromStretch: {
		product: (/** @type {any} */ p) => p,
		category: (/** @type {any} */ c) => c,
		page: (/** @type {any} */ p) => p
	}
};
