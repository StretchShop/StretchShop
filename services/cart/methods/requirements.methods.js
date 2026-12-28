// @ts-check
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

const REQUIREMENT_VALUE_MAX_LENGTH = 256;
const REQUIREMENT_PATTERN_MAX_LENGTH = 200;
const REQUIREMENT_ENDPOINT_MAX_LENGTH = 128;
const REQUIREMENT_ENDPOINT_TIMEOUT_MS = 5000;
const LOCAL_ENDPOINT_PATH = /^[A-Za-z0-9][A-Za-z0-9/_-]*$/;

/**
 * @param {string} value
 * @returns {boolean}
 */
function hasControlChar(value) {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 31 || code === 127) {
			return true;
		}
	}
	return false;
}

/**
 * @typedef {object} ProductRequirementInput
 * @property {Record<string, string>|string} [name]
 * @property {Record<string, string>|string} [description]
 * @property {string} [codename]
 * @property {string} [type]
 * @property {string} [pattern]
 * @property {string} [endpoint]
 * @property {string} [value]
 */

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
	return typeof value === "string" && value.trim() !== "";
}

module.exports = {

	/**
	 * Methods
	 */
	methods: {

		/**
		 * Keep a requirement value as a plain string safe to match and to send as JSON.
		 *
		 * @this {import("moleculer").Service}
		 * @param {unknown} value
		 * @returns {string}
		 */
		sanitizeRequirementValue(value) {
			if (typeof value !== "string") {
				throw new MoleculerClientError("Product requirement value is invalid", 422);
			}
			const trimmed = value.trim();
			if (!trimmed || trimmed.length > REQUIREMENT_VALUE_MAX_LENGTH || hasControlChar(trimmed)) {
				throw new MoleculerClientError("Product requirement value is invalid", 422);
			}
			return trimmed;
		},

		/**
		 * Compile a catalog-owned pattern. User input is never interpolated into the source.
		 *
		 * @this {import("moleculer").Service}
		 * @param {unknown} pattern
		 * @returns {RegExp}
		 */
		compileRequirementPattern(pattern) {
			if (typeof pattern !== "string" || pattern.length === 0 || pattern.length > REQUIREMENT_PATTERN_MAX_LENGTH) {
				throw new MoleculerClientError("Product requirement pattern is invalid", 422);
			}
			if (hasControlChar(pattern)) {
				throw new MoleculerClientError("Product requirement pattern is invalid", 422);
			}
			try {
				return new RegExp(pattern);
			} catch {
				throw new MoleculerClientError("Product requirement pattern is invalid", 422);
			}
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {string} value
		 * @param {unknown} pattern
		 * @returns {boolean}
		 */
		requirementValueMatchesPattern(value, pattern) {
			const compiled = this.compileRequirementPattern(pattern);
			compiled.lastIndex = 0;
			return compiled.test(value);
		},

		/**
		 * Accept only a same-shop API path such as `reqs/sub-mini`.
		 *
		 * @this {import("moleculer").Service}
		 * @param {unknown} endpoint
		 * @returns {string} path under `/api/v1/`
		 */
		normalizeLocalRequirementEndpoint(endpoint) {
			if (typeof endpoint !== "string") {
				throw new MoleculerClientError("Product requirement endpoint is invalid", 422);
			}
			const trimmed = endpoint.trim();
			if (
				!trimmed ||
				trimmed.length > REQUIREMENT_ENDPOINT_MAX_LENGTH ||
				hasControlChar(trimmed) ||
				trimmed.includes("..") ||
				trimmed.includes("\\") ||
				trimmed.includes("//") ||
				trimmed.includes(":") ||
				trimmed.includes("?") ||
				trimmed.includes("#") ||
				trimmed.includes("@") ||
				/\s/.test(trimmed)
			) {
				throw new MoleculerClientError("Product requirement endpoint is invalid", 422);
			}

			let path = trimmed.replace(/^\/+/, "");
			if (path.toLowerCase().startsWith("api/v1/")) {
				path = path.slice("api/v1/".length);
			}
			if (!path || path.includes("//") || !LOCAL_ENDPOINT_PATH.test(path)) {
				throw new MoleculerClientError("Product requirement endpoint is invalid", 422);
			}
			return path;
		},

		/**
		 * Loopback URL for a validated local requirement path.
		 *
		 * @this {import("moleculer").Service}
		 * @returns {string}
		 */
		localRequirementApiOrigin() {
			const port = Number(process.env.PORT) || 3000;
			const useHttps = Boolean(process.env.HTTPS_KEY && process.env.HTTPS_CERT);
			return `${useHttps ? "https" : "http"}://127.0.0.1:${port}`;
		},

		/**
		 * POST `{ "value": USER_VALUE }` to a local endpoint and require a `true` result.
		 *
		 * @this {import("moleculer").Service}
		 * @param {unknown} endpoint
		 * @param {string} value
		 * @returns {Promise<boolean>}
		 */
		async checkRequirementEndpoint(endpoint, value) {
			const path = this.normalizeLocalRequirementEndpoint(endpoint);
			const safeValue = this.sanitizeRequirementValue(value);
			const url = `${this.localRequirementApiOrigin()}/api/v1/${path}`;
			const controller = new global.AbortController();
			const timer = setTimeout(() => controller.abort(), REQUIREMENT_ENDPOINT_TIMEOUT_MS);

			try {
				const response = await fetch(url, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ value: safeValue }),
					redirect: "error",
					signal: controller.signal,
				});
				if (!response || !response.ok) {
					return false;
				}
				const text = await response.text();
				/** @type {unknown} */
				let parsed = text;
				try {
					parsed = JSON.parse(text);
				} catch {
					parsed = text;
				}
				return parsed === true;
			} catch (err) {
				this.logger?.warn?.("cart.checkRequirementEndpoint failed", path, err?.message || err);
				return false;
			} finally {
				clearTimeout(timer);
			}
		},

		/**
		 * Copy submitted requirement values onto the catalog product and validate
		 * optional `pattern` / `endpoint` rules from the product definition.
		 *
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @param {Record<string, any>} productAvailable
		 * @returns {Promise<Record<string, any>>}
		 */
		async addCartItemRequirements(ctx, productAvailable) {
			const inputs = productAvailable?.data?.requirements?.inputs;
			if (!Array.isArray(inputs) || inputs.length === 0) {
				return productAvailable;
			}

			const submitted = Array.isArray(ctx.params?.requirements) ? ctx.params.requirements : [];

			inputs.forEach((/** @type {ProductRequirementInput} */ input, /** @type {number} */ key) => {
				submitted.some((/** @type {any} */ paramReq) => {
					if (input.codename && paramReq?.codename && paramReq.value &&
						input.codename == paramReq.codename) {
						productAvailable.data.requirements.inputs[key].value = paramReq.value;
						return true;
					}
					return false;
				});
			});

			for (let i = 0; i < inputs.length; i++) {
				const input = productAvailable.data.requirements.inputs[i];
				const hasPattern = isNonEmptyString(input?.pattern);
				const hasEndpoint = isNonEmptyString(input?.endpoint);
				if (!hasPattern && !hasEndpoint) {
					continue;
				}

				const safeValue = this.sanitizeRequirementValue(input.value);

				if (hasPattern && !this.requirementValueMatchesPattern(safeValue, input.pattern)) {
					throw new MoleculerClientError("Product requirement value is invalid", 422);
				}

				if (hasEndpoint) {
					const accepted = await this.checkRequirementEndpoint(input.endpoint, safeValue);
					if (!accepted) {
						throw new MoleculerClientError("Product requirement value was rejected", 422);
					}
				}

				productAvailable.data.requirements.inputs[i].value = safeValue;
			}

			return productAvailable;
		},

	}
};
