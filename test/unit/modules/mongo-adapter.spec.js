"use strict";

require("dotenv").config();

const { ObjectId } = require("mongodb");
const MongoDbAdapter = require("../../../modules/mongo-adapter");

const TEST_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/stretchshop_test";
const HEX_ID = "5c8183d176feb5cd4f7573ff";

function createLogger() {
	return {
		info() {},
		warn() {},
		error() {},
		debug() {},
	};
}

describe("mongo-adapter helpers", () => {
	const adapter = new MongoDbAdapter(TEST_URI);

	it("converts 24-char hex ids and leaves other values unchanged", () => {
		const converted = adapter.stringToObjectID(HEX_ID);
		expect(converted).toBeInstanceOf(ObjectId);
		expect(converted.toHexString()).toBe(HEX_ID);
		expect(adapter.stringToObjectID("short")).toBe("short");
		expect(adapter.stringToObjectID(converted)).toBe(converted);
	});

	it("stringifies ObjectIds and transforms custom id fields", () => {
		const id = ObjectId.createFromHexString(HEX_ID);
		expect(adapter.objectIDToString(id)).toBe(HEX_ID);
		expect(adapter.entityToObject({ _id: id, slug: "a" })).toEqual({ _id: HEX_ID, slug: "a" });

		const saved = adapter.beforeSaveTransformID({ id: HEX_ID, name: "n" }, "id");
		expect(saved._id).toBeInstanceOf(ObjectId);
		expect(saved.id).toBeUndefined();

		const retrieved = adapter.afterRetrieveTransformID({ _id: id, name: "n" }, "id");
		expect(retrieved).toEqual({ id: HEX_ID, name: "n" });
	});

	it("parses moleculer-db sort strings and arrays", () => {
		expect(adapter.transformSort("-price name")).toEqual({ price: -1, name: 1 });
		expect(adapter.transformSort(["-dates.dateCreated", "slug"])).toEqual({
			"dates.dateCreated": -1,
			slug: 1,
		});
	});

	it("requires a collection name on the service schema", () => {
		expect(() => adapter.init({}, { schema: {} })).toThrow(/collection/);
	});
});

describe("mongo-adapter against MongoDB", () => {
	const collectionName = `adapter_test_${Date.now()}`;
	let adapter;

	beforeAll(async () => {
		adapter = new MongoDbAdapter(TEST_URI);
		adapter.init({}, {
			schema: { collection: collectionName },
			logger: createLogger(),
		});
		await adapter.connect();
		await adapter.clear();
	});

	afterAll(async () => {
		if (adapter?.collection) {
			await adapter.collection.drop().catch(() => {});
		}
		if (adapter) {
			await adapter.disconnect();
		}
	});

	it("inserts, finds, updates with Mongo operators, and removes", async () => {
		const inserted = await adapter.insert({
			slug: "alpha",
			price: 10,
			stats: { n: 1 },
		});
		expect(inserted._id).toBeDefined();
		expect(inserted.slug).toBe("alpha");

		const byQuery = await adapter.findOne({ slug: "alpha" });
		expect(byQuery.price).toBe(10);

		const byId = await adapter.findById(inserted._id);
		expect(byId.slug).toBe("alpha");

		const updated = await adapter.updateById(inserted._id, {
			$inc: { "stats.n": 2 },
			$set: { price: 12 },
		});
		expect(updated.price).toBe(12);
		expect(updated.stats.n).toBe(3);

		const unset = await adapter.updateById(inserted._id, {
			$unset: { price: "" },
		});
		expect(unset.price).toBeUndefined();

		const removed = await adapter.removeById(inserted._id);
		expect(removed.slug).toBe("alpha");
		expect(await adapter.findById(inserted._id)).toBeNull();
	});

	it("supports find filters, count, insertMany, updateMany, and native collection access", async () => {
		await adapter.insertMany([
			{ slug: "b", price: 3, group: "g" },
			{ slug: "c", price: 1, group: "g" },
			{ slug: "d", price: 2, group: "h" },
		]);

		const found = await adapter.find({
			query: { group: "g" },
			sort: "-price",
			limit: 1,
		});
		expect(found).toHaveLength(1);
		expect(found[0].slug).toBe("b");

		expect(await adapter.count({ query: { group: "g" } })).toBe(2);

		const ids = (await adapter.find({ query: { group: "g" } })).map((doc) => doc._id);
		expect(await adapter.findByIds(ids)).toHaveLength(2);

		expect(await adapter.updateMany({ group: "g" }, { $set: { flag: true } })).toBe(2);
		expect(await adapter.collection.distinct("group")).toEqual(expect.arrayContaining(["g", "h"]));

		const aggregated = await adapter.collection.aggregate([
			{ $match: { group: "g" } },
			{ $group: { _id: null, min: { $min: "$price" }, max: { $max: "$price" } } },
		]).toArray();
		expect(aggregated[0]).toMatchObject({ min: 1, max: 3 });

		expect(await adapter.removeMany({ group: "g" })).toBe(2);
		expect(await adapter.count({ query: {} })).toBe(1);
	});
});
