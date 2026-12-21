"use strict";

const os = require("os");
const { ServiceSchemaError } = require("moleculer").Errors;
const { MongoClient, ObjectId } = require("mongodb");

const HEX_ID = /^[a-fA-F0-9]{24}$/;

/**
 * moleculer-db Mongo adapter for MongoDB Node driver 6/7.
 * Keeps the StretchShop / moleculer-db call signatures:
 * findOne(query), updateById(id, mongoUpdate), removeById -> deleted document.
 */
class MongoDbAdapter {

	/**
	 * @param {String} uri
	 * @param {Object?} opts MongoClient options
	 * @param {String?} dbName
	 */
	constructor(uri, opts, dbName) {
		this.uri = uri;
		this.opts = Object.assign({}, opts);
		// Driver 7.6+ loads `os` via dynamic import, which Jest's CJS VM rejects.
		if (!this.opts.runtimeAdapters) {
			this.opts.runtimeAdapters = { os };
		}
		this.dbName = dbName;
	}

	/**
	 * @param {ServiceBroker} broker
	 * @param {Service} service
	 */
	init(broker, service) {
		this.broker = broker;
		this.service = service;

		if (!this.service.schema.collection) {
			throw new ServiceSchemaError("Missing `collection` definition in schema of service!");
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
			this.client.on("error", err => this.service.logger.error("MongoDB error.", err));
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
	 * @param {Object} filters
	 * @returns {Promise<Array>}
	 */
	find(filters) {
		return this.createCursor(filters, false).toArray();
	}

	/**
	 * Find an entity by raw Mongo query.
	 *
	 * @param {Object} query
	 * @returns {Promise<Object|null>}
	 */
	findOne(query) {
		return this.collection.findOne(query);
	}

	/**
	 * @param {String|ObjectId} _id
	 * @returns {Promise<Object|null>}
	 */
	findById(_id) {
		return this.collection.findOne({ _id: this.stringToObjectID(_id) });
	}

	/**
	 * @param {Array} idList
	 * @returns {Promise<Array>}
	 */
	findByIds(idList) {
		return this.collection.find({
			_id: {
				$in: idList.map(id => this.stringToObjectID(id))
			}
		}).toArray();
	}

	/**
	 * @param {Object} [filters={}]
	 * @returns {Promise<Number>}
	 */
	count(filters = {}) {
		return this.createCursor(filters, true);
	}

	/**
	 * @param {Object} entity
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
	 * @param {Array} entities
	 * @returns {Promise<Array>}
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
	 * @param {Object} query
	 * @param {Object} update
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
	 * @param {Object} update
	 * @returns {Promise<Object|null>}
	 */
	updateById(_id, update) {
		return this.collection.findOneAndUpdate(
			{ _id: this.stringToObjectID(_id) },
			update,
			{ returnDocument: "after" }
		);
	}

	/**
	 * @param {Object} query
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
		return this.collection.findOneAndDelete({ _id: this.stringToObjectID(_id) });
	}

	/**
	 * @returns {Promise<Number>}
	 */
	async clear() {
		const res = await this.collection.deleteMany({});
		return res.deletedCount;
	}

	/**
	 * @param {Object} entity
	 * @returns {Object}
	 */
	entityToObject(entity) {
		const json = Object.assign({}, entity);
		if (entity._id) {
			json._id = this.objectIDToString(entity._id);
		}
		return json;
	}

	/**
	 * @param {Object} params
	 * @param {Boolean} isCounting
	 * @returns {Promise|FindCursor}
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
	 * @returns {Object}
	 */
	transformSort(paramSort) {
		let sort = paramSort;
		if (typeof sort === "string") {
			sort = sort.replace(/,/, " ").split(" ");
		}

		if (Array.isArray(sort)) {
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
		if (id && typeof id.toHexString === "function") {
			return id.toHexString();
		}
		return id;
	}

	/**
	 * @param {Object} entity
	 * @param {String} idField
	 * @returns {Object}
	 */
	beforeSaveTransformID(entity, idField) {
		const newEntity = Object.assign({}, entity);

		if (idField !== "_id" && entity[idField] !== undefined) {
			newEntity._id = this.stringToObjectID(newEntity[idField]);
			delete newEntity[idField];
		}

		return newEntity;
	}

	/**
	 * @param {Object} entity
	 * @param {String} idField
	 * @returns {Object}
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
