"use strict";

const HelpersMixin = require("../../../mixins/helpers.mixin");
const billingMethods = require("../../../services/subscriptions/methods/subscription-billing.methods");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		addDays: HelpersMixin.methods.addDays,
		addMonths: HelpersMixin.methods.addMonths,
		calculateDateOrderNext: jest.fn(() => new Date("2024-03-01T00:00:00.000Z")),
		prepareForUpdate: (object) => {
			const copy = { ...object };
			delete copy._id;
			return { $set: copy };
		},
		adapter: {
			find: jest.fn(),
			updateById: jest.fn((id, update) => Promise.resolve({ _id: id, ...update.$set })),
		},
		...billingMethods.methods,
		...extra,
	};
}

describe("subscription billing methods", () => {
	it("createPaidSubscriptionOrder prolongs active subscriptions", async () => {
		const service = createService();
		const subscription = {
			_id: "sub-1",
			period: "month",
			duration: 1,
			status: "active",
			history: [],
			dates: {
				dateEnd: new Date("2030-01-01T00:00:00.000Z"),
				dateOrderNext: new Date("2024-01-01T00:00:00.000Z"),
			},
			data: { order: { status: "cart", dates: {} } },
		};
		const ctx = {
			call: jest.fn().mockResolvedValue({
				_id: "ord-new",
				dates: {},
			}),
		};

		const result = await service.createPaidSubscriptionOrder(ctx, subscription);
		expect(result.order._id).toBe("ord-new");
		expect(result.subscription.status).toBe("active");
		expect(service.calculateDateOrderNext).toHaveBeenCalled();
		expect(subscription.history[0].action).toBe("prolonged");
	});

	it("createPaidSubscriptionOrder marks finished when end date has passed", async () => {
		const service = createService();
		const subscription = {
			_id: "sub-1",
			period: "month",
			duration: 1,
			status: "active",
			history: [],
			dates: {
				dateEnd: new Date("2020-01-01T00:00:00.000Z"),
				dateOrderNext: new Date("2020-01-01T00:00:00.000Z"),
			},
			data: { order: { status: "cart", dates: {} } },
		};
		const ctx = {
			call: jest.fn().mockResolvedValue({ _id: "ord-new", dates: {} }),
		};
		const result = await service.createPaidSubscriptionOrder(ctx, subscription);
		expect(result.subscription.status).toBe("finished");
	});

	it("sendSubscriptionEmail skips when no recipient is available", async () => {
		const service = createService();
		const result = await service.sendSubscriptionEmail(
			{ meta: {}, call: jest.fn() },
			{ _id: "sub-1", data: { order: { user: {} } } },
			"subscription.html"
		);
		expect(result).toBe(false);
	});

	it("sendSubscriptionEmail sends to user and support", async () => {
		const service = createService();
		process.env.SITE_SUPPORT_EMAIL = "support@example.com";
		const ctx = {
			meta: { siteSettings: { name: "Shop", supportEmail: "support@example.com" } },
			call: jest.fn().mockResolvedValue({ sent: true }),
		};
		const result = await service.sendSubscriptionEmail(
			ctx,
			{
				_id: "sub-1",
				data: {
					order: {
						user: { email: "jane@example.com", username: "jane", settings: { language: "en" } },
					},
				},
			},
			"subscription.html",
			{ subject: "Update" }
		);
		expect(result).toEqual({ sent: true });
		expect(ctx.call).toHaveBeenCalledWith(
			"users.sendEmail",
			expect.objectContaining({
				settings: expect.objectContaining({
					to: ["jane@example.com", "support@example.com"],
					subject: "Update",
				}),
			})
		);
	});

	it("setDateOrderNextAfterTrial advances by period", () => {
		const service = createService();
		const start = new Date("2024-01-10T00:00:00.000Z");
		const nextDay = service.setDateOrderNextAfterTrial(new Date(start), "day", 2, 3);
		expect(nextDay.getDate()).toBe(16);

		const nextMonth = service.setDateOrderNextAfterTrial(new Date(start), "month", 1, 1);
		expect(nextMonth.getMonth()).toBe(1);
	});

	it("stopEndedActiveSubscriptions suspends matching subscriptions", async () => {
		const service = createService({
			sendSubscriptionEmail: jest.fn().mockResolvedValue(true),
			adapter: {
				find: jest.fn().mockResolvedValue([{ _id: "sub-old" }]),
				updateMany: jest.fn().mockResolvedValue(2),
			},
		});
		const ctx = {
			meta: {},
			call: jest.fn().mockResolvedValue({ success: true, message: "suspend sent" }),
		};
		const result = await service.stopEndedActiveSubscriptions(ctx);
		expect(ctx.meta.user.type).toBe("admin");
		expect(ctx.call).toHaveBeenCalledWith(
			"subscriptions.suspend",
			expect.objectContaining({ subscriptionId: "sub-old" })
		);
		expect(service.sendSubscriptionEmail).toHaveBeenCalled();
		expect(result).toEqual({
			suspended: [{ success: true, message: "suspend sent" }],
			finished: 2,
		});
	});

	it("stopEndedActiveSubscriptions returns no-results when empty", async () => {
		const service = createService({
			adapter: {
				find: jest.fn().mockResolvedValue([]),
				updateMany: jest.fn().mockResolvedValue(0),
			},
		});
		const result = await service.stopEndedActiveSubscriptions({ meta: { user: {} } });
		expect(result).toEqual({
			suspended: "No results",
			finished: 0,
		});
	});
});

