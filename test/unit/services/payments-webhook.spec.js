"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const webhookMixin = require("../../../services/orders/mixins/payments.webhook.mixin");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		settings: {
			order: {
				availablePaymentActions: ["stripeWebhook", "bankWebhook"],
			},
		},
		...extra,
	};
}

describe("orders payment webhook mixin", () => {
	describe("paymentWebhook", () => {
		it("dispatches to the matching supplier webhook action", async () => {
			const service = createService();
			const ctx = {
				params: { supplier: "Stripe", event: "paid" },
				call: jest.fn().mockResolvedValue({ ok: true }),
			};
			const result = await webhookMixin.actions.paymentWebhook.handler.call(service, ctx);
			expect(ctx.call).toHaveBeenCalledWith("orders.stripeWebhook", {
				data: ctx.params,
			});
			expect(result).toEqual({ ok: true });
		});

		it("returns undefined when the supplier action is not allowlisted", async () => {
			const service = createService();
			const ctx = {
				params: { supplier: "paypal" },
				call: jest.fn(),
			};
			const result = await webhookMixin.actions.paymentWebhook.handler.call(service, ctx);
			expect(result).toBeUndefined();
			expect(ctx.call).not.toHaveBeenCalled();
		});
	});

	describe("paymentWebhookRaw", () => {
		it("rejects when the request body is missing", async () => {
			const service = createService();
			const ctx = {
				params: { params: {} },
				meta: {},
				call: jest.fn(),
			};
			await expect(
				webhookMixin.actions.paymentWebhookRaw.handler.call(service, ctx)
			).rejects.toBeInstanceOf(MoleculerClientError);
			expect(ctx.call).not.toHaveBeenCalled();
		});

		it("defaults supplier to stripe and forwards the raw body", async () => {
			const service = createService();
			const ctx = {
				params: { body: { id: "evt_1" } },
				meta: { rawbody: Buffer.from("raw-payload") },
				call: jest.fn().mockResolvedValue({ received: true }),
			};
			const result = await webhookMixin.actions.paymentWebhookRaw.handler.call(service, ctx);
			expect(ctx.params.params.supplier).toBe("stripe");
			expect(ctx.call).toHaveBeenCalledWith("orders.stripeWebhook", {
				data: ctx.meta.rawbody,
			});
			expect(result).toEqual({ received: true });
		});

		it("initializes empty params when missing", async () => {
			const service = createService({
				settings: { order: { availablePaymentActions: [] } },
			});
			const ctx = {
				params: null,
				meta: {},
				call: jest.fn(),
			};
			await expect(
				webhookMixin.actions.paymentWebhookRaw.handler.call(service, ctx)
			).rejects.toBeInstanceOf(MoleculerClientError);
			expect(ctx.params.params.supplier).toBe("stripe");
		});
	});
});
