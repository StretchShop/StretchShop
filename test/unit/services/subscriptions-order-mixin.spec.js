"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const HelpersMixin = require("../../../mixins/helpers.mixin");
const coreMethods = require("../../../services/subscriptions/methods/subscription-core.methods");
const orderMixin = require("../../../services/subscriptions/mixins/subscriptions.actions.order.mixin");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		sanitizeForMongoUpdate: (value) => value,
		addDays: HelpersMixin.methods.addDays,
		addMonths: HelpersMixin.methods.addMonths,
		setDateOrderNextAfterTrial: jest.fn((date) => {
			const next = new Date(date);
			next.setMonth(next.getMonth() + 1);
			return next;
		}),
		...coreMethods.methods,
		...extra,
	};
}

function sampleOrder(overrides = {}) {
	return {
		_id: "ord-1",
		lang: { code: "en" },
		user: { id: "u1" },
		dates: { datePaid: new Date(), emailSent: new Date() },
		invoice: { id: "inv-1" },
		prices: {
			priceTotal: 10,
			priceTotalNoTax: 8,
			priceItems: 10,
			priceItemsNoTax: 8,
			priceTaxTotal: 2,
			priceDelivery: 0,
			pricePayment: 0,
		},
		data: {
			paymentData: {
				paymentRequestId: "req",
				supplier: "stripe",
				lastStatus: "paid",
				lastDate: new Date(),
				paidAmountTotal: 10,
				lastResponseResult: [],
			},
		},
		items: [
			{
				_id: "prod-1",
				type: "subscription",
				name: { en: "Monthly Plan" },
				price: 9.99,
				data: {
					subscription: {
						period: "month",
						duration: 1,
						cycles: 12,
					},
				},
			},
		],
		...overrides,
	};
}

describe("subscriptions.orderToSubscription", () => {
	it("returns an empty result when the order has no subscription items", async () => {
		const service = createService();
		const order = sampleOrder({ items: [{ type: "product", _id: "p1" }] });
		const ctx = {
			params: { order },
			meta: { remoteAddress: "127.0.0.1", remotePort: "3000" },
			call: jest.fn().mockResolvedValue({ _id: "ord-1" }),
		};

		const result = await orderMixin.actions.orderToSubscription.handler.call(service, ctx);
		expect(result).toEqual([]);
		expect(ctx.call).toHaveBeenCalledWith("orders.updateOrder", expect.any(Object));
	});

	it("creates a subscription, saves it, and wires ids onto the order", async () => {
		const service = createService();
		const order = sampleOrder();
		const saved = {
			_id: "sub-1",
			data: { product: { _id: "prod-1" } },
		};
		const ctx = {
			params: { order },
			meta: { remoteAddress: "127.0.0.1", remotePort: "3000" },
			call: jest.fn((action, params) => {
				if (action === "subscriptions.save") {
					return Promise.resolve(saved);
				}
				if (action === "orders.updateOrder") {
					return Promise.resolve(params.order);
				}
				return Promise.resolve(null);
			}),
		};

		const result = await orderMixin.actions.orderToSubscription.handler.call(service, ctx);
		expect(result).toEqual([saved]);
		expect(ctx.call).toHaveBeenCalledWith("subscriptions.save", expect.objectContaining({
			entity: expect.objectContaining({
				userId: "u1",
				period: "month",
				duration: 1,
				cycles: 12,
				orderItemName: "Monthly Plan",
			}),
		}));
		expect(order.data.subscription.ids[0]).toMatchObject({
			subscription: "sub-1",
			product: "prod-1",
			status: "saved",
		});
		expect(order.items[0].subscriptionId).toBe("sub-1");
	});

	it("applies trial status and next date when cyclesTrial is set", async () => {
		const service = createService();
		const order = sampleOrder({
			items: [{
				_id: "prod-1",
				type: "subscription",
				name: { en: "Trial Plan" },
				price: 0,
				data: {
					subscription: {
						period: "month",
						duration: 1,
						cycles: 12,
						cyclesTrial: 1,
					},
				},
			}],
		});
		const ctx = {
			params: { order },
			meta: { remoteAddress: "10.0.0.1", remotePort: "80" },
			call: jest.fn((action) => {
				if (action === "subscriptions.save") {
					return Promise.resolve({
						_id: "sub-trial",
						data: { product: { _id: "prod-1" } },
					});
				}
				return Promise.resolve(order);
			}),
		};

		await orderMixin.actions.orderToSubscription.handler.call(service, ctx);
		const savedEntity = ctx.call.mock.calls.find((c) => c[0] === "subscriptions.save")[1].entity;
		expect(savedEntity.status).toBe("trial");
		expect(service.setDateOrderNextAfterTrial).toHaveBeenCalled();
	});

	it("normalizes Mongo $oid order ids", async () => {
		const service = createService();
		const order = sampleOrder({ _id: { $oid: "507f1f77bcf86cd799439011" } });
		const ctx = {
			params: { order },
			meta: { remoteAddress: "127.0.0.1", remotePort: "1" },
			call: jest.fn((action) => {
				if (action === "subscriptions.save") {
					return Promise.resolve({
						_id: "sub-1",
						data: { product: { _id: "prod-1" } },
					});
				}
				return Promise.resolve(order);
			}),
		};

		await orderMixin.actions.orderToSubscription.handler.call(service, ctx);
		expect(order._id).toBe("507f1f77bcf86cd799439011");
	});

	it("rejects when subscriptions.save fails", async () => {
		const service = createService();
		const ctx = {
			params: { order: sampleOrder() },
			meta: { remoteAddress: "127.0.0.1", remotePort: "1" },
			call: jest.fn((action) => {
				if (action === "subscriptions.save") {
					return Promise.reject(new Error("db down"));
				}
				return Promise.resolve({});
			}),
		};

		await expect(
			orderMixin.actions.orderToSubscription.handler.call(service, ctx)
		).rejects.toBeInstanceOf(MoleculerClientError);
	});
});
