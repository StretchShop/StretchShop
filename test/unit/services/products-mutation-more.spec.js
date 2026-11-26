"use strict";

const fs = require("fs");
const { MoleculerClientError } = require("moleculer").Errors;
const HelpersMixin = require("../../../mixins/helpers.mixin");
const mutationMixin = require("../../../services/products/mixins/products.actions.mutation.mixin");

jest.spyOn(fs, "rmSync").mockImplementation(() => undefined);

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		stringChunk: HelpersMixin.methods.stringChunk,
		fixStringToId: (id) => id,
		resolveImportEntity: jest.fn().mockResolvedValue(null),
		importProductAction: jest.fn().mockResolvedValue({ slug: "item" }),
		getRequestData: jest.fn().mockReturnValue("/products"),
		rebuildProductChunks: jest.fn((products) => products.map((p) => ({ ...p, rebuilt: true }))),
		settings: { paths: { assets: "/tmp" } },
		adapter: {
			findById: jest.fn(),
			find: jest.fn(),
		},
		...extra,
	};
}

describe("products mutation extras", () => {
	it("import rejects non-admin users", async () => {
		const service = createService();
		await expect(
			mutationMixin.actions.import.handler.call(service, {
				meta: { user: { type: "user" } },
				params: { products: [{ id: "p1" }] },
			})
		).rejects.toMatchObject({ code: 403 });
	});

	it("delete rejects non-admin users", async () => {
		const service = createService();
		await expect(
			mutationMixin.actions.delete.handler.call(service, {
				meta: { user: { type: "user" } },
				params: { products: [{ id: "p1" }] },
			})
		).rejects.toMatchObject({ code: 403 });
	});

	it("checkAuthor returns true when publisher matches", async () => {
		const service = createService();
		service.adapter.find.mockResolvedValue([{ orderCode: "ABC" }]);
		const result = await mutationMixin.actions.checkAuthor.handler.call(service, {
			params: { data: { orderCode: "ABC", publisher: "pub@example.com" } },
		});
		expect(result).toBe(true);
	});

	it("checkAuthor returns false without required fields", async () => {
		const service = createService();
		const result = await mutationMixin.actions.checkAuthor.handler.call(service, {
			params: { data: {} },
		});
		expect(result).toBe(false);
	});

	it("rebuildProductPriceLevels rejects non-admins", async () => {
		const service = createService();
		await expect(
			mutationMixin.actions.rebuildProductPriceLevels.handler.call(service, {
				params: { id: "p1" },
				meta: { user: { type: "user" } },
				call: jest.fn(),
			})
		).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("rebuildProductPriceLevels returns rebuilt product for admin", async () => {
		const service = createService();
		const ctx = {
			params: { id: "p1" },
			meta: { user: { type: "admin" } },
			call: jest.fn().mockResolvedValue({ products: [{ _id: "p1", price: 10 }] }),
		};
		const result = await mutationMixin.actions.rebuildProductPriceLevels.handler.call(service, ctx);
		expect(result).toEqual({ _id: "p1", price: 10 });
	});

	it("rebuildProducts concatenates rebuilt chunks", async () => {
		const service = createService();
		const ctx = {
			params: { limit: 2, ids: ["p1", "p2"] },
			call: jest.fn((action) => {
				if (action === "products.count") {
					return Promise.resolve(2);
				}
				if (action === "products.find") {
					return Promise.resolve([{ _id: "p1" }, { _id: "p2" }]);
				}
				return Promise.resolve(null);
			}),
		};
		const result = await mutationMixin.actions.rebuildProducts.handler.call(service, ctx);
		expect(result.count).toBe(2);
		expect(result.products).toEqual([
			{ _id: "p1", rebuilt: true },
			{ _id: "p2", rebuilt: true },
		]);
	});

	it("updateProductImage no-ops without gallery params", async () => {
		const service = createService();
		const result = await mutationMixin.actions.updateProductImage.handler.call(service, {
			params: { data: {}, params: {} },
			meta: {},
		});
		expect(result).toBeUndefined();
	});
});
