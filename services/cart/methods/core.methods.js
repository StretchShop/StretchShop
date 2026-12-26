// @ts-check
"use strict";

const crypto = require("node:crypto");
const { isCookiesSecure, getCookieSameSite } = require("../../../mixins/env.helpers");

module.exports = {

	/**
	 * Methods
	 */
	methods: {

		/**
		 * @this {import("moleculer").Service}
		 * @returns {any}
		 */
		newCartHash() {
			return crypto.randomBytes(32).toString("hex");
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopCart} cart
		 * @returns {any}
		 */
		cartOwnerId(cart) {
			if (cart?.user == null || cart.user === "") {
				return null;
			}
			return this.idToString(cart.user);
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		requestUserId(ctx) {
			const user = ctx.meta?.user;
			if (!user) {
				return null;
			}
			// Prefer Mongo _id; fall back to API `id` (same value after transformEntity).
			const id = user._id != null && user._id !== "" ? user._id : user.id;
			if (id == null || id === "") {
				return null;
			}
			return this.idToString(id);
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopCart} cart
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		cartAccessible(cart, ctx) {
			const owner = this.cartOwnerId(cart);
			const requestUser = this.requestUserId(ctx);
			if (!owner) {
				return true;
			}
			if (!requestUser) {
				return false;
			}
			return owner === requestUser;
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @param {any} hash
		 * @returns {any}
		 */
		issueCartCookie(ctx, hash) {
			if (!ctx.meta.makeCookies) {
				ctx.meta.makeCookies = {};
			}
			/** @type {any} */
			const options = {
				path: "/",
				signed: true,
				httpOnly: true,
				secure: isCookiesSecure(),
			};
			if (process.env.COOKIES_SAME_SITE) {
				options.sameSite = getCookieSameSite();
			}
			ctx.meta.makeCookies.cart = { value: hash, options };
			if (!ctx.meta.cookies) {
				ctx.meta.cookies = {};
			}
			ctx.meta.cookies.cart = hash;
		},

		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		replaceInaccessibleCart(ctx) {
			const hash = this.newCartHash();
			this.issueCartCookie(ctx, hash);
			return this.createEmptyCart(ctx, hash);
		},

		/**
		 * Creates new cart record
		 * 
		 * @param {Record<string, any>} ctx 
		 * @param {Record<string, any>} cartCookie 
		 * @returns {any}
		 * @this {import("moleculer").Service}
		 */
		createEmptyCart(ctx, cartCookie) {
			let userId = this.requestUserId(ctx),
				orderId = null;
			if ( ctx.meta.order?._id ) {
				orderId = this.idToString(ctx.meta.order._id);
			}
			const hash = cartCookie || this.newCartHash();
			if (!cartCookie) {
				this.issueCartCookie(ctx, hash);
			}
			/** @type {any} */
			let entity = {
				user: userId,
				ip: ctx.meta.remoteAddress || null,
				hash,
				order: orderId,
				dateCreated: new Date(),
				dateUpdated: new Date(),
				items: null
			};
			this.logger.info("cart.me - entity: ", entity);
			return this.adapter.insert(entity)
				.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
				.then ( (/** @type {any} */ json) => this.entityChanged("created", json, ctx).then(() => json));
		},


		/**
		 * If product has requirements, adds them with values
		 * 
		 * @param {Record<string, any>} ctx 
		 * @param {Record<string, any>} productAvailable 
		 * @returns {any}
		 * @this {import("moleculer").Service}
		 */
		addCartItemRequirements(ctx, productAvailable) {
			// if requirements available, add them
			if (ctx.params.requirements && ctx.params.requirements.length>0 && 
				productAvailable && productAvailable.data && productAvailable.data.requirements &&
				productAvailable.data.requirements.inputs) {
				// loop requirements' input & params to fill in value
				productAvailable.data.requirements.inputs.some((/** @type {any} */ input, /** @type {any} */ key) => {
					ctx.params.requirements.some((/** @type {any} */ paramReq) => {
						if (input.codename && paramReq.codename && paramReq.value && 
							input.codename == paramReq.codename) {
							// codename match, set value of requirement
							productAvailable.data.requirements.inputs[key]["value"] = paramReq.value;
							return true;
						}
					});
				});
			}
			return productAvailable;
		},


		/**
		 * Add available product to cart
		 * 
		 * @returns {any}
		 * @this {import("moleculer").Service}
		 * @param {any} object
		 */
		prepareForUpdate(object) {
			let objectToSave = JSON.parse(JSON.stringify(object));
			if ( typeof objectToSave._id !== "undefined" && objectToSave._id ) {
				delete objectToSave._id;
			}
			return { "$set": this.sanitizeForMongoUpdate(objectToSave) };
		},


		/**
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @param {import("../../../types/domain").StretchShopProduct} productAvailable
		 * @returns {any}
		 */
		addToCart(ctx, productAvailable) {
			return ctx.call("cart.me")
				.then((/** @type {any} */ cart) => {
					if (cart && cart.length>0) {
						cart = cart[0];
					}

					// 2. check if it's already in cart
					let isInCart = -1;
					if ( cart.items ) {
						for (let i=0; i<cart.items.length; i++) {
							if (cart.items[i]._id == productAvailable._id) {
								isInCart = i;
								break;
							}
						}
					} else {
						cart.items = [];
					}
					// TODO - check if it's in cart with specific data of product (color, size, ...) if any

					// perform action according to
					if ( isInCart>-1 ) { // is in cart, update quantity, note the max
						if (cart.items[isInCart].type=="subscription" || cart.items[isInCart].subtype=="digital") {
							cart.items[isInCart].amount = 1;
						} else {
							let newAmount = cart.items[isInCart].amount + ctx.params.amount;
							if ( newAmount>productAvailable.stockAmount ) {
								newAmount = productAvailable.stockAmount;
							}
							cart.items[isInCart].amount = newAmount;
						}
					} else { // not in cart
						if ( typeof productAvailable === "object" && productAvailable.constructor !== Array ) {
							productAvailable.amount = ctx.params.amount;
							cart.items.push(productAvailable);
						} else {
							cart.items = null;
						}
					}

					cart.dateUpdated = new Date();

					// 3. add to cart and write to datasource
					ctx.meta.cart = cart;
					return this.adapter.updateById(ctx.meta.cart._id, this.prepareForUpdate(cart))
						.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
						.then((/** @type {any} */ json) => this.entityChanged("updated", json, ctx).then(() => json));
				});
		}

	}
};
