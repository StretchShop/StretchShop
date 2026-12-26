// @ts-check
"use strict";

require("dotenv").config();
const passGenerator = require("generate-password");
const fetch = require("cross-fetch");
const jwt = require("jsonwebtoken");
const handlebars = require("handlebars");
const { writeFileSync, ensureDir, createWriteStream } = require("fs-extra");
const pathResolve = require("path").resolve;
const SettingsMixin = require("../../../mixins/settings.mixin");
const PdfPrintMixin = require("../../../mixins/pdfprint.mixin");
const { subscriptionPaymentStatuses } = require("../constants/subscription.constants");
const { productStatuses } = require("../constants/product.constants");
const { orderStatuses } = require("../constants/order.constants");
const { normalizeProductAmount } = require("../../../mixins/product.amount");
const { update } = require("lodash");
const {
	hasAllowedOrderParamUpdates,
	mergeAllowedOrderParams,
} = require("../../../mixins/order-params.security");

const calcExcludedTypes = ["subscription"];

module.exports = {
	methods: {
		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		createEmptyOrder(ctx) {
			/** @type {any} */
			let order = {
				"externalId": null,
				"externalCode": null,
				"status": "cart",
				"user": {
					"id": (ctx.meta.user && ctx.meta.user._id) ? ctx.meta.user._id : null,
					"externalId": (ctx.meta.user && ctx.meta.user.externalId) ? ctx.meta.user.externalId : null,
					"username": (ctx.meta.user && ctx.meta.user.username) ? ctx.meta.user.username : null,
					"email": (ctx.meta.user && ctx.meta.user.email) ? ctx.meta.user.email : null,
				},
				"ip": ctx.meta.remoteAddress,
				"dates": {
					"dateCreated": new Date(),
					"dateChanged": null,
					"dateSent": null,
					"datePaid": null,
					"dateExpeded": null,
					"userConfirmation": null
				},
				"lang": this.getValueByCode(ctx.meta.localsDefault.langs, ctx.meta.localsDefault.lang),
				"country": this.getValueByCode(ctx.meta.localsDefault.countries, ctx.meta.localsDefault.country),
				"addresses": {
					"invoiceAddress": null,
					"deliveryAddress": null
				},
				"prices": {
					"currency": this.getValueByCode(ctx.meta.localsDefault.currencies, ctx.meta.localsDefault.currency),
					"taxData": SettingsMixin.getSiteSettings("business")?.taxData?.global,
					"priceTotal": null,
					"priceTotalNoTax": null,
					"priceItems": null,
					"priceItemsNoTax": null,
					"priceTaxTotal": null,
					"priceDelivery": null,
					"pricePayment": null
				},
				"items": [],
				"data": {
					"deliveryData": null,
					"paymentData": null,
					"couponData": null,
				},
				"notes": {
					"customerNote": null,
					"sellerNote": null,
				}
			};

			return order;
		},



		/**
		 * Entrance action to get progress of active user order
		 * 
		 * @param {Record<string, any>} ctx 
		 * @param {Record<string, any>} cart 
		 * @param {Record<string, any>} order 
		 * @returns {any}
		 * @this {import("moleculer").Service}
		 */
		getOrderProgressAction(ctx, cart, order) {
			let updateResult = { ...this.settings.emptyUpdateResult };

			if (order && order.status == "cart") {
				// update order items from cart, then re-price from catalog
				if (cart.items) {
					order.items = cart.items;
				}
				// manage user if not exists
				this.getOrderWork(ctx).orderErrors.userErrors = [];
				this.getOrderWork(ctx).orderTemp = order;
				this.logger.info("order.progress - ctx.params.orderParams: ", ctx.params.orderParams);
				return this.manageUser(ctx)
					.then((/** @type {any} */ ctx) => this.refreshOrderItemsFromCatalog(ctx, order)
						.then((/** @type {any} */ refreshedOrder) => {
							order = refreshedOrder;
							this.getOrderWork(ctx).orderTemp = order;
							updateResult = this.processOrder(ctx);
							this.logger.info("order.progress - updateResult: ", updateResult);
							this.getAvailableOrderSettings(ctx);
							this.logger.info("order.progress - cart order found updated (COFU):", updateResult, "\n\n");
							order = this.getOrderWork(ctx).orderTemp;
							return this.generateBankTransferQr(order)
								.then(() => {
									// if no allowed params (eg. only refreshed), return original order
									if (!hasAllowedOrderParamUpdates(ctx.params.orderParams)) {
										/** @type {any} */
										let orderProcessedResult = {};
										orderProcessedResult.order = order;
										orderProcessedResult.result = updateResult;
										if (!updateResult.success) {
											orderProcessedResult.errors = this.getOrderWork(ctx).orderErrors;
										}
										return orderProcessedResult;
									}
									// if order check returns success, order can be saved
									// otherwise remains in cart status
									if (updateResult.success) {
										order.status = "saved";
									}
									this.logger.info("order.progress - cart: ", cart);
									return ctx.call("cart.updateMyCart", { cartNew: { order: this.idToString(order._id) } })
										.then(() => { //(cart2)
											return this.adapter.updateById(this.idToString(order._id), this.prepareForUpdate(order))
												.then((/** @type {any} */ orderUpdated) => {
													this.entityChanged("updated", orderUpdated, ctx);
													// if order was processed with errors, add them to result for frontend
													/** @type {any} */
													let orderProcessedResult = {};
													orderProcessedResult.order = orderUpdated;
													orderProcessedResult.result = updateResult;
													if (!updateResult.success) {
														orderProcessedResult.errors = this.getOrderWork(ctx).orderErrors;
													} else {
														// order was processed without errors, run afterSaveActions
														orderProcessedResult = this.orderAfterSaveActions(ctx, orderProcessedResult);
													}
													return orderProcessedResult;
												});
										});
								});
							// order updated
						}))
					.catch((/** @type {any} */ ctxWithUserError) => {
						this.logger.error("user error: ", ctxWithUserError);
						return /** @type {any} */ (null);
					});

			} else {
				// cart has order id, but order with 'cart' status not found
				this.logger.info("order.progress - orderId from cart not found");

				if (
					(
						this.getOrderWork(ctx).orderTemp.user?.id === undefined
					) &&
					ctx.params.orderParams.addresses?.invoiceAddress?.email
				) {
					// create user if not found and return him in ctx
					return this.manageUser(ctx)
						.then((/** @type {any} */ ctxWithUser) => {  // promise #2
							return this.createOrderAction(cart, ctxWithUser, this.adapter);
						})
						.catch((/** @type {any} */ ctxWithUserError) => {
							this.logger.error("user error: ", ctxWithUserError);
							return /** @type {any} */ (null);
						});
				} else { // default option, creates new order if none found
					return this.createOrderAction(cart, ctx, this.adapter);
				}
			}
		},



		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopCart} cart
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @param {any} adapter
		 * @returns {any}
		 */
		createOrderAction(cart, ctx, adapter) {
			let updateResult = { ...this.settings.emptyUpdateResult };
			let order = this.createEmptyOrder(ctx);
			// if user lang available, set it
			if (ctx.meta.user?.settings?.language) {
				order.lang = this.getValueByCode(ctx.meta.localsDefault.langs, ctx.meta.user.settings.language);
			}
			// update order items from cart, then re-price from catalog
			if (cart.items) {
				order.items = cart.items;
			}
			return this.refreshOrderItemsFromCatalog(ctx, order)
				.then((/** @type {any} */ refreshedOrder) => {
					order = refreshedOrder;
					// run processOrder(orderParams) to update order data
					this.getOrderWork(ctx).orderTemp = order;
					this.getAvailableOrderSettings(ctx);
					if (ctx.params.orderParams) {
						updateResult = this.processOrder(ctx);
						this.logger.info("orders.createOrderAction() - updateResult: ", updateResult);
						if (!updateResult.success) {
							this.logger.error("orders.createOrderAction() - Order !updateResult.success: ", this.getOrderWork(ctx).orderErrors);
						}
					}
					// update order data in related variables
					order = this.getOrderWork(ctx).orderTemp;
					this.logger.info("orders.createOrderAction() - order before save: ", order);
					cart.order = this.idToString(order._id);
					// save new order, then attach a bank-transfer QR once the id exists
					return adapter.insert(order)
						.then((/** @type {any} */ orderNew) => {
							return this.generateBankTransferQr(orderNew)
								.then((/** @type {any} */ orderWithQr) => {
									this.entityChanged("updated", orderWithQr, ctx);
									cart.order = this.idToString(orderWithQr._id); // order id is not saved to cart
									this.logger.info("orders.createOrderAction() - order after save: ", orderWithQr);
									return ctx.call("cart.updateMyCart", { "cartNew": cart })
										.then(() => { //(cart2)
											/** @type {any} */
											let orderProcessedResult = {};
											orderProcessedResult.order = orderWithQr;
											orderProcessedResult.result = updateResult;
											if (!updateResult.success) {
												orderProcessedResult.errors = this.getOrderWork(ctx).orderErrors;
											}
											return orderProcessedResult;
										});
								});
						});
				});
		},


		/**
		 * Main service to call on order updates from
		 * Returns these states:
		 * 0: missing cart items
		 * 1: missing user data
		 * 2: missing order data
		 * 3: order ready but not confirmed
		 * 4: order confirmed, ready to save with "saved" status
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		processOrder(ctx) {
			if (this.getOrderWork(ctx).orderTemp) {
				const hasOrderUpdates = hasAllowedOrderParamUpdates(ctx.params.orderParams);
				// update order params
				if (hasOrderUpdates) {
					this.getOrderWork(ctx).orderTemp = this.updateBySentParams(
						this.getOrderWork(ctx).orderTemp,
						ctx.params.orderParams
					);
					if (ctx.meta.userNew && ctx.meta.userNew === true) {
						this.logger.info("orders.processOrder() - setting new user data");
						this.getOrderWork(ctx).orderTemp.user.id = ctx.params.orderParams.user.id;
						this.getOrderWork(ctx).orderTemp.user.email = ctx.params.orderParams.user.email;
						this.getOrderWork(ctx).orderTemp.user.token = ctx.params.orderParams.user.token;
					}
					this.getOrderWork(ctx).orderTemp.dates.dateChanged = new Date();
				}
				this.logger.info("orders.processOrder() - orderTemp updated by params: ", this.getOrderWork(ctx).orderTemp);

				if (this.checkCartItems(ctx)) {
					if (this.checkUserData(ctx)) { // check if (invoice address) is set and valid
						if (this.checkOrderData(ctx)) { // check if order data (delivery, payment) are set and done
							if (this.checkConfirmation(ctx)) {
								return { "id": 4, "name": "confirmed", "success": true };
							} else {
								return { "id": 3, "name": "missing confirmation", "success": false };
							}
						} else {
							return { "id": 2, "name": "missing order data", "success": false };
						}
					} else {
						return { "id": 1, "name": "missing user data", "success": false };
					}
				} else {
					return { "id": 0, "name": "missing cart items", "success": false };
				}
			}

			return false;
		},


		/**
		 * Updates order parameters using parameters from request
		 * according to template created with createEmptyOrder().
		 * Only allowlisted checkout fields are merged.
		 * @this {import("moleculer").Service}
		 * @param {any} orderParams
		 * @param {any} updateParams
		 * @returns {any}
		 */
		updateBySentParams(orderParams, updateParams) {
			return mergeAllowedOrderParams(orderParams, updateParams);
		},


		/**
		 * Replace cart item price/tax/subscription metadata with fresh catalog data.
		 * Keeps cart quantity and filled product requirements.
		 *
		 * @param {Record<string, any>} ctx
		 * @param {Record<string, any>} order
		 * @returns {Promise<Object>}
		 * @this {import("moleculer").Service}
		 */
		refreshOrderItemsFromCatalog(ctx, order) {
			if (!order?.items || !Array.isArray(order.items) || order.items.length < 1) {
				return Promise.resolve(order);
			}

			const self = this;
			const cartItems = order.items;

			return Promise.all(cartItems.map((/** @type {any} */ cartItem) => {
				const itemId = cartItem?._id != null ? String(cartItem._id) : null;
				if (!itemId) {
					self.logger.error("orders.refreshOrderItemsFromCatalog() - item missing _id");
					return null;
				}

				return ctx.call("products.findWithId", {
					query: { _id: itemId }
				})
					.then((/** @type {any} */ found) => {
						if (!found || !found.length) {
							self.logger.error("orders.refreshOrderItemsFromCatalog() - product not found:", itemId);
							return null;
						}

						const product = found[0];
						product._id = product._id.toString();
						const rawAmount = cartItem.amount > 0 ? cartItem.amount : 1;
						product.amount = normalizeProductAmount(rawAmount, product);

						// Preserve customer-filled requirement values from the cart snapshot.
						if (cartItem.data?.requirements?.inputs && product.data?.requirements?.inputs) {
							const cartInputs = cartItem.data.requirements.inputs;
							product.data.requirements.inputs.forEach((/** @type {any} */ input, /** @type {any} */ key) => {
								const match = cartInputs.find(
									(/** @type {any} */ cartInput) => cartInput?.codename && input?.codename
										&& cartInput.codename === input.codename
								);
								if (match && typeof match.value !== "undefined") {
									product.data.requirements.inputs[key].value = match.value;
								}
							});
						}

						return product;
					})
					.catch((/** @type {any} */ err) => {
						self.logger.error("orders.refreshOrderItemsFromCatalog() - lookup error:", itemId, err);
						return /** @type {any} */ (null);
					});
			}))
				.then((/** @type {any} */ refreshedItems) => {
					const validItems = refreshedItems.filter(Boolean);
					if (validItems.length !== cartItems.length) {
						self.logger.error(
							"orders.refreshOrderItemsFromCatalog() - some items missing from catalog",
							{ expected: cartItems.length, found: validItems.length }
						);
					}
					order.items = validItems;
					return order;
				});
		},


		/**
		 * Check if there are cart items set
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		checkCartItems(ctx) {
			this.getOrderWork(ctx).orderErrors.itemErrors = [];
			if (this.getOrderWork(ctx).orderTemp && this.getOrderWork(ctx).orderTemp.items) {
				if (this.getOrderWork(ctx).orderTemp.items.length > 0) {
					return true;
				} else {
					this.getOrderWork(ctx).orderErrors.itemErrors.push({ "value": "Cart items", "desc": "no items" });
				}
			} else {
				this.getOrderWork(ctx).orderErrors.itemErrors.push({ "value": "Cart items", "desc": "not set" });
			}
			return false;
		},


		/**
		 * Check if all items to register user and make order on his name are set
		 */
	}
};
