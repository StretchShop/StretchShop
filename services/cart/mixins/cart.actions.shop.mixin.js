// @ts-check
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const { normalizeProductAmount } = require("../../../mixins/product.amount");

module.exports = {
	actions: {
		find: {
			cache: false
		},


		/**
		 * Get current user cart.
		 *
		 * @actions
		 *
		 * @returns {any} User cart entity with items
		 */
		me: {
			cache: {
				keys: ["#cookies.cart", "dateUpdated"],
				ttl: 30
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				if (ctx.meta?.cart) {
					if (!this.cartAccessible(ctx.meta.cart, ctx)) {
						return this.replaceInaccessibleCart(ctx);
					}
					return ctx.meta.cart;
				}

				let cartCookie = (ctx.meta && ctx.meta.cookies && ctx.meta.cookies.cart) ? ctx.meta.cookies.cart : null;
				if (cartCookie && ctx.meta.cart) { // we have cart in meta
					return ctx.meta.cart;
				} else { // no cart in meta, find it in datasource
					return ctx.call("cart.find", {
						"query": {
							hash: cartCookie
						}
					})
						.then((/** @type {any} */ found) => {
							if (found && found.constructor === Array && found[0] && found[0].constructor !== Array) {
								// cart found in datasource, save to meta
								if (found && found.length > 0) {
									found = found[0];
								}
								if (!this.cartAccessible(found, ctx)) {
									return this.replaceInaccessibleCart(ctx);
								}
								const requestUser = this.requestUserId(ctx);
								if (requestUser && !this.cartOwnerId(found)) {
									found.user = requestUser;
									return this.adapter.updateById(found._id, { $set: { user: requestUser } })
										.then(() => {
											ctx.meta.cart = found;
											return ctx.meta.cart;
										});
								}
								ctx.meta.cart = found;
								return ctx.meta.cart;
							} else { // no cart found in datasource, create one
								return this.createEmptyCart(ctx, cartCookie);
							}
						})
						.catch((/** @type {any} */ err) => {
							if (err instanceof MoleculerClientError) {
								return this.Promise.reject(err);
							}
							this.logger.error("cart.me - error: ", err);
						});
				}

			}
		},


		/**
		 * Add item to user's cart
		 * 
		 * @actions
		 * @param {String} itemId - id of item to add
		 * @param {Number} amount - amount to add
		 * @param {Array} requirements - data that need to be filled for 
		 *
		 * @returns {any} updated cart entity with items
		 */
		add: {
			cache: false,
			params: {
				itemId: { type: "string", min: 3 },
				amount: { type: "number", positive: true },
				requirements: { type: "array", optional: true }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				// 1. check if product with that properties exists and
				// 2. if enough pieces are in the stock
				return ctx.call("products.findWithId", {
					"query": {
						"_id": ctx.params.itemId
					}
				})
					.then((/** @type {any} */ productAvailable) => {
						if (productAvailable && productAvailable.length > 0) {
							productAvailable = productAvailable[0];
							productAvailable._id = productAvailable._id.toString();
						}
						if (!productAvailable || (Array.isArray(productAvailable) && productAvailable.length === 0)) {
							return this.Promise.reject(new MoleculerClientError("No matching product found"));
						}
						try {
							ctx.params.amount = normalizeProductAmount(ctx.params.amount, productAvailable);
						} catch (err) {
							return this.Promise.reject(err);
						}
						// check if amount is available, while stockAmount = -1 means unlimited stock
						if (ctx.params.amount > productAvailable.stockAmount && productAvailable.stockAmount > -1) {
							// if digital or subscription - only 1 pcs can be ordered, 
							// but only if stockAmount is set (more than -1) 
							if (productAvailable.type == "subscription" || productAvailable.subtype == "digital") {
								ctx.params.amount = 1;
								if (productAvailable.stockAmount > -1) {
									return this.Promise.reject(new MoleculerClientError("Requested amount is not available"));
								}
							} else { // physical products
								return this.Promise.reject(new MoleculerClientError("Requested amount is not available"));
							}
						}
						return productAvailable;
					})
					.then((/** @type {any} */ productAvailable) => {
						// if requirements available, add them and validate pattern / endpoint
						return this.addCartItemRequirements(ctx, productAvailable)
							.then((/** @type {any} */ productWithRequirements) => this.addToCart(ctx, productWithRequirements));
					})
					.catch((/** @type {any} */ err) => {
						console.error("cart.add error: ", err);
						if (err instanceof MoleculerClientError) {
							return this.Promise.reject(err);
						}
						return this.Promise.reject(new MoleculerClientError("Can't add to cart", 422, "", []));
					});
			}
		},


		/**
		 * Delete item(s) from user's cart
		 * 
		 * @actions
		 * @param {String} itemId - id of item to delete - removes all items if not set
		 * @param {number} amount - amount to remove - removes whole product if not set
		 *
		 * @returns {any} updated cart entity with items
		 */
		delete: {
			cache: false,
			params: {
				itemId: { type: "string", min: 3, optional: true },
				amount: { type: "number", positive: true, optional: true }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				// get cart
				return ctx.call("cart.me")
					.then((/** @type {any} */ cart) => {
						if (cart && cart.length > 0) {
							cart = cart[0];
						}
						// check if there are any items inside
						if (cart.items && cart.items.length > 0) {
							if (ctx.params.itemId) {
								// find product in cart
								let productInCart = -1;
								for (let i = 0; i < cart.items.length; i++) {
									if (cart.items[i]._id == ctx.params.itemId) {
										productInCart = i;
										break;
									}
								}
								// if found, remove one product from cart
								if (productInCart > -1) {
									if (ctx.params.amount && ctx.params.amount > 0) {
										// remove amount from existing value
										cart.items[productInCart].amount = cart.items[productInCart].amount - ctx.params.amount;
										if (cart.items[productInCart].amount <= 0) {
											// if new amount less or equal to 0, remove whole product
											cart.items.splice(productInCart, 1);
										}
									} else {
										// remove whole product from cart
										cart.items.splice(productInCart, 1);
									}
								}
							} else {
								// no ID, remove all items from cart
								cart.items = [];
							}
							cart.dateUpdated = new Date();

							// update cart in variable and datasource
							ctx.meta.cart = cart;
							return this.adapter.updateById(ctx.meta.cart._id, this.prepareForUpdate(cart))
								.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
								.then((/** @type {any} */ json) => this.entityChanged("removed", json, ctx)
									.then(() => json))
								.catch((/** @type {any} */ err) => {
									console.error("cart.delete update error: ", err);
									return this.Promise.reject(new MoleculerClientError("Can't update cart", 422, "", []));
								});
						}
					})
					.catch((/** @type {any} */ err) => {
						console.error("cart.delete error: ", err);
						return this.Promise.reject(new MoleculerClientError("Can't delete cart item", 422, "", []));
					});
			}
		},


		/**
		 * Update item's amount
		 * 
		 * @actions
		 * @param {String} itemId - id of item to update - returns cart with unchanged items if not set
		 * @param {number} amount - new amount - adds 1 if not set
		 *
		 * @returns {any} updated cart entity with items
		 */
		updateCartItemAmount: {
			cache: false,
			params: {
				itemId: { type: "string", min: 3, optional: true },
				amount: { type: "number", positive: true, optional: true }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				ctx.params.itemId = (typeof ctx.params.itemId !== "undefined") ? ctx.params.itemId : null;
				ctx.params.amount = (typeof ctx.params.amount !== "undefined") ? ctx.params.amount : 1;
				// get cart
				return ctx.call("cart.me")
					.then((/** @type {any} */ cart) => {
						if (cart && cart.length > 0) {
							cart = cart[0];
						}
						// check if there are any items inside
						if (cart.items && cart.items.length > 0) {
							if (ctx.params.itemId) {
								// find product in cart
								let productInCart = -1;
								for (let i = 0; i < cart.items.length; i++) {
									if (cart.items[i]._id == ctx.params.itemId) {
										productInCart = i;
										break;
									}
								}
								// if found, remove one product from cart
								if (productInCart > -1) {
									if (ctx.params.amount && ctx.params.amount > 0) {
										try {
											ctx.params.amount = normalizeProductAmount(
												ctx.params.amount,
												cart.items[productInCart]
											);
										} catch (err) {
											return this.Promise.reject(err);
										}
										// remove amount from existing value
										cart.items[productInCart].amount = ctx.params.amount;
										if (cart.items[productInCart].amount <= 0) {
											// if new amount less or equal to 0, remove whole product
											cart.items.splice(productInCart, 1);
										}
										// if product contains requirements, remove amount
										if (cart.items[productInCart].requirements && cart.items[productInCart].requirements.length > 0) {
											cart.items[productInCart].amount = 1;
										}
									}
								}
							}
							cart.dateUpdated = new Date();
							// update cart in variable and datasource
							ctx.meta.cart = cart;
							this.logger.info("cart.updateCartItemAmount - ctx.meta.cart: ", ctx.meta.cart);
							return this.adapter.updateById(ctx.meta.cart._id, this.prepareForUpdate(cart))
								.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
								.then((/** @type {any} */ json) => this.entityChanged("updated", json, ctx)
									.then(() => json))
								.catch((/** @type {any} */ err) => {
									console.error("cart.updateCartItemAmount update error: ", err);
									return this.Promise.reject(new MoleculerClientError("Can't update cart", 422, "", []));
								});
						}
					})
					.catch((/** @type {any} */ err) => {
						console.error("cart.updateCartItemAmount error: ", err);
						if (err instanceof MoleculerClientError) {
							return this.Promise.reject(err);
						}
						return this.Promise.reject(new MoleculerClientError("Can't update cart item amount", 422, "", []));
					});
			}
		},


		/**
		 * Update whole cart
		 * 
		 * @actions
		 * @param {Object} cartNew - new cart object
		 *
		 * @returns {any} updated cart entity with items
		 */
		updateMyCart: {
			cache: false,
			params: {
				cartNew: { type: "object" }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				// get user's cart
				return ctx.call("cart.me")
					.then((/** @type {any} */ cart) => {
						if (cart && cart.length > 0) {
							cart = cart[0];
						}

						// update old cart according to new one, if property set, otherwise keep old
						if (ctx.params.cartNew) {
							for (let property in ctx.params.cartNew) {
								if (Object.hasOwn(cart, property) && Object.hasOwn(ctx.params.cartNew, property)) {
									cart[property] = ctx.params.cartNew[property];
								}
							}
						}

						cart.dateUpdated = new Date();
						// update cart in variable and datasource
						ctx.meta.cart = cart;
						this.logger.info("cart.updateMyCart - newCart: ", cart);
						return this.adapter.updateById(ctx.meta.cart._id, this.prepareForUpdate(cart))
							.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
							.then((/** @type {any} */ json) => this.entityChanged("updated", json, ctx)
								.then(() => json))
							.catch((/** @type {any} */ err) => {
								console.error("cart.updateMyCart update error: ", err);
								return this.Promise.reject(new MoleculerClientError("Can't update cart", 422, "", []));
							});
					});
			}
		},

	}
};
