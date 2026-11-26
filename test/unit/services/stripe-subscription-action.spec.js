"use strict";

jest.mock("stripe", () => {
	const mock = {
		subscriptions: {
			retrieve: jest.fn(),
		},
	};
	const Stripe = jest.fn(() => mock);
	Stripe.__mock = mock;
	return Stripe;
});

const Stripe = require("stripe");
const actionMixin = require("../../../services/orders/mixins/payments.stripe.subscription.action.mixin");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		getOrderPaymentStatus: jest.fn(),
		getOrderSubscriptions: jest.fn(),
		getOrderSubscriptionProducts: jest.fn(),
		prepareStripeSubscription: jest.fn(),
		agreeOrderSubscription: jest.fn().mockResolvedValue({ success: true, message: "agreed" }),
		getStripeSubscriptionExpandFields: jest.fn().mockReturnValue(["latest_invoice"]),
		getStripeSubscriptionClientSecret: jest.fn().mockReturnValue("cs_test"),
		...extra,
	};
}

describe("stripeOrderSubscription action", () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it("returns undefined when order has no subscription ids", async () => {
		const service = createService();
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: { order: { data: {} }, data: {} },
		});
		expect(result).toBeUndefined();
	});

	it("handles subAgree confirmation early", async () => {
		const service = createService();
		const order = { data: { subscription: { ids: [{ subscription: "sub-1" }] } } };
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: {
				order,
				data: { action: "subAgree", subscriptionId: "sub-1", success: true },
			},
		});
		expect(service.agreeOrderSubscription).toHaveBeenCalled();
		expect(result).toEqual({ success: true, message: "agreed" });
	});

	it("returns finished when nothing remains to pay", async () => {
		const service = createService({
			getOrderPaymentStatus: jest.fn().mockReturnValue({
				subscriptions: { counters: { remaining: { toPay: 0 } }, next: { use: null } },
			}),
			getOrderSubscriptions: jest.fn().mockResolvedValue([{ _id: "sub-1" }]),
			getOrderSubscriptionProducts: jest.fn().mockResolvedValue([{ _id: "prod-1" }]),
		});
		const order = {
			data: {
				subscription: {
					ids: [{ subscription: "sub-1", supplier: { status: "saved" } }],
				},
			},
		};
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: { order, data: {} },
		});
		expect(result.success).toBe(true);
		expect(result.data.finished).toBe(true);
	});

	it("retrieves an existing prepared Stripe subscription client secret", async () => {
		Stripe.__mock.subscriptions.retrieve.mockResolvedValue({
			id: "sub_stripe",
			status: "incomplete",
		});
		const service = createService({
			getOrderPaymentStatus: jest.fn().mockReturnValue({
				subscriptions: {
					counters: { remaining: { toPay: 1 } },
					next: {
						use: {
							status: "prepared",
							subscription: "sub-1",
							supplier: { id: "sub_stripe" },
						},
					},
				},
			}),
			getOrderSubscriptions: jest.fn().mockResolvedValue([{ _id: "sub-1" }]),
			getOrderSubscriptionProducts: jest.fn().mockResolvedValue([{ _id: "prod-1" }]),
		});
		const order = {
			data: {
				subscription: {
					ids: [{ subscription: "sub-1", supplier: { status: "prepared", id: "sub_stripe" } }],
				},
			},
		};
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: { order, data: {} },
		});
		expect(Stripe.__mock.subscriptions.retrieve).toHaveBeenCalledWith(
			"sub_stripe",
			expect.objectContaining({ expand: ["latest_invoice"] })
		);
		expect(result.success).toBe(true);
		expect(result.data.clientSecret).toBe("cs_test");
		expect(result.data.existing).toBe(true);
	});

	it("prepares a saved subscription when next status is saved", async () => {
		const service = createService({
			getOrderPaymentStatus: jest.fn().mockReturnValue({
				subscriptions: {
					counters: { remaining: { toPay: 1 } },
					next: {
						use: {
							status: "saved",
							subscription: "sub-1",
						},
					},
				},
			}),
			getOrderSubscriptions: jest.fn().mockResolvedValue([{ _id: "sub-1" }]),
			getOrderSubscriptionProducts: jest.fn().mockResolvedValue([{ _id: "prod-1" }]),
			prepareStripeSubscription: jest.fn().mockResolvedValue({
				result: { clientSecret: "cs_new", existing: false },
			}),
		});
		const order = {
			data: {
				subscription: {
					ids: [{ subscription: "sub-1", supplier: {} }],
				},
			},
		};
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: { order, data: {} },
		});
		expect(service.prepareStripeSubscription).toHaveBeenCalled();
		expect(result.success).toBe(true);
		expect(result.data.clientSecret).toBe("cs_new");
	});

	it("returns not-found when saved subscription cannot be resolved", async () => {
		const service = createService({
			getOrderPaymentStatus: jest.fn().mockReturnValue({
				subscriptions: {
					counters: { remaining: { toPay: 1 } },
					next: {
						use: {
							status: "saved",
							subscription: "missing",
						},
					},
				},
			}),
			getOrderSubscriptions: jest.fn().mockResolvedValue([{ _id: "sub-1" }]),
			getOrderSubscriptionProducts: jest.fn().mockResolvedValue([{ _id: "prod-1" }]),
		});
		const order = {
			data: {
				subscription: {
					ids: [{ subscription: "sub-1", supplier: {} }],
				},
			},
		};
		const result = await actionMixin.actions.stripeOrderSubscription.handler.call(service, {
			params: { order, data: {} },
		});
		expect(result.success).toBe(false);
		expect(result.data.message).toBe("Subscription to prepare not found");
	});
});
