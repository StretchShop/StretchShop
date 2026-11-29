"use strict";

jest.mock("cross-fetch", () => jest.fn());
jest.mock("fs-extra", () => ({
	unlink: jest.fn((filePath, cb) => cb(null)),
}));

const fetch = require("cross-fetch");
const fs = require("fs-extra");
const { MoleculerClientError } = require("moleculer").Errors;
const HelpersMixin = require("../../../mixins/helpers.mixin");
const adminMethods = require("../../../services/users/methods/admin.methods");
const assetsMethods = require("../../../services/users/methods/assets.methods");

function createAdminService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		fixStringToId: (id) => id,
		prepareForUpdate: (object) => {
			const copy = { ...object };
			delete copy._id;
			return { $set: copy };
		},
		mergeContentDependencyCodes: HelpersMixin.methods.mergeContentDependencyCodes,
		adapter: {
			find: jest.fn(),
			findById: jest.fn(),
			updateById: jest.fn((id, update) => Promise.resolve({ _id: id, ...update.$set })),
		},
		...extra,
	};
}

describe("users admin methods", () => {
	it("cleanUsers returns empty when nobody is due for erasure", async () => {
		const service = createAdminService();
		service.adapter.find.mockResolvedValue([]);
		const result = await adminMethods.actions.cleanUsers.handler.call(service, {
			call: jest.fn(),
		});
		expect(result).toEqual([]);
	});

	it("cleanUsers removes users past dateToBeErased", async () => {
		const service = createAdminService();
		service.adapter.find.mockResolvedValue([{ _id: "u1" }, { _id: "u2" }]);
		const ctx = {
			call: jest.fn().mockResolvedValue({ _id: "removed" }),
		};
		const result = await adminMethods.actions.cleanUsers.handler.call(service, ctx);
		expect(ctx.call).toHaveBeenCalledTimes(2);
		expect(result).toHaveLength(2);
		expect(result[0]).toContain("Removed users");
	});

	it("cleanUsers rejects when adapter.find fails", async () => {
		const service = createAdminService();
		service.adapter.find.mockRejectedValue(new Error("db"));
		await expect(
			adminMethods.actions.cleanUsers.handler.call(service, { call: jest.fn() })
		).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("recaptcha returns provider success flag", async () => {
		const service = createAdminService();
		process.env.RECAPTCHA_SECRET = "secret";
		process.env.RECAPTCHA_URL = "https://recaptcha.test/verify";
		fetch.mockResolvedValue({
			json: async () => ({ success: true }),
		});
		const result = await adminMethods.actions.recaptcha.handler.call(service, {
			params: { token: "tok" },
		});
		expect(result).toBe(true);
		expect(fetch).toHaveBeenCalledWith(
			"https://recaptcha.test/verify",
			expect.objectContaining({ method: "post" })
		);
	});

	it("recaptcha rejects when fetch fails", async () => {
		const service = createAdminService();
		fetch.mockRejectedValue(new Error("network"));
		await expect(
			adminMethods.actions.recaptcha.handler.call(service, { params: { token: "tok" } })
		).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("list and manage stubs log without throwing", () => {
		const service = createAdminService();
		expect(() => adminMethods.actions.list.handler.call(service, {})).not.toThrow();
		expect(() => adminMethods.actions.manage.handler.call(service, {})).not.toThrow();
	});

	it("updateContentDependencies initializes nested data and replaces codes", async () => {
		const service = createAdminService();
		service.adapter.findById.mockResolvedValue({ _id: "u1" });
		const result = await adminMethods.actions.updateContentDependencies.handler.call(service, {
			params: { userId: "u1", productCodes: ["A", "B", "A"] },
		});
		expect(result.data.contentDependencies.list).toEqual(["A", "B"]);
	});

	it("removeContentDependencies splices matching codes", async () => {
		const service = createAdminService();
		service.adapter.findById.mockResolvedValue({
			_id: "u1",
			data: { contentDependencies: { list: ["A", "B", "C"] } },
		});
		const result = await adminMethods.actions.removeContentDependencies.handler.call(service, {
			params: { userId: "u1", productCodes: ["B"] },
		});
		expect(result.data.contentDependencies.list).toEqual(["A", "C"]);
	});

	it("addContentDependencies merges unique codes", async () => {
		const service = createAdminService();
		service.adapter.findById.mockResolvedValue({
			_id: "u1",
			data: { contentDependencies: { list: ["A"] } },
		});
		const result = await adminMethods.actions.addContentDependencies.handler.call(service, {
			params: { userId: "u1", productCodes: ["A", "B"] },
		});
		expect(result.data.contentDependencies.list).toEqual(["A", "B"]);
	});

	it("content dependency actions reject missing users", async () => {
		const service = createAdminService();
		service.adapter.findById.mockResolvedValue(null);
		await expect(
			adminMethods.actions.updateContentDependencies.handler.call(service, {
				params: { userId: "missing", productCodes: ["A"] },
			})
		).rejects.toMatchObject({ code: 404 });
	});
});

describe("users.deleteUserImage", () => {
	function createAssetsService() {
		return {
			logger: { info() {}, warn() {}, error() {} },
			Promise,
			stringChunk: HelpersMixin.methods.stringChunk,
		};
	}

	it("returns greeting when user has no email", async () => {
		const service = createAssetsService();
		const result = await assetsMethods.actions.deleteUserImage.handler.call(service, {
			params: { type: "products", code: "ABC123", image: "a.jpg" },
			meta: { user: { _id: "u1" } },
		});
		expect(result).toBe("Hi there!");
	});

	it("lets admins delete a product image", async () => {
		const service = createAssetsService();
		const ctx = {
			params: { type: "products", code: "ABC123", image: "cover.jpg" },
			meta: {
				user: { _id: "u1", email: "admin@example.com", type: "admin" },
				siteSettings: { assets: { folder: "/tmp/assets" } },
			},
			call: jest.fn().mockResolvedValue([{ orderCode: "ABC123", publisher: "other@example.com" }]),
		};
		const result = await assetsMethods.actions.deleteUserImage.handler.call(service, ctx);
		expect(result).toEqual({ success: true, message: "file deleted" });
		expect(fs.unlink).toHaveBeenCalled();
	});

	it("lets publishers delete their category image", async () => {
		const service = createAssetsService();
		const ctx = {
			params: { type: "categories", code: "books", image: "thumb.jpg" },
			meta: {
				user: { _id: "u1", email: "pub@example.com", type: "user" },
				siteSettings: { assets: { folder: "/tmp/assets" } },
			},
			call: jest.fn().mockResolvedValue([{ slug: "books", publisher: "pub@example.com" }]),
		};
		const result = await assetsMethods.actions.deleteUserImage.handler.call(service, ctx);
		expect(result).toEqual({ success: true, message: "file deleted" });
	});

	it("lets admins delete a page cover image", async () => {
		const service = createAssetsService();
		const ctx = {
			params: { type: "pages", code: "about", image: "hero.jpg" },
			meta: {
				user: { _id: "u1", email: "admin@example.com", type: "admin" },
				siteSettings: { assets: { folder: "/tmp/assets" } },
			},
			call: jest.fn().mockResolvedValue([{ slug: "about", publisher: "x@y.z" }]),
		};
		const result = await assetsMethods.actions.deleteUserImage.handler.call(service, ctx);
		expect(result).toEqual({ success: true, message: "file deleted" });
	});

	it("does not delete when the user is not publisher or admin", async () => {
		const service = createAssetsService();
		fs.unlink.mockClear();
		const ctx = {
			params: { type: "products", code: "ABC123", image: "cover.jpg" },
			meta: {
				user: { _id: "u1", email: "other@example.com", type: "user" },
				siteSettings: { assets: { folder: "/tmp/assets" } },
			},
			call: jest.fn().mockResolvedValue([{ orderCode: "ABC123", publisher: "owner@example.com" }]),
		};
		const result = await assetsMethods.actions.deleteUserImage.handler.call(service, ctx);
		expect(result).toBeUndefined();
		expect(fs.unlink).not.toHaveBeenCalled();
	});
});
