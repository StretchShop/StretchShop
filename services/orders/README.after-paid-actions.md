# After paid actions

Unified extension point that runs after StretchShop has accepted a payment — for **product** charges and **subscription** charges alike. Override `afterPaidActions` in a fork or SaaS project to provision access, create tenants, unlock digital goods, or trigger fulfillment.

Deep guide (same topic): [After paid actions](https://github.com/StretchShop/StretchShop/wiki/After-paid-actions) in the wiki.

## Call graph

```
Stripe / other gateway webhook
        │
        ▼
orderPaymentReceived(ctx, order, paymentData, paymentProvider, action)
        │  persist paid → invoice PDF / paid email → save order
        ▼
invokeAfterPaidActions(order, ctx, payment)
        │
        ├── afterPaidUserUpdates(order, ctx)     # built-in contentDependencies
        └── afterPaidActions(order, ctx, payment) # override this

Admin “mark paid” (orders.paid)
        │  sets status paid, then
        └── orderPaymentReceived(..., "admin", "products")  → same path

Subscription payment (invoice.payment_succeeded → subscriptionPaymentReceived)
        │
        └── afterSubscriptionPaidOrderActions
                │  when priceTotalToPay ≤ 0
                └── invokeAfterPaidActions(..., action: "subscription", subscription)
```

| Entry | Module | Notes |
| --- | --- | --- |
| `orderPaymentReceived` | `methods/order-payment.methods.js` | Stripe product PaymentIntent / charge paths; admin mark paid |
| `afterSubscriptionPaidOrderActions` | `methods/subscription.methods.js` | First and later subscription invoice payments |
| `invokeAfterPaidActions` | `methods/order-payment.methods.js` | Shared runner; do not call gateway logic from here |
| `afterPaidActions` | `orders.service.js` `methods` | Empty default — **the** project override |
| `afterPaidUserUpdates` | `orders.service.js` `methods` | Built-in; merges paid product codes via `users.addContentDependencies` (protected); runs before `afterPaidActions` |

## When it runs

`invokeAfterPaidActions` runs only when **all** of the following hold:

1. The order document’s `status` is `"paid"`.
2. Invoice / paid-email work for this payment has just completed inside `orderPaymentReceived`, **or** a subscription path finished updating the order with `priceTotalToPay <= 0`.
3. It is **not** an idempotent webhook re-entry where `dates.emailPaidSent` and `invoice.id` are already set (those retries skip invoice **and** the hook).

Hook failures are logged and **do not** fail the payment or invoice flow.

## `payment` argument

Third argument to `afterPaidActions` (and passed through `invokeAfterPaidActions`):

| Field | Type | Meaning |
| --- | --- | --- |
| `paymentData` | object \| null | Gateway payload (e.g. Stripe PaymentIntent-shaped data) or admin marker (`status`, `amount`, `userId`, …) |
| `paymentProvider` | string \| null | `"stripe"`, `"admin"`, payment codename on subscription path, etc. |
| `action` | string \| null | `"products"` or `"subscription"` |
| `invoice` | object \| null | Invoice result after PDF generation when available |
| `subscription` | object \| null | Related subscription document (subscription path only) |

## Overriding for a SaaS / digital product

Define `afterPaidActions` on the orders service (same place as the default stub in `orders.service.js`). You do **not** need to call `afterPaidUserUpdates` yourself — `invokeAfterPaidActions` always runs it first.

```js
afterPaidActions(order, ctx, payment = {}) {
	this.logger.info("afterPaidActions", {
		orderId: order?._id,
		provider: payment.paymentProvider,
		action: payment.action
	});

	if (payment.action === "subscription" && payment.subscription) {
		// e.g. activate tenant plan for payment.subscription
		return ctx.call("tenants.activateFromSubscription", {
			orderId: order._id.toString(),
			subscriptionId: payment.subscription._id.toString()
		});
	}

	// e.g. unlock digital SKUs from order.items
	return ctx.call("licenses.issueForOrder", { orderId: order._id.toString() });
}
```

Keep the hook **idempotent** where possible: Stripe may retry webhooks; StretchShop skips the hook when the paid email was already sent, but other entry paths may still re-enter.

## Related

- [README.order-statuses.md](./README.order-statuses.md) — `order.status` and nested payment statuses
- Wiki: [Order code flow](https://github.com/StretchShop/StretchShop/wiki/Order-code-flow), [orders.service](https://github.com/StretchShop/StretchShop/wiki/orders.service)
