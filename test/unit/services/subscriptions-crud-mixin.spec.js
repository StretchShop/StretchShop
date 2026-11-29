"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const crudMixin = require("../../../services/subscriptions/mixins/subscriptions.actions.crud.mixin");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		idToString: (id) => (id == null ? null : String(id)),
		sanitizeForMongoUpdate: (value) => value,
		validateEntity: jest.fn().mockResolvedValue(true),
		transformDocuments: jest.fn((ctx, params, doc) => Promise.resolve(doc)),
		entityChanged: jest.fn().mockResolvedValue(true),
		updateObject: (original, update) => ({ ...original, ...update, history: original.history || [] }),
		adapter: {
			findById: jest.fn(),
			updateById: jest.fn((id, update) => Promise.resolve({ _id: id, ...update.$set })),
			insert: jest.fn((entity) => Promise.resolve({ _id: "sub-new", ...entity })),
		},
		...extra,
	};
}

describe("subscriptions CRUD mixin", () => {
	describe("import", () => {
		it("rejects non-admin users", async () => {
			const service = createService();
			await expect(
				crudMixin.actions.import.handler.call(service, {
					params: { subscriptions: [{ userId: "u1" }] },
					meta: { user: { type: "user" } },
					call: jest.fn(),
				})
			).rejects.toMatchObject({ code: 403 });
		});

		it("imports subscriptions for admins", async () => {
			const service = createService();
			const ctx = {
				params: { subscriptions: [{ userId: "u1" }, { userId: "u2" }] },
				meta: { user: { type: "admin" } },
				call: jest.fn().mockResolvedValue({ _id: "saved" }),
			};
			const result = await crudMixin.actions.import.handler.call(service, ctx);
			expect(result).toHaveLength(2);
			expect(ctx.call).toHaveBeenCalledWith("subscriptions.save", expect.any(Object));
		});

		it("returns empty array when admin imports nothing", async () => {
			const service = createService();
			const result = await crudMixin.actions.import.handler.call(service, {
				params: { subscriptions: [] },
				meta: { user: { type: "admin" } },
				call: jest.fn(),
			});
			expect(result).toEqual([]);
		});
	});

	describe("save", () => {
		it("updates an existing subscription and coerces date strings", async () => {
			const service = createService();
			service.adapter.findById.mockResolvedValue({ _id: "sub-1", status: "inactive" });
			const ctx = {
				params: {
					entity: {
						id: "sub-1",
						status: "active",
						dates: { dateStart: "2024-01-01T00:00:00.000Z" },
					},
				},
			};
			const result = await crudMixin.actions.save.handler.call(service, ctx);
			expect(result.status).toBe("active");
			expect(result.dates.dateStart).toBeInstanceOf(Date);
			expect(service.adapter.updateById).toHaveBeenCalled();
			expect(service.entityChanged).toHaveBeenCalledWith("updated", expect.any(Object), ctx);
		});

		it("inserts when the subscription does not exist", async () => {
			const service = createService();
			service.adapter.findById.mockResolvedValue(null);
			const ctx = {
				params: {
					entity: {
						userId: "u1",
						orderItemName: "Plan",
						status: "active",
						dates: { dateStart: "2024-02-01T00:00:00.000Z" },
					},
				},
				call: jest.fn().mockResolvedValue([]),
			};
			const result = await crudMixin.actions.save.handler.call(service, ctx);
			expect(result._id).toBe("sub-new");
			expect(service.adapter.insert).toHaveBeenCalled();
			expect(service.entityChanged).toHaveBeenCalledWith("created", expect.any(Object), ctx);
		});
	});

	describe("update", () => {
		it("merges history and re-saves the subscription", async () => {
			const service = createService();
			service.adapter.findById.mockResolvedValue({
				_id: "sub-1",
				status: "active",
				data: { product: { _id: "p1" } },
				history: [],
			});
			const ctx = {
				params: {
					updateObject: { id: "sub-1", status: "paused" },
					historyRecordToAdd: { action: "paused", type: "user" },
				},
				call: jest.fn().mockResolvedValue({ _id: "sub-1", status: "paused", history: [{ action: "paused" }] }),
			};
			const result = await crudMixin.actions.update.handler.call(service, ctx);
			expect(result.status).toBe("paused");
			expect(ctx.call).toHaveBeenCalledWith("subscriptions.save", {
				entity: expect.objectContaining({
					status: "paused",
					history: [expect.objectContaining({ action: "paused" })],
				}),
			});
		});

		it("returns null when findById fails", async () => {
			const service = createService();
			service.adapter.findById.mockRejectedValue(new Error("missing"));
			const result = await crudMixin.actions.update.handler.call(service, {
				params: { updateObject: { id: "missing" } },
				call: jest.fn(),
			});
			expect(result).toBeNull();
		});
	});
});
