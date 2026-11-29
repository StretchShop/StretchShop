"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const queryMixin = require("../../../services/subscriptions/mixins/subscriptions.actions.query.mixin");
const cronMixin = require("../../../services/subscriptions/mixins/subscriptions.actions.cron.mixin");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		fixStringToId: (id) => `oid:${id}`,
		transformDocuments: jest.fn((ctx, params, docs) => Promise.resolve(docs)),
		getDistinctSubscriptionValues: jest.fn().mockResolvedValue({
			status: ["active"],
			type: ["autorefresh"],
			period: ["month"],
			orderItemName: ["Plan"],
		}),
		stopEndedActiveSubscriptions: jest.fn().mockResolvedValue({ stopped: 1 }),
		firstPaymentAfterTrial: jest.fn().mockResolvedValue({ trialPaid: 0 }),
		...extra,
	};
}

describe("subscriptions.listSubscriptions", () => {
	it("scopes regular users to their own subscriptions and strips history", async () => {
		const service = createService();
		const ctx = {
			params: { query: { status: "active" }, limit: 50, offset: 5 },
			meta: { user: { _id: "u1", type: "user" } },
			call: jest.fn((action) => {
				if (action === "subscriptions.find") {
					return Promise.resolve([{ _id: "sub-1", history: [{ action: "created" }] }]);
				}
				if (action === "subscriptions.count") {
					return Promise.resolve(1);
				}
				return Promise.resolve(null);
			}),
		};

		const result = await queryMixin.actions.listSubscriptions.handler.call(service, ctx);
		expect(result.total).toBe(1);
		expect(result.results[0].history).toBeUndefined();
		expect(result.distinct.status).toEqual(["active"]);
		const findFilter = ctx.call.mock.calls.find((c) => c[0] === "subscriptions.find")[1];
		expect(findFilter.query.userId).toBe("u1");
		expect(findFilter.limit).toBe(20);
		expect(findFilter.offset).toBe(5);
	});

	it("allows admins fullData queries and converts id strings", async () => {
		const service = createService();
		const ctx = {
			params: {
				fullData: true,
				query: { _id: "507f1f77bcf86cd799439011", "dates.dateCreated": { $gte: "2024-01-01" } },
				limit: 1,
			},
			meta: { user: { _id: "admin1", type: "admin" } },
			call: jest.fn((action) => {
				if (action === "subscriptions.find") {
					return Promise.resolve([{ _id: "sub-1", history: [{ action: "created" }] }]);
				}
				if (action === "subscriptions.count") {
					return Promise.resolve(1);
				}
				return Promise.resolve(null);
			}),
		};

		const result = await queryMixin.actions.listSubscriptions.handler.call(service, ctx);
		expect(result.results[0].history).toEqual([{ action: "created" }]);
		const findFilter = ctx.call.mock.calls.find((c) => c[0] === "subscriptions.find")[1];
		expect(findFilter.query._id).toBe("oid:507f1f77bcf86cd799439011");
		expect(findFilter.query["dates.dateCreated"].$gte).toBeInstanceOf(Date);
		expect(findFilter.limit).toBe(1);
	});

	it("returns undefined when there is no logged-in user", async () => {
		const service = createService();
		const result = await queryMixin.actions.listSubscriptions.handler.call(service, {
			params: {},
			meta: {},
			call: jest.fn(),
		});
		expect(result).toBeUndefined();
	});
});

describe("subscriptions cron actions", () => {
	it("checkSubscriptions merges helper results", async () => {
		const service = createService();
		const result = await cronMixin.actions.checkSubscriptions.handler.call(service, {
			meta: {},
		});
		expect(result).toEqual({ stopped: 1, trialPaid: 0 });
		expect(service.stopEndedActiveSubscriptions).toHaveBeenCalled();
		expect(service.firstPaymentAfterTrial).toHaveBeenCalled();
	});

	it("checkSubscriptions rejects when a helper fails", async () => {
		const service = createService({
			stopEndedActiveSubscriptions: jest.fn().mockRejectedValue(new Error("cron fail")),
		});
		await expect(
			cronMixin.actions.checkSubscriptions.handler.call(service, { meta: {} })
		).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("stopEndingSubscriptions returns stopped results", async () => {
		const service = createService();
		const result = await cronMixin.actions.stopEndingSubscriptions.handler.call(service, {
			meta: {},
		});
		expect(result).toEqual({ stopped: 1 });
	});
});
