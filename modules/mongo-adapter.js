// @ts-check
"use strict";


const os = require("os");
const { ServiceSchemaError } = require("moleculer").Errors;
const { MongoClient, ObjectId } = require("mongodb");

const HEX_ID = /^[a-fA-F0-9]{24}$/;

/**
 * moleculer-db Mongo adapter for MongoDB Node driver 6/7/8.
 * Keeps the StretchShop / moleculer-db call signatures:
 * findOne(query), updateById(id, mongoUpdate), removeById -> deleted document.
 */
class MongoDbAdapter {

	/**
	 * @param {string} uri
	 * @param {Record<string, any>} [opts] MongoClient options
	 * @param {string} [dbName]
	 */
	constructor(uri, opts, dbName) {
		this.uri = uri;
		this.opts = Object.assign({}, opts);
		this.broker = null;
		this.service = null;
		this.client = null;
		this.db = null;
		this.collection = null;
		// Driver 7.6+ loads `os` via dynamic import, which Jest's CJS VM rejects.
		if (!this.opts.runtimeAdapters) {
			this.opts.runtimeAdapters = { os };
		}
		this.dbName = dbName;
	}

	/**
	 * @param {import("moleculer").ServiceBroker} broker
	 * @param {import("moleculer").Service} service
	 */
	init(broker, service) {
		this.broker = broker;
		this.service = service;

		if (!this.service.schema.collection) {
			throw new ServiceSchemaError("Missing `collection` definition in schema of service!", this.service);
		}
	}

	/**
	 * @returns {Promise<void>}
	 */
	async connect() {
		this.client = new MongoClient(this.uri, this.opts);
		await this.client.connect();
		this.db = this.dbName ? this.client.db(this.dbName) : this.client.db();
		this.collection = this.db.collection(this.service.schema.collection);

		this.service.logger.info("MongoDB adapter has connected successfully.");

		if (typeof this.client.on === "function") {
			this.client.on("close", () => this.service.logger.warn("MongoDB adapter has disconnected."));
			this.client.on("error", (/** @type {Error} */ err) => this.service.logger.error("MongoDB error.", err));
		}
	}

	/**
	 * @returns {Promise<void>}
	 */
	async disconnect() {
		if (this.client) {
			await this.client.close();
			this.client = null;
			this.db = null;
			this.collection = null;
		}
	}

	/**
	 * @param {Record<string, any>} filters
	 * @returns {Promise<any[]>}
	 */
	find(filters) {
		return this.createCursor(filters, false).toArray();
	}

	/**
	 * Find an entity by raw Mongo query.
	 *
	 * @param {Record<string, any>} query
	 * @returns {Promise<Object|null>}
	 */
	findOne(query) {
		return this.collection.findOne(/** @type {any} */ (query));
	}

	/**
	 * @param {String|ObjectId} _id
	 * @returns {Promise<Object|null>}
	 */
	findById(_id) {
		return this.collection.findOne(/** @type {any} */ ({ _id: this.stringToObjectID(_id) }));
	}

	/**
	 * @param {any[]} idList
	 * @returns {Promise<any[]>}
	 */
	findByIds(idList) {
		return this.collection.find(/** @type {any} */ ({
			_id: {
				$in: idList.map(id => this.stringToObjectID(id))
			}
		})).toArray();
	}

	/**
	 * @param {Record<string, any>} [filters={}]
	 * @returns {Promise<Number>}
	 */
	count(filters = {}) {
		return this.createCursor(filters, true);
	}

	/**
	 * @param {Record<string, any>} entity
	 * @returns {Promise<Object|undefined>}
	 */
	async insert(entity) {
		const res = await this.collection.insertOne(entity);
		if (res.acknowledged && res.insertedId != null) {
			if (entity._id == null) {
				entity._id = res.insertedId;
			}
			return entity;
		}
	}

	/**
	 * @param {any[]} entities
	 * @returns {Promise<any[]>}
	 */
	async insertMany(entities) {
		const res = await this.collection.insertMany(entities);
		if (res.acknowledged && res.insertedIds) {
			entities.forEach((entity, index) => {
				if (entity._id == null && res.insertedIds[index] != null) {
					entity._id = res.insertedIds[index];
				}
			});
		}
		return entities;
	}

	/**
	 * @param {Record<string, any>} query
	 * @param {Record<string, any>} update
	 * @returns {Promise<Number>}
	 */
	async updateMany(query, update) {
		const res = await this.collection.updateMany(query, update);
		return res.modifiedCount;
	}

	/**
	 * Update by ID with a raw Mongo update document (`$set`, `$inc`, `$unset`, …).
	 *
	 * @param {String|ObjectId} _id
	 * @param {Record<string, any>} update
	 * @returns {Promise<Object|null>}
	 */
	updateById(_id, update) {
		return this.collection.findOneAndUpdate(
			{ _id: /** @type {any} */ (this.stringToObjectID(_id)) },
			update,
			{ returnDocument: "after" }
		);
	}

	/**
	 * @param {Record<string, any>} query
	 * @returns {Promise<Number>}
	 */
	async removeMany(query) {
		const res = await this.collection.deleteMany(query);
		return res.deletedCount;
	}

	/**
	 * @param {String|ObjectId} _id
	 * @returns {Promise<Object|null>}
	 */
	removeById(_id) {
		return this.collection.findOneAndDelete({ _id: /** @type {any} */ (this.stringToObjectID(_id)) });
	}

	/**
	 * @returns {Promise<Number>}
	 */
	async clear() {
		const res = await this.collection.deleteMany({});
		return res.deletedCount;
	}

	/**
	 * @param {Record<string, any>} entity
	 * @returns {Record<string, any>}
	 */
	entityToObject(entity) {
		/** @type {Record<string, any>} */
		const json = Object.assign({}, entity);
		if (entity._id) {
			json._id = this.objectIDToString(entity._id);
		}
		return json;
	}

	/**
	 * @param {Record<string, any>} params
	 * @param {boolean} isCounting
	 * @returns {any}
	 */
	createCursor(params, isCounting) {
		const collection = this.collection;

		if (!params) {
			return isCounting ? collection.countDocuments({}) : collection.find({});
		}

		let query = params.query || {};
		let cursor;

		if (typeof params.search === "string" && params.search !== "") {
			query = Object.assign({}, query, {
				$text: {
					$search: params.search
				}
			});
			if (isCounting) {
				return collection.countDocuments(query);
			}
			cursor = collection.find(query);
			cursor.project({ _score: { $meta: "textScore" } });
			cursor.sort({ _score: { $meta: "textScore" } });
		} else if (isCounting) {
			return collection.countDocuments(query);
		} else {
			cursor = collection.find(query);
			if (params.sort) {
				const sort = this.transformSort(params.sort);
				if (sort) {
					cursor.sort(sort);
				}
			}
		}

		if (typeof params.offset === "number" && params.offset > 0) {
			cursor.skip(params.offset);
		}

		if (typeof params.limit === "number" && params.limit > 0) {
			cursor.limit(params.limit);
		}

		return cursor;
	}

	/**
	 * @param {String|Array<String>|Object} paramSort
	 * @returns {Record<string, any>}
	 */
	transformSort(paramSort) {
		let sort = paramSort;
		if (typeof sort === "string") {
			sort = sort.replace(/,/, " ").split(" ");
		}

		if (Array.isArray(sort)) {
			/** @type {Record<string, number>} */
			const sortObj = {};
			sort.forEach(s => {
				if (s.startsWith("-")) {
					sortObj[s.slice(1)] = -1;
				} else {
					sortObj[s] = 1;
				}
			});
			return sortObj;
		}

		return sort;
	}

	/**
	 * @param {String|ObjectId} id
	 * @returns {String|ObjectId}
	 */
	stringToObjectID(id) {
		if (typeof id === "string" && HEX_ID.test(id)) {
			return ObjectId.createFromHexString(id);
		}
		return id;
	}

	/**
	 * @param {ObjectId|String} id
	 * @returns {String|ObjectId}
	 */
	objectIDToString(id) {
		if (id && typeof (/** @type {any} */ (id).toHexString) === "function") {
			return (/** @type {any} */ (id)).toHexString();
		}
		return id;
	}

	/**
	 * @param {Record<string, any>} entity
	 * @param {string} idField
	 * @returns {Record<string, any>}
	 */
	beforeSaveTransformID(entity, idField) {
		/** @type {Record<string, any>} */
		const newEntity = Object.assign({}, entity);

		if (idField !== "_id" && entity[idField] !== undefined) {
			newEntity._id = this.stringToObjectID(newEntity[idField]);
			delete newEntity[idField];
		}

		return newEntity;
	}

	/**
	 * @param {Record<string, any>} entity
	 * @param {string} idField
	 * @returns {Record<string, any>}
	 */
	afterRetrieveTransformID(entity, idField) {
		if (idField !== "_id") {
			entity[idField] = this.objectIDToString(entity._id);
			delete entity._id;
		}
		return entity;
	}
}

module.exports = MongoDbAdapter;
