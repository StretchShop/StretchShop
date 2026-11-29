"use strict";

const HelpersMixin = require("../../../mixins/helpers.mixin");
const coreMethods = require("../../../services/subscriptions/methods/subscription-core.methods");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		sanitizeForMongoUpdate: (value) => value,
		addDays: HelpersMixin.methods.addDays,
		addMonths: HelpersMixin.methods.addMonths,
		...coreMethods.methods,
		...extra,
	};
}

describe("subscription-core methods", () => {
	it("prepareForUpdate strips _id and wraps in $set", () => {
		const service = createService();
		expect(service.prepareForUpdate({ _id: "s1", status: "active" })).toEqual({
			$set: { status: "active" },
		});
	});

	it("prepareOrderForSubscription resets payment fields and keeps one item", () => {
		const service = createService();
		const order = {
			_id: "ord-1",
			externalId: "ext",
			externalCode: "code",
			status: "paid",
			dates: { datePaid: new Date(), emailSent: new Date() },
			invoice: { id: "inv-1" },
			prices: {
				priceTotal: 10,
				priceTotalNoTax: 8,
				priceItems: 10,
				priceItemsNoTax: 8,
				priceTaxTotal: 2,
				priceDelivery: 1,
				pricePayment: 1,
			},
			data: {
				paymentData: {
					paymentRequestId: "req",
					supplier: "stripe",
					lastStatus: "paid",
					lastDate: new Date(),
					paidAmountTotal: 10,
					lastResponseResult: [{ id: "pi" }],
				},
			},
			items: [{ type: "product" }],
		};
		const item = { type: "subscription", _id: "prod-1" };
		const prepared = service.prepareOrderForSubscription(order, item);

		expect(prepared._id).toBeUndefined();
		expect(prepared.status).toBe("cart");
		expect(prepared.externalId).toBeNull();
		expect(prepared.invoice).toBeUndefined();
		expect(prepared.data.paymentData.lastResponseResult).toEqual([]);
		expect(prepared.prices.priceTotal).toBe(0);
		expect(prepared.items).toEqual([item]);
		expect(prepared.data.subscription).toMatchObject({ ids: [] });
	});

	it("getOrderSubscriptions returns only subscription line items", () => {
		const service = createService();
		expect(service.getOrderSubscriptions({
			items: [
				{ type: "product" },
				{ type: "subscription", name: "Plan" },
				{ type: "delivery" },
			],
		})).toEqual([{ type: "subscription", name: "Plan" }]);
		expect(service.getOrderSubscriptions({})).toEqual([]);
	});

	it("calculateDateEnd uses a far-future date for unlimited cycles", () => {
		const service = createService();
		const start = new Date("2024-01-01T00:00:00.000Z");
		const end = service.calculateDateEnd(start, "month", 1, 0);
		expect(end.getFullYear()).toBe(start.getFullYear() + 1000);
	});

	it("calculateDateEnd advances by finite cycles", () => {
		const service = createService();
		const start = new Date("2024-01-15T00:00:00.000Z");
		const end = service.calculateDateEnd(start, "month", 1, 3);
		expect(end.getMonth()).toBe(3);
		expect(end.getFullYear()).toBe(2024);
	});

	it("calculateDateOrderNext supports day and year periods", () => {
		const service = createService();
		const start = new Date("2024-01-10T00:00:00.000Z");
		const nextDay = service.calculateDateOrderNext("day", 2, new Date(start));
		expect(nextDay.getDate()).toBe(12);

		const nextYear = service.calculateDateOrderNext("year", 1, new Date(start));
		expect(nextYear.getFullYear()).toBe(2025);
	});

	it("newHistoryRecord defaults action/type and clones data", () => {
		const service = createService();
		const data = { note: "x" };
		const record = service.newHistoryRecord(null, null, data);
		expect(record).toMatchObject({ action: "created", type: "user", data: { note: "x" } });
		expect(record.data).not.toBe(data);
		expect(record.date).toBeInstanceOf(Date);
	});

	it("addToHistory updates on success and returns null on failure", async () => {
		const service = createService();
		const ctxOk = {
			call: jest.fn().mockResolvedValue({ _id: "sub-1", history: [{}] }),
		};
		await expect(service.addToHistory(ctxOk, "sub-1", { action: "created" }))
			.resolves.toEqual({ _id: "sub-1", history: [{}] });

		const ctxFail = {
			call: jest.fn().mockRejectedValue(new Error("boom")),
		};
		await expect(service.addToHistory(ctxFail, "sub-1", { action: "created" }))
			.resolves.toBeNull();
	});
});
