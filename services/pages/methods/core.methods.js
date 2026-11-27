"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const pathResolve = require("path").resolve;

const slug = require("slug");
const { sanitizePathSegment } = require("../../../mixins/path.security");

/** Special keyword tokens (not product tags). Any other keyword-N queries data.tags. */
const PRODUCT_SLIDER_SPECIAL_KEYWORDS = new Set(["latest", "bestsellers"]);
const MAXIMUM_KEYWORD_COUNT = 12;
const KEYWORD_TOKEN_RE = /^([a-z][a-z0-9]*)-(\d+)$/i;

module.exports = {

	/**
	 * Methods
	 */
	methods: {


		/**
		 * Basic logic for importing a page
		 * 
		 * @param {Object} ctx - context data
		 * @param {Object} entity - entity sent
		 * @param {Object} found - found record of object
		 * @returns 
		 */
		importPageAction(ctx, entity, found) {
			let self = this;

			if (entity?.slug) {
				sanitizePathSegment(entity.slug);
			}

			if (found) { // page found, update it
				if (entity) {
					if (entity.dates) {
						Object.keys(entity.dates).forEach(function (key) {
							let date = entity.dates[key];
							if (date && date != null && date.trim() != "") {
								entity.dates[key] = new Date(entity.dates[key]);
							}
						});
					}
					if (entity.activity) {
						Object.keys(entity.activity).forEach(function (key) {
							let date = entity.activity[key];
							if (date && date != null && date.trim() != "") {
								entity.activity[key] = new Date(entity.activity[key]);
							}
						});
					}
				}
				// update existing page from entity
				entity.data.blocks = this.unJsString(entity.data.blocks);
				return self.importPageActionUpdateFound(ctx, entity);

			} else { // no page found, create one
				return self.validateEntity(entity)
					.then(() => {
						// create new page from entity
						entity.data.blocks = this.unJsString(entity.data.blocks);
						return self.importPageActionCreateNew(ctx, entity);
					})
					.catch(err => {
						self.logger.error("pages import insert validateEntity err:", err);
					});
			}
		},


		/**
		 * Update existing product using entity object from param.
		 * Part of import action
		 * 
		 * @param {Object} ctx 
		 * @param {Object} entity 
		 * @returns 
		 */
		importPageActionUpdateFound(ctx, entity) {
			let self = this;

			return self.validateEntity(entity)
				.then(() => {
					if (!entity.dates) {
						entity.dates = {};
					}
					entity.dates.dateUpdated = new Date();
					entity.dates.dateSynced = new Date();
					self.logger.info("pages.import found - update entity:", entity);
					let entityId = entity.id;
					delete entity.id;
					const update = {
						"$set": entity
					};

					// after call action
					ctx.meta.afterCallAction = {
						name: "page update",
						type: "render",
						data: {
							url: self.getRequestData(ctx)
						}
					};

					return self.adapter.updateById(entityId, update)
						.then(doc => self.transformDocuments(ctx, {}, doc))
						.then(json => self.entityChanged("updated", json, ctx).then(() => json));
				})
				.catch(err => {
					self.logger.error("pages import update validateEntity err:", err);
				});
		},




		/**
		 * Create new page using entity object from param.
		 * Part of import action
		 * 
		 * @param {Object} ctx 
		 * @param {Object} entity 
		 * @returns Object
		 */
		importPageActionCreateNew(ctx, entity) {
			let self = this;

			// set generic variables
			if (!entity.slug || entity.slug.trim() == "") {
				let lang = ctx.meta.localsDefault.lang;
				if (ctx.meta.localsDefault.lang.code) {
					lang = ctx.meta.localsDefault.lang.code;
				}
				entity.slug = slug(entity.name[lang], { lower: true });
				// + "-" + (Math.random() * Math.pow(36, 6) | 0).toString(36);
			}
			return ctx.call("pages.find", {
				"query": {
					slug: entity.slug
				}
			})
				.then(slugFound => {
					if (slugFound && slugFound.constructor !== Array) {
						self.logger.error("pages.import notFound - insert - slugFound entity:", entity);
						return { "error": "Slug " + entity.slug + " already used." };
					}

					// TODO - check if slug paths don't already exist
					if (ctx.meta.user?.email) {
						entity.publisher = ctx.meta.user.email.toString();
					}
					if (!entity.dates) {
						entity.dates = {};
					}
					entity.dates.dateCreated = new Date();
					entity.dates.dateUpdated = new Date();
					entity.dates.dateSynced = new Date();
					self.logger.info("pages.import - insert entity:", entity);

					// after call action
					ctx.meta.afterCallAction = {
						name: "page insert",
						type: "render",
						data: {
							url: self.getRequestData(ctx)
						}
					};

					return self.adapter.insert(entity)
						.then(doc => self.transformDocuments(ctx, {}, doc))
						.then(json => self.entityChanged("created", json, ctx).then(() => json));
				});
		},



		/**
		 * Getting page detail consists of two steps:
		 * 1. getting the right template and related data.
		 * 2. get data from DB if any exists and process them with template.
		 * 
		 * @param {Object} ctx - context data
		 * @param {*} tv - template variables
		 * @returns Object - complete page detail data
		 */
		getPageDetail(ctx, tv) {
			let self = this;

			// get template for that page
			return self.getCorrectFile(tv.filepath)
				.then((template) => {
					let result = {
						body: template,
						data: null,
						global: {},
						staticData: null
					};
					// get template static metadata
					// TODO - check if exists, if not, set default value {}
					return self.readFile(pathResolve(tv.parentDir, tv.pageName + ".json"))
						.then((staticData) => {
							// return static metadata
							staticData = JSON.parse(staticData);
							result.staticData = staticData;
							return result;
						})
						.catch(err => {
							this.logger.error("pages.detail - readFile error: ", err);
						})
						.then(result => {
							// check if WYSIWYG editor placeholder exists in string
							let regex = /<!-- {{editor_WYSIWYG}} \/\/-->/gmi, regExResult, occurences = [];
							while ((regExResult = regex.exec(result.body))) {
								occurences.push(regExResult.index);
							}
							// if WYSIWYG exists, check for record in page table
							if (occurences.length > 0) {
								return this.processPageWysiwygContent(ctx, result);
							}

							// check if page requires user to have some product
							if (
								!(ctx.meta && ctx.meta.user && ctx.meta.user.type === "admin") &&
								result && result.staticData?.data?.requirements?.userdata?.products?.length > 0
							) {
								// if we have user, check his contentDependencies
								if (ctx.meta.user && ctx.meta.user.data?.contentDependencies?.list?.length > 0) {
									// get intersection of user and page contentDependencies 
									const filteredArray = result.staticData.data.requirements.userdata.products.filter(value => ctx.meta.user.data.contentDependencies.list.includes(value));
									if (filteredArray.length <= 0) {
										return Promise.reject(new MoleculerClientError("Page not found!", 403, "", [{ field: "page", message: "forbidden" }]));
									}
								} else {
									return Promise.reject(new MoleculerClientError("Page not found!", 401, "", [{ field: "page", message: "unauthorized" }]));
								}
							}

							// no WYSIWYG in template, just try to use most you can
							if (result && result.staticData && result.staticData.pages && result.staticData.pages.length > 0) {
								// get related pages
								return ctx.call("pages.find", {
									"query": {
										"slug": { "$in": result.staticData.pages }
									}
								})
									.then(relatedPages => {
										result.global.relatedPage = result.staticData.pages;
										result.global.relatedPageObjects = relatedPages;
										return result;
									});
							}
							return result;
						});
				})
				.catch(error => {
					this.logger.error("pages.detail - error:", error);
				});
		},



		/**
		 * Process dynamic data:
		 * - dates
		 * - WYSIWYG
		 * - other related data
		 * 
		 * @param {Object} ctx 
		 * @param {Object} result 
		 * @returns Promise
		 */
		processPageWysiwygContent(ctx, result) {
			let self = this;

			return self.adapter.find({
				"query": {
					"slug": ctx.params.page
				}
			})
				.then(page => {
					// if WYSIWYG found, take first record
					if (page && page.length > 0 && typeof page[0] !== "undefined") {
						page = page[0];
					}

					// check if page requires user to have some product
					if (
						!(ctx.meta && ctx.meta.user && ctx.meta.user.type === "admin") &&
						page.data?.requirements?.userdata?.products?.length > 0
					) {
						// if we have user, check his contentDependencies
						this.logger.info("pages core processPageWysiwygContent() user:", ctx.meta.user);
						if (ctx.meta.user && ctx.meta.user.data?.contentDependencies?.list?.length > 0) {
							// get intersection of user and page contentDependencies 
							const filteredArray = page.data.requirements.userdata.products.filter(value => ctx.meta.user.data.contentDependencies.list.includes(value));
							this.logger.info("pages core processPageWysiwygContent() filteredArray:", filteredArray);
							if (filteredArray.length <= 0) {
								return Promise.reject(new MoleculerClientError("Page not found!", 403, "", [{ field: "page", message: "forbidden" }]));
							}
						} else {
							// no user, page cannot be displayed
							return Promise.reject(new MoleculerClientError("Page not found!", 401, "", [{ field: "page", message: "unauthorized" }]));
						}
					}

					// check dates
					if (ctx.meta.user && ctx.meta.user.type != "admin" &&
						ctx.meta.user.email != page.publisher && page.activity &&
						((page.activity.start && page.activity.start != null) ||
							(page.activity.end && page.activity.end))
					) {
						let now = new Date();
						if (page.activity.start) {
							let startDate = new Date(page.activity.start);
							if (startDate > now) { // not started
								this.logger.info("page.detail - page not active (start)");
								return Promise.reject(new MoleculerClientError("Page not found!", 400, "", [{ field: "page", message: "not found" }]));
							}
						}
						if (page.activity.end) {
							let endDate = new Date(page.activity.end);
							if (endDate < now) { // ended
								this.logger.info("page.detail - page not active (end)");
								return Promise.reject(new MoleculerClientError("Page not found!", 400, "", [{ field: "page", message: "not found" }]));
							}
						}
					}

					// if WYSIWYG found, place first block for requested language
					if (page && page.data && page.data.blocks && page.data.blocks.length > 0) {
						const wysiwygContent = page.data.blocks[0][ctx.params.lang];
						result.body = result.body.replace(
							"<!-- {{editor_WYSIWYG}} //-->",
							wysiwygContent
								? "<div data-editable data-name=\"content\">" + wysiwygContent + "</div>"
								: ""
						);
					} else {
						result.body = result.body.replace(
							"<!-- {{editor_WYSIWYG}} //-->",
							""
						);
					}
					// set page data into result
					result.data = page;
					return result;
				})
				.catch(err => {
					this.logger.error("pages processPageWysiwygContent() Error:", err);
					return err;
				})
				.then(result => {
					return this.processPageDetailResult(ctx, result);
				})
				.then(result => {
					let resultWithFunctions = self.checkAndRunPageFunctions(ctx, result.data, ctx.params.lang);
					if (resultWithFunctions && typeof resultWithFunctions.then == "function") {
						return resultWithFunctions.then(functions => {
							result.data.functions = functions;
							return result;
						});
					} else {
						result.data.functions = [];
						return result;
					}
				});
		},



		/**
		 * Process related data for displaying:
		 * - categories
		 * - pages
		 * - related items
		 * - urls
		 * 
		 * @param {Object} ctx 
		 * @param {Object} result 
		 */
		processPageDetailResult(ctx, result) {
			const nonBlank = (list) => {
				if (!Array.isArray(list)) {
					return [];
				}
				return list.filter((item) => typeof item === "string" && item.trim() !== "");
			};

			// preparing to get parent category for breadcrumbs
			// blank placeholders such as [""] are not categories
			let category = null;
			const staticCategories = nonBlank(result.staticData && result.staticData.categories);
			const hasStaticCategories = staticCategories.length > 0;
			if (hasStaticCategories) {
				category = staticCategories[0];
			}
			const dynamicCategories = nonBlank(result.data && result.data.categories);
			const hasCategories = dynamicCategories.length > 0;
			if (hasCategories) {
				category = dynamicCategories[0];
			}
			if (typeof result.global === "undefined") {
				result.global = {};
			}
			result.global.usedCategories = hasStaticCategories ? "static" : "dynamic";
			result.global.parentCategorySlug = category;
			//
			let pagesTemp = [];
			// check what pages will be used; blank placeholders are not related pages
			const staticPages = nonBlank(result.staticData && result.staticData.pages);
			const hasStaticPages = staticPages.length > 0;
			if (hasStaticPages) {
				pagesTemp = staticPages;
			}
			const dynamicPages = nonBlank(result.data && result.data.pages);
			const hasPages = dynamicPages.length > 0;
			if (hasPages) {
				pagesTemp = dynamicPages;
			}
			// fill related items
			let pages = [];
			let categories = [];
			let urls = [];
			if (pagesTemp.length > 0) {
				pagesTemp.forEach(p => {
					if (p.substring(0, 8) == "https://" || p.substring(0, 7) == "http://" || p.substring(0, 7) == "./" || p.charAt(0) == "/") {
						urls.push(p);
					} else if (p.charAt(0) == ":") {
						categories.push(p.substring(1));
					} else {
						pages.push(p);
					}
				});
			}
			//
			const categoryPath = typeof category === "string" ? category.trim() : "";
			// categories.detail requires a path of at least 3 characters
			if (ctx.params.category && categoryPath.length >= 3 && (hasStaticCategories || hasCategories)) {
				return ctx.call("categories.detail", {
					categoryPath,
					type: "pages"
				})
					.then(parentCategoryDetail => {
						result = this.pageGlobalResultHelper_ParentCat(
							result,
							parentCategoryDetail,
							[hasCategories, hasStaticCategories]
						);
						// get related pages
						return ctx.call("pages.find", {
							"query": {
								"slug": { "$in": pages }
							}
						})
							.then(relatedPages => {
								result.global.relatedPage = pages;
								result.global.relatedPageObjects = relatedPages;
								// get related categories
								return ctx.call("categories.find", {
									"query": {
										"slug": { "$in": categories }
									}
								})
									.then(relatedCategories => {
										result.global.relatedCat = categories;
										result.global.relatedCatObjects = relatedCategories;
										// urls
										result.global.relatedUrls = urls;
										return result;
									});
								//return result;
							});
					});
			} else {
				return this.pageGlobalResultHelper_ParentCat(
					result,
					null,
					[hasCategories, hasStaticCategories]
				);
			}
		},




		/**
		 * Resolve product slider placeholders.
		 * Supports exact orderCodes and keyword tokens: latest-N, bestsellers-N, or {tag}-N.
		 *
		 * @param {*} ctx
		 * @param {string[]} orderCodes
		 * @returns {Promise<{ name: string, data: Array, template: string }>}
		 */
		getProductsById(ctx, orderCodes) {
			const parsed = this.parseProductSliderTokens(orderCodes);
			return this.resolveProductSliderProducts(ctx, parsed)
				.then(products => this.enrichProductsWithCategories(ctx, products));
		},

		/**
		 * Split orderCodes into exact codes and keyword-N tokens.
		 * @param {string[]} orderCodes
		 * @returns {{ sequence: Array, exactCodes: string[] }}
		 */
		parseProductSliderTokens(orderCodes) {
			const sequence = [];
			const exactCodes = [];
			const codes = Array.isArray(orderCodes) ? orderCodes : [];

			for (const raw of codes) {
				const code = String(raw ?? "").trim();
				if (!code) {
					continue;
				}
				const match = code.match(KEYWORD_TOKEN_RE);
				if (match) {
					const keyword = match[1].toLowerCase();
					const count = Number.parseInt(match[2], 10);
					if (
						Number.isFinite(count) &&
						count >= 1 &&
						count <= MAXIMUM_KEYWORD_COUNT
					) {
						sequence.push({ type: "keyword", keyword, count });
						continue;
					}
				}
				sequence.push({ type: "exact", code });
				exactCodes.push(code);
			}

			return { sequence, exactCodes };
		},

		/**
		 * Fetch products for a slider keyword token.
		 * @param {*} ctx
		 * @param {string} keyword
		 * @param {number} count
		 * @returns {Promise<Array>}
		 */
		fetchKeywordProducts(ctx, keyword, count) {
			const and = [
				{
					"$or": [
						{ "activity.start": { "$exists": false } },
						{ "activity.start": null },
						{ "activity.start": { "$lte": new Date() } }
					]
				},
				{
					"$or": [
						{ "activity.end": { "$exists": false } },
						{ "activity.end": null },
						{ "activity.end": { "$gte": new Date() } }
					]
				},
				{
					"$or": [
						{ "stockAmount": { "$gte": 0 } },
						{ "stockAmount": -1 }
					]
				}
			];

			let sort = "-dates.dateCreated";
			if (keyword === "bestsellers") {
				sort = "-data.stats.orderedNum";
			} else if (!PRODUCT_SLIDER_SPECIAL_KEYWORDS.has(keyword)) {
				// User-defined tags: sale, toppick, bestoffer, ...
				and.push({ "data.tags": keyword });
			}

			return ctx.call("products.find", {
				query: { "$and": and },
				sort,
				limit: count
			}).then(products => Array.isArray(products) ? products : []);
		},

		/**
		 * Resolve exact + keyword queries and merge in token order (dedupe by _id).
		 * @param {*} ctx
		 * @param {{ sequence: Array, exactCodes: string[] }} parsed
		 * @returns {Promise<Array>}
		 */
		resolveProductSliderProducts(ctx, parsed) {
			const jobs = {};

			if (parsed.exactCodes.length > 0) {
				jobs.exact = ctx.call("products.find", {
					query: { orderCode: { "$in": parsed.exactCodes } },
					limit: Math.min(100, Math.max(parsed.exactCodes.length, 1))
				}).then(products => Array.isArray(products) ? products : []);
			}

			for (const step of parsed.sequence) {
				if (step.type !== "keyword") {
					continue;
				}
				const key = `${step.keyword}-${step.count}`;
				if (!jobs[key]) {
					jobs[key] = this.fetchKeywordProducts(ctx, step.keyword, step.count);
				}
			}

			const entries = Object.keys(jobs);
			if (entries.length === 0) {
				return Promise.resolve([]);
			}

			return Promise.all(entries.map(key => jobs[key].then(result => [key, result])))
				.then(resolved => {
					const map = {};
					for (const [key, products] of resolved) {
						map[key] = products;
					}

					const exactByCode = {};
					for (const product of (map.exact || [])) {
						if (product?.orderCode != null) {
							exactByCode[String(product.orderCode)] = product;
						}
					}

					const seen = new Set();
					const merged = [];
					const pushUnique = (product) => {
						if (!product?._id) {
							return;
						}
						const id = String(product._id);
						if (seen.has(id)) {
							return;
						}
						seen.add(id);
						merged.push(product);
					};

					for (const step of parsed.sequence) {
						if (step.type === "exact") {
							pushUnique(exactByCode[step.code]);
						} else {
							const key = `${step.keyword}-${step.count}`;
							for (const product of (map[key] || [])) {
								pushUnique(product);
							}
						}
					}

					return merged;
				});
		},

		/**
		 * Apply priceByUser and attach categoriesData (existing getProductsById enrichment).
		 * @param {*} ctx
		 * @param {Array} products
		 * @returns {Promise<{ name: string, data: Array, template: string }>}
		 */
		enrichProductsWithCategories(ctx, products) {
			const self = this;
			const list = Array.isArray(products) ? products : [];

			if (list.length === 0) {
				return Promise.resolve({
					name: "getProductsById",
					data: list,
					template: "ProductBox"
				});
			}

			const categoriesSlugs = [];
			list.forEach((product, i) => {
				list[i] = self.priceByUser(product, ctx.meta.user);
				if (product.categories && product.categories.length > 0) {
					categoriesSlugs.push(...product.categories);
				}
			});

			if (categoriesSlugs.length === 0) {
				for (const element of list) {
					element.categoriesData = {};
				}
				return Promise.resolve({
					name: "getProductsById",
					data: list,
					template: "ProductBox"
				});
			}

			return ctx.call("categories.findActive", {
				query: {
					pathSlug: { "$in": categoriesSlugs }
				}
			}).then(categories => {
				const catSlugsMap = {};
				for (let i = 0; i < (categories || []).length; i++) {
					catSlugsMap[categories[i].pathSlug] = categories[i];
				}
				for (const element of list) {
					element.categoriesData = {};
					const cats = element.categories || [];
					for (let j = 0; j < cats.length; j++) {
						const catKey = cats[j];
						element.categoriesData[catKey] = catSlugsMap[catKey];
					}
				}
				return {
					name: "getProductsById",
					data: list,
					template: "ProductBox"
				};
			});
		},

	}

};
