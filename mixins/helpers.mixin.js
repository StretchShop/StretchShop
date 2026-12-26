// @ts-check
"use strict";

/**
 * @typedef {import("moleculer").Service & {
 *   stringReplaceParams: (str: string, params: Record<string, any>) => string,
 *   roundNumber: (num: number, scaleParam?: number) => number,
 *   sortObject: (o: Record<string, any>) => Record<string, any>,
 *   updateObject: (original: Record<string, any>, ...sources: Record<string, any>[]) => Record<string, any>|undefined,
 *   removeJavascriptTag: (source: any) => any,
 *   unJsString: (source: any) => any,
 *   getContentDependencyRemovalParamsFromSubscription: (subscription: any) => any
 * }} HelpersThis
 */

module.exports = {
	methods: {

		/**
		 * Reject unless ctx.meta.user.type is admin.
		 * Returns a rejected 403 promise, or null when the caller is an admin.
		 * @this {HelpersThis}
		 * @param {import("../types/domain").StretchShopContext} ctx
		 * @returns {Promise<never>|null}
		 */
		requireAdmin(ctx) {
			const { MoleculerClientError } = require("moleculer").Errors;
			if (ctx?.meta?.user?.type !== "admin") {
				return this.Promise.reject(new MoleculerClientError("Forbidden", 403, "ERR_FORBIDDEN", []));
			}
			return null;
		},

		/**
		 * Resolve an import entity by Mongo id, or by externalId when id is missing.
		 * Used by products/categories/pages import for platform sync.
		 *
		 * @this {HelpersThis}
		 * @param {{ id?: string, externalId?: string }|null|undefined} entity
		 * @returns {Promise<any>}
		 */
		resolveImportEntity(entity) {
			if (!entity) {
				return Promise.resolve(null);
			}
			if (entity.id) {
				return this.adapter.findById(entity.id)
					.then((found) => found || null)
					.catch(() => /** @type {null} */ (null));
			}
			if (entity.externalId) {
				return this.adapter.find({
					query: { externalId: entity.externalId },
					limit: 1
				})
					.then((rows) => (rows && rows[0]) ? rows[0] : null)
					.catch(() => /** @type {null} */ (null));
			}
			return Promise.resolve(null);
		},

		/**
		 * simple function to split string into
		 */
		/**
		 * @param {string} str
		 * @param {number|string} [chunkSize]
		 * @param {string} [separator]
		 * @returns {string}
		 */
		stringChunk(str, chunkSize, separator) {
			chunkSize = (typeof chunkSize === "undefined") ? 2 : parseInt(String(chunkSize), 10);
			separator = (typeof separator === "undefined") ? "/" : separator;
			let resultString = "";

			if (str.length > 0) {
				let resultArray = [];
				let chunk = "";
				for (let i = 0; i < str.length; i = (i + chunkSize)) {
					chunk = str.substring(i, i + chunkSize);
					if (chunk.trim() != "") {
						resultArray.push(chunk);
					}
				}
				if (resultArray.length) {
					resultString = resultArray.join(separator);
				}
			} else {
				resultString = str;
			}

			return resultString;
		},


		/**
		 * replace parameters marked as ":param" in string with request params object
		 */
		/**
		 * @param {string} str
		 * @param {Record<string, any>} params
		 * @returns {string}
		 */
		stringReplaceParams(str, params) {
			let resultString = str;
			let paramsArray = Object.keys(params);
			if (paramsArray.length > 0) {
				paramsArray.forEach(function (key) {
					let replaceFrom = ":" + key;
					resultString = resultString.replace(replaceFrom, params[key]);
				});
			}
			return resultString;
		},


		/**
		 * replace parameters in array marked as ":param" in string with request params array
		 * 
		 * @this {HelpersThis}
		 * @param {string[]} array
		 * @param {Record<string, any>} params
		 */
		arrayReplaceParams(array, params) {
			let resultArray = array;
			if (array.length > 0) {
				let tempArray = [];
				for (let i = 0; i < array.length; i++) {
					tempArray.push(this.stringReplaceParams(array[i], params));
				}
				return tempArray;
			}
			return resultArray;
		},


		/**
		 * Rounds number with scale param for rounding
		 * thanks to
		 * https://stackoverflow.com/questions/11832914/round-to-at-most-2-decimal-places-only-if-necessary
		 * and
		 * https://plnkr.co/edit/uau8BlS1cqbvWPCHJeOy?p=preview
		 */
		/**
		 * @param {number} num
		 * @param {number} [scaleParam]
		 * @returns {number}
		 */
		roundNumber(num, scaleParam) {
			let scale = (typeof scaleParam == "undefined") ? scaleParam : 2;
			if (Math.round(num) != num) {
				if (Math.pow(0.1, scale) > num) {
					return 0;
				}
				let sign = Math.sign(num);
				let arr = ("" + Math.abs(num)).split(".");
				if (arr.length > 1) {
					if (arr[1].length > scale) {
						let integ = +arr[0] * Math.pow(10, scale);
						let dec = integ + (+arr[1].slice(0, scale) + Math.pow(10, scale));
						let proc = +arr[1].slice(scale, scale + 1);
						if (proc >= 5) {
							dec = dec + 1;
						}
						dec = sign * (dec - Math.pow(10, scale)) / Math.pow(10, scale);
						return dec;
					}
				}
			}
			return num;
		},


		/**
		 * price to numeral format acceptable by payment gate
		 * 
		 * @this {HelpersThis}
		 * @param {number} number
		 */
		formatPrice(number) {
			return parseFloat(this.roundNumber(number).toFixed(2));
		},


		/**
		 * Loop array of objects with parameter "code" and retur
		 * 
		 * @param {Array<{ code?: string }>} arrayOfValues
		 * @param {string} codeToPick
		 */
		getValueByCode(arrayOfValues, codeToPick) {
			let result = arrayOfValues[0];
			if (arrayOfValues.length > 0 && codeToPick != "") {
				arrayOfValues.some(function (value) {
					if (value && value.code && value.code != "" && value.code == codeToPick) {
						result = value;
						return true;
					}
				});
			}
			return result;
		},


		/**
		 * Sort object's params in alphabetical order
		 * 
		 * @this {HelpersThis}
		 * @param {Record<string, any>} o
		 * @returns {Record<string, any>}
		 */
		sortObject(o) {
			/** @type {Record<string, any>} */
			let sorted = {},
				key, a = [];

			// get object's keys into array
			for (key in o) {
				if (Object.prototype.hasOwnProperty.call(o, key)) {
					a.push(key);
				}
			}

			// sort array of acquired keys
			a.sort();

			// fill array keys with related values
			for (key = 0; key < a.length; key++) {
				if (typeof o[a[key]] === "object") {
					// if object, sort its keys recursively
					sorted[a[key]] = this.sortObject(o[a[key]]);
				} else {
					// assign value to key
					sorted[a[key]] = o[a[key]];
				}
			}

			// return sorted result
			return sorted;
		},


		/**
		 * Get address of user by type (invoice, delivery)
		 */
		/**
		 * @param {{ addresses?: Array<{ type?: string }> }|null|undefined} user
		 * @param {string} [type]
		 * @returns {any}
		 */
		getUserAddress(user, type) {
			let addType = (typeof type == "undefined") ? null : type;
			let allowedTypes = ["invoice", "delivery"];
			let result = null;
			if (user && user.addresses && user.addresses.length > 0) {
				user.addresses.some(function (value) {
					if (addType && allowedTypes.indexOf(addType) > -1) {
						// if type set check for match
						if (value.type == addType) {
							// type matching - return address
							result = value;
							return true;
						}
					} else {
						// no type set or not matching - return first address
						result = value;
						return true;
					}
				});
			}

			return result;
		},


		/**
		 * Count prices with & without tax from global or product tax
		 * @returns object with zero values if nothing to count
		 * @param {Record<string, any>} product
		 * @param {Record<string, any>} taxSettings
		 */
		getProductTaxData(product, taxSettings) {
			/** @type {{ taxDecimal: number, tax: number, taxType: string, priceWithoutTax: number|null, priceWithTax: number|null }} */
			let result = {
				taxDecimal: 0, // eg. 0.2 (= 20%)
				tax: 0, // eg. 30 (0.2 * 150),
				taxType: "VAT",
				priceWithoutTax: null, // eg. 120 (150 - (0.2 * 150))
				priceWithTax: null // eg. 120 (150 - (0.2 * 150))
			};
			// use global tax as default
			if (taxSettings?.global?.taxDecimal) {
				result.taxDecimal = taxSettings.global.taxDecimal;
			}
			// use product tax, if set
			if (product?.tax && product.tax !== null) {
				result.taxDecimal = product.tax;
			}
			// count tax prices using taxDecimal
			if (result.taxDecimal > 0 && product && product.price >= 0) {
				result.tax = result.taxDecimal * product.price;
				result.taxType = taxSettings.taxType;
				if (taxSettings.taxType == "IT") {
					result.priceWithoutTax = product.price;
					result.priceWithTax = product.price + (result.taxDecimal * product.price);
				} else { // VAT as default
					result.priceWithTax = product.price;
					result.priceWithoutTax = product.price - (result.taxDecimal * product.price);
				}
			}
			product.taxData = result;
			product.tax = result.taxDecimal;
			return product;
		},


		/**
		 * Get request url and query
		 * @param {any} ctx
		 */
		getRequestData(ctx) {
			/** @type {{ url: any, query: any, headers?: any }} */
			let result = {
				url: null,
				query: null
			};

			if (ctx) {
				if (ctx.options && ctx.options.parentCtx && ctx.options.parentCtx.params &&
					ctx.options.parentCtx.params.req) {

					// get url as string and array
					if (ctx.options.parentCtx.params.req.parsedUrl) {
						result.url = {
							string: ctx.options.parentCtx.params.req.parsedUrl,
							array: ctx.options.parentCtx.params.req.parsedUrl.split("/")
						};
					}

					// get query as object
					if (ctx.options.parentCtx.params.req.query) {
						result.query = ctx.options.parentCtx.params.req.query;
					}

					// get headers as object
					if (ctx.options.parentCtx.params.req.headers) {
						result.headers = ctx.options.parentCtx.params.req.headers;
					}
				}
			}

			return result;
		},


		/**
		 * Remove diacritics in string
		 * 
		 * @param {string} inputString
		 * @returns {string}
		 */
		removeDiacritics(inputString) {
			return inputString.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
		},


		/**
		 * Thanks to Bergi https://stackoverflow.com/users/1048572/bergi
		 * for this nice code taken from 
		 * https://stackoverflow.com/questions/12534238/updating-javascript-object-attributes-from-another-object/12534361#12534361
		 * NOTE: ignores properties as objects that are not created in original eg. data.something
		 * 
		 * @this {HelpersThis}
		 * @param {Record<string, any>} original
		 * @param {...Record<string, any>} sources
		 * @returns {Record<string, any>|undefined}
		 */
		updateObject(original/*, …*/) {
			const { DANGEROUS_KEYS } = require("./mongo.security");
			if (original) {
				for (let i = 1; i < arguments.length; i++) {
					for (let prop in arguments[i]) {
						if (DANGEROUS_KEYS.has(prop)) {
							continue;
						}
						let val = arguments[i][prop];
						// Deep-merge plain objects only; ObjectId/Date/Buffer are leaf values.
						if (typeof val === "object" && val !== null && val.constructor === Object) {
							if (!Object.hasOwn(original, prop) || typeof original[prop] !== "object" || original[prop] === null || original[prop].constructor !== Object) {
								original[prop] = {};
							}
							this.updateObject(original[prop], val);
						} else {
							try {
								original[prop] = val;
							} catch (e) {
								console.error("\n\n------------------", original, prop);
								console.error("\n\n ---!!! ---!!! ---!!! ---!!! ERROR ---!!! ---!!! ---!!! ---!!!\n" + e + "\n\n");
							}
						}
					}
				}
				return original;
			} else {
				return;
			}
		},


		/**
		 * 
		 * @param {string|null|undefined} source
		 * @returns {string|null|undefined}
		 */
		removeJavascriptTag(source) {
			if (source == null) {
				return source;
			}
			try {
				const createDOMPurify = require("dompurify");
				const { JSDOM } = require("jsdom");
				const purify = createDOMPurify(new JSDOM("").window);
				return purify.sanitize(String(source), {
					USE_PROFILES: { html: true },
					FORBID_TAGS: ["script", "object", "embed", "form"],
					FORBID_ATTR: ["onerror", "onclick", "onload", "onmouseover", "onfocus", "onblur"],
				});
			} catch (e) {
				// Fallback: strip script tags if DOMPurify unavailable
				let pattern = /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script\s*>/gi;
				return String(source).replaceAll(pattern, "");
			}
		},


		/**
		 * @this {HelpersThis}
		 * @param {any} source
		 * @returns {any}
		 */
		unJsString(source) {
			if (source) {
				if (source.constructor === Object) {
					Object.keys(source).forEach(k => {
						if (source[k]?.constructor === String) {
							source[k] = this.removeJavascriptTag(source[k]);
						} else if (source.constructor === Object || source.constructor === Array) {
							source[k] = this.unJsString(source[k]);
						}
					});
				} else if (source.constructor === Array) {
					source.forEach((v, k) => {
						if (v.constructor === String) {
							source[k] = this.removeJavascriptTag(source[k]);
						} else if (source.constructor === Object || source.constructor === Array) {
							source[k] = this.unJsString(source[k]);
						}
					});
				} else if (source.constructor === String) {
					source = this.removeJavascriptTag(source);
				}
			}
			return source;
		},


		/**
		 * Add number of months to date
		 * 
		 * @param {Date} date
		 * @param {number} months
		 * @returns {Date}
		 */
		addMonths(date, months) { //
			let d = date.getDate();
			date.setMonth(date.getMonth() + +months);
			if (date.getDate() != d) {
				date.setDate(0);
			}
			return date;
		},

		/**
		 * Add number of days to date
		 * 
		 * @param {Date} date
		 * @param {number} days
		 * @returns {Date}
		 */
		addDays(date, days) {
			let newDate = new Date(date);
			newDate.setDate(newDate.getDate() + days);
			return newDate;
		},


		/**
		 * @param {any} existingList
		 * @param {any} newCodes
		 */
		mergeContentDependencyCodes(existingList, newCodes) {
			const existing = Array.isArray(existingList) ? existingList : [];
			const additions = Array.isArray(newCodes) ? newCodes : [];
			return [...new Set([...existing, ...additions])];
		},


		/**
		 * @param {any} subscription
		 */
		getContentDependencyRemovalParamsFromSubscription(subscription) {
			const product = subscription?.data?.product;
			const userId = subscription?.userId;
			if (!userId || !product?.contentDependency || !product?.orderCode) {
				return null;
			}
			return {
				userId: userId.toString(),
				productCodes: [product.orderCode],
			};
		},


		/**
		 * @this {HelpersThis}
		 * @param {import("moleculer").Context} ctx
		 * @param {any} subscription
		 */
		removeSubscriptionContentDependencies(ctx, subscription) {
			const params = this.getContentDependencyRemovalParamsFromSubscription(subscription);
			if (!params) {
				return Promise.resolve(null);
			}
			return ctx.call("users.removeContentDependencies", params);
		},


		/**
		 * @this {HelpersThis}
		 * @param {import("moleculer").Context} ctx
		 * @param {any} subscription
		 */
		restoreSubscriptionContentDependencies(ctx, subscription) {
			const params = this.getContentDependencyRemovalParamsFromSubscription(subscription);
			if (!params) {
				return Promise.resolve(null);
			}
			return ctx.call("users.addContentDependencies", params);
		}


	}
};
