// @ts-check
"use strict";


const path = require("path");
const mkdir = require("mkdirp").sync;

const DbService	= require("moleculer-db");
// const DbService	= require("@stretchshop/moleculer-db");

/**
 * @typedef {import("moleculer").Service & {
 *   adapter: import("../types/moleculer").StretchShopDbAdapter,
 *   clearCache?: () => Promise<any>,
 *   idToString: (id: any) => any,
 *   isObjectIdLike: (value: any) => boolean,
 *   sanitizeForMongoUpdate: (value: any) => any,
 *   fixStringToId: (idString: any) => any,
 *   fixRequestIds: (request: any, idAnalysis?: boolean) => any
 * }} DbServiceThis
 */

/**
 * @param {string} collection
 */
module.exports = function(collection) {
	if (process.env.MONGO_URI) {
		// Mongo adapter (driver 8+, MongoDB 7 and later)
		const MongoAdapter = require("../modules/mongo-adapter");

		return {
			mixins: [DbService],
			adapter: new MongoAdapter(process.env.MONGO_URI),
			collection,
			methods: {
				/**
				 * @this {DbServiceThis}
				 * @param {any} idString
				 */
				fixStringToId(idString) {
					if ( typeof this.adapter.stringToObjectID !== "undefined" ) {
						return this.adapter.stringToObjectID(idString);
					}
					return idString;
				},

				/**
				 * @this {DbServiceThis}
				 * @param {any} id
				 * @returns {any}
				 */
				idToString(id) {
					if (id == null || id === "") {
						return id;
					}
					if (typeof id === "string") {
						return id;
					}
					if (Array.isArray(id)) {
						return this.idToString(id[0]);
					}
					if (id.$oid) {
						return id.$oid;
					}
					if (id._bsontype && id.id != null) {
						if (typeof id.id === "string") {
							return id.id;
						}
						if (typeof id.id === "object") {
							const idData = id.id.data || id.id;
							if (Buffer.isBuffer(idData)) {
								return idData.toString("hex");
							}
							const bytes = [];
							for (let i = 0; i < 12; i++) {
								bytes.push(idData[i] ?? idData[String(i)]);
							}
							return Buffer.from(bytes).toString("hex");
						}
					}
					if (typeof id.toHexString === "function") {
						return id.toHexString();
					}
					return String(id);
				},

				/**
				 * @param {any} value
				 * @returns {boolean}
				 */
				isObjectIdLike(value) {
					return value != null && typeof value === "object" &&
						(value._bsontype === "ObjectID" || value._bsontype === "ObjectId" ||
							(typeof value.toHexString === "function" && value.id != null));
				},

				/**
				 * @this {DbServiceThis}
				 * @param {any} value
				 * @returns {any}
				 */
				sanitizeForMongoUpdate(value) {
					if (value == null) {
						return value;
					}
					if (typeof value === "bigint") {
						const asNumber = Number(value);
						return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
					}
					if (typeof value !== "object") {
						return value;
					}
					if (value instanceof Date) {
						return value;
					}
					if (Array.isArray(value)) {
						if (value.length === 1 && this.isObjectIdLike(value[0])) {
							return this.idToString(value[0]);
						}
						return value.map(v => this.sanitizeForMongoUpdate(v));
					}
					if (this.isObjectIdLike(value)) {
						return this.idToString(value);
					}
					/** @type {Record<string, any>} */
					const sanitized = {};
					Object.keys(value).forEach(key => {
						sanitized[key] = this.sanitizeForMongoUpdate(value[key]);
					});
					return sanitized;
				},

				/**
				 * @this {DbServiceThis}
				 * @param {any} request
				 * @param {boolean} [idAnalysis]
				 * @returns {any}
				 */
				fixRequestIds(request, idAnalysis) {
					let self = this;
					const regex = /^[a-fA-F0-9]{24}$/; // MongoDb ObjectId.toString() has 24 characters
					idAnalysis = (typeof idAnalysis !== "undefined") ?  idAnalysis : false;
				
					if (request) {
						// if request is array, for values and fix any _id
						if ( request.constructor === Array && request.length > 0) {
							request.forEach( (v, i) => {
								if (v.constructor === String && regex.test(/** @type {string} */ (v))) {
									request[i] = self.fixStringToId(v);
								} else if (request[i].constructor === Array || request[i].constructor === Object ) {
									request[i] = self.fixRequestIds(request[i], idAnalysis);
								}
							});
						} else 
						// if request is object, look keys and fix any for _id
						if ( request.constructor === Object && Object.keys(request).length > 0) {
							Object.keys(request).forEach(k => {
								if (typeof request[k] !== "undefined" && request[k] !== null) {
									if (idAnalysis && request[k].constructor === String && regex.test(/** @type {string} */ (request[k]))) {
										request[k] = self.fixStringToId(request[k]);
									} else if (k === "_id") {
										request[k] = self.fixRequestIds(request[k], true);
									} else if (request[k].constructor === Array || request[k].constructor === Object ) {
										request[k] = self.fixRequestIds(request[k], idAnalysis);
									}
								} else {
									// delete request[k]; // if value is null
								}
							});
						} else 
						// string
						if (request.constructor === String && regex.test(/** @type {string} */ (request))) {
							request = self.fixStringToId(request);
						}
					}
					
					return request;
				}
			}
		};
	}

	// --- NeDB fallback DB adapter

	// Create data folder
	mkdir(path.resolve("./data"));

	return {
		mixins: [DbService],
		adapter: new DbService.MemoryAdapter({ filename: `./data/${collection}.db` }),

		methods: {
			/**
			 * @this {DbServiceThis}
			 * @param {string} type
			 * @param {any} json
			 * @param {import("moleculer").Context} ctx
			 */
			entityChanged(type, json, ctx) {
				return this.clearCache().then(() => {
					const eventName = `${this.name}.entity.${type}`;
					this.broker.emit(eventName, { meta: ctx.meta, entity: json });
				});
			},
			/**
			 * @param {any} idString
			 */
			fixStringToId(idString) {
				return idString;
			},
			/**
			 * @this {DbServiceThis}
			 * @param {any} id
			 * @returns {any}
			 */
			idToString(id) {
				if (id == null || id === "") {
					return id;
				}
				if (typeof id === "string") {
					return id;
				}
				if (Array.isArray(id)) {
					return this.idToString(id[0]);
				}
				return String(id);
			},
			isObjectIdLike() {
				return false;
			},
			/**
			 * @this {DbServiceThis}
			 * @param {any} value
			 * @returns {any}
			 */
			sanitizeForMongoUpdate(value) {
				if (value == null) {
					return value;
				}
				if (typeof value === "bigint") {
					const asNumber = Number(value);
					return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
				}
				if (typeof value !== "object") {
					return value;
				}
				if (value instanceof Date) {
					return value;
				}
				if (Array.isArray(value)) {
					return value.map(v => this.sanitizeForMongoUpdate(v));
				}
				/** @type {Record<string, any>} */
				const sanitized = {};
				Object.keys(value).forEach(key => {
					sanitized[key] = this.sanitizeForMongoUpdate(value[key]);
				});
				return sanitized;
			}
		}
	};
};
