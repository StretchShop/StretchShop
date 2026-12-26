// @ts-check
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { assertPasswordPolicy } = require("../../../mixins/password.policy");

const LOGIN_AUTH_FAILURE_MESSAGES = new Set(["wrong credentials", "not activated"]);

/**
 * @param {any} err
  * @returns {any}
 */
function isLoginAuthFailure(err) {
	if (err?.code !== 422 || !Array.isArray(err.data)) {
		return false;
	}
	return err.data.some((/** @type {any} */ entry) => LOGIN_AUTH_FAILURE_MESSAGES.has(entry?.message));
}

module.exports = {
	actions: {
		/**
		 * Register a new user
		 *
		 * @actions
		 * @param {Object} user - User entity
		 *
		 * @returns {any} Created entity & token
		 */
		create: {
			auth: "required",
			authType: "csrfCheck",
			params: {
				user: { type: "object", strict: "remove", props: {
					username: { type: "string" },
					email: { type: "string" },
					password: { type: "string", min: 8, max: 72 },
					bio: { type: "string", optional: true },
					image: { type: "string", optional: true, nullable: true },
					company: { type: "object", optional: true },
					addresses: { type: "array", optional: true, items: "object" },
					settings: { type: "object", optional: true, props: {
						language: { type: "string", optional: true },
						currency: { type: "string", optional: true }
					} }
				} }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				let entity = this.sanitizeRegistrationUser(ctx.params.user);
				this.logger.info("users.create INCOMING", {
					email: entity?.email,
					username: entity?.username
				});

				return this.enforceRateLimit(ctx, "register", { limit: 3, windowMs: 60 * 60 * 1000 })
					.then(() => {
						assertPasswordPolicy(entity.password);
					})
					.then(() => this.validateEntity(entity))
					.then(() => {
						if (entity.username)
							return this.adapter.findOne({ username: entity.username })
								.then((/** @type {any} */ found) => {
									if (found)
										return Promise.reject(new MoleculerClientError("Username is exist!", 422, "", [{ field: "username", message: "exists"}]));

								});
					})
					.then(() => {
						if (entity.email)
							return this.adapter.findOne({ email: entity.email })
								.then((/** @type {any} */ found) => {
									if (found)
										return Promise.reject(new MoleculerClientError("Email is exist!", 422, "", [{ field: "email", message: "exists"}]));
								});

					})
					.catch((/** @type {any} */ err) => {
						if (err instanceof MoleculerClientError || err?.code === 429) {
							return Promise.reject(err);
						}
						console.error("users.create error: ", err);
						return this.Promise.reject(new MoleculerClientError("Can't create user", 422, "", []));
					})
					.then(() => {
						entity.password = bcrypt.hashSync(entity.password, 10);
						let hashedPwd = entity.password;
						entity.type = "user";
						entity.bio = entity.bio || "";
						entity.image = entity.image || null;
						entity.dates = {
							dateCreated: new Date(),
							dateUpdated: new Date(),
							dateLastVerify: new Date()
						};
						entity.ip = {
							ipRegistration: ctx.meta.remoteAddress+":"+ctx.meta.remotePort,
							ipLastLogin: null
						};
						if ( !entity.settings ) {
							entity.settings = {
								language: ctx.meta.localsDefault.lang,
								currency: ctx.meta.localsDefault.currency
							};
						}

						return this.adapter.insert(entity)
							.then((/** @type {any} */ doc) => this.transformDocuments(ctx, {}, doc))
							.then((/** @type {any} */ user) => this.transformEntity(user, false, ctx))
							.then((/** @type {any} */ entity) => {
								this.entityChanged("created", entity, ctx).then(() => entity);
								this.logger.info("users.create - User Created: ", {
									id: entity?.user?._id,
									email: entity?.user?.email,
									username: entity?.user?.username
								});

								// send email separately asynchronously not waiting for response
								let emailData = {
									"entity": entity,
									"keepItForLater": this.buildHashSourceFromEntity(hashedPwd, entity.user.dates.dateCreated.toISOString()),
									"url": ctx.meta.siteSettings.url+"/"+entity.user.settings.language,
									"language": entity.user.settings.language,
									"templateName": "auth/registration"
								};
								this.sendVerificationEmail(emailData, ctx);

								entity = this.removePrivateData(entity);

								// return user data
								return entity;
							})
							.catch((/** @type {any} */ err) => {
								console.error("users.getCoreData insert error: ", err);
								return this.Promise.reject(new MoleculerClientError("Can't insert user", 422, "", []));
							});
					});
			}
		},


		/**
		 * Login with username & password
		 *
		 * @actions
		 * @param {Object} user - User credentials
		 *
		 * @returns {any} Logged in user with token
		 */
		login: {
			auth: "required",
			authType: "csrfCheck",
			params: {
				user: { type: "object", props: {
					email: { type: "email", min: 2 },
					password: { type: "string", min: 2 }
				}},
				remember: { type: "boolean", optional: true }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				const { email, password } = ctx.params.user;
				const remember = ctx.params.remember === true;
				// Count failed attempts only (checkOnly). Successful logins reset the bucket
				// so E2E/session reuse and normal multi-login do not trip the brute-force limit.
				// Admin password success does not reset the bucket until the email code is accepted.
				const loginRate = { limit: 5, windowMs: 15 * 60 * 1000, keyExtra: email };

				return this.enforceRateLimit(ctx, "login", { ...loginRate, checkOnly: true })
					.then(() => this.adapter.findOne({ email: email }))
					.then((/** @type {any} */ user) => {
						if (!user) {
							return this.Promise.reject(new MoleculerClientError("Email or password is invalid!", 422, "", [{ field: "email", message: "wrong credentials"}]));
						}
						if ( !user.dates.dateActivated || user.dates.dateActivated.toString().trim()=="" || user.dates.dateActivated>new Date() ) {
							return this.Promise.reject(new MoleculerClientError("User not activated", 422, "", [{ field: "email", message: "not activated"}]));
						}
						ctx.meta.issuedTokenVersion = user.security?.tokenVersion ?? 0;
						return bcrypt.compare(password, user.password).then((/** @type {any} */ res) => {
							if (!res) {
								return Promise.reject(new MoleculerClientError("Wrong password!", 422, "", [{ field: "email", message: "wrong credentials"}]));
							}
							if (user.type === "admin") {
								return this.beginAdminMfa(user, remember, ctx);
							}
							return this.recordSuccessfulLogin(user, ctx)
								.then((/** @type {any} */ doc) => this.issueLoginSession(doc, ctx, loginRate));
						});
					})
					.catch((/** @type {any} */ err) => {
						if (isLoginAuthFailure(err)) {
							this.recordRateLimitHit(ctx, "login", loginRate);
						}
						if (err instanceof MoleculerClientError || err?.code === 429) {
							return this.Promise.reject(err);
						}
						console.error("users.login error: ", err);
						return this.Promise.reject(new MoleculerClientError("Login failed", 422, "", []));
					});
			}
		},


		/**
		 * Second step for administrator login: email one-time code.
		 */
		loginMfa: {
			auth: "required",
			authType: "csrfCheck",
			params: {
				challengeId: { type: "string", min: 64, max: 64, pattern: /^[a-f0-9]{64}$/ },
				code: { type: "string", min: 6, max: 6, pattern: /^[0-9]{6}$/ }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				const { challengeId, code } = ctx.params;
				const mfaRate = { limit: 10, windowMs: 15 * 60 * 1000, keyExtra: challengeId };

				return this.enforceRateLimit(ctx, "loginMfa", mfaRate)
					.then(() => this.adapter.findOne({ "security.mfa.challengeId": challengeId }))
					.then((/** @type {any} */ user) => {
						const mfa = user?.security?.mfa;
						if (!user || user.type !== "admin" || !mfa || mfa.challengeId !== challengeId) {
							return this.Promise.reject(this.invalidMfaError());
						}
						if (this.isMfaExpired(mfa) || this.mfaAttemptsExhausted(mfa)) {
							return this.adapter.updateById(user._id, { $unset: { "security.mfa": "" } })
								.then(() => this.Promise.reject(this.invalidMfaError()));
						}
						if (!this.mfaCodeMatches(mfa, code)) {
							const update = this.mfaShouldLockAfterFailure(mfa)
								? { $unset: { "security.mfa": "" } }
								: { $inc: { "security.mfa.attempts": 1 } };
							return this.adapter.updateById(user._id, update)
								.then(() => this.Promise.reject(this.invalidMfaError()));
						}

						ctx.meta.issuedTokenVersion = user.security?.tokenVersion ?? 0;
						ctx.params.remember = mfa.remember === true;
						const loginRate = { limit: 5, windowMs: 15 * 60 * 1000, keyExtra: user.email };
						return this.recordSuccessfulLogin(user, ctx)
							.then((/** @type {any} */ doc) => this.issueLoginSession(doc, ctx, loginRate));
					})
					.catch((/** @type {any} */ err) => {
						if (err instanceof MoleculerClientError || err?.code === 429) {
							return this.Promise.reject(err);
						}
						console.error("users.loginMfa error: ", err);
						return this.Promise.reject(this.invalidMfaError());
					});
			}
		},


		/**
		 * Send a fresh administrator sign-in code for an open challenge.
		 */
		loginMfaResend: {
			auth: "required",
			authType: "csrfCheck",
			params: {
				challengeId: { type: "string", min: 64, max: 64, pattern: /^[a-f0-9]{64}$/ }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				const { challengeId } = ctx.params;
				const resendRate = { limit: 5, windowMs: 15 * 60 * 1000, keyExtra: challengeId };

				return this.enforceRateLimit(ctx, "loginMfaResend", { ...resendRate, checkOnly: true })
					.then(() => this.adapter.findOne({ "security.mfa.challengeId": challengeId }))
					.then((/** @type {any} */ user) => {
						const mfa = user?.security?.mfa;
						if (!user || user.type !== "admin" || !mfa || mfa.challengeId !== challengeId || this.isMfaExpired(mfa)) {
							if (user?._id && mfa) {
								return this.adapter.updateById(user._id, { $unset: { "security.mfa": "" } })
									.then(() => this.Promise.reject(this.invalidMfaError()));
							}
							return this.Promise.reject(this.invalidMfaError());
						}
						if (this.mfaResendCoolingDown(mfa)) {
							return this.Promise.reject(this.mfaResendCooldownError());
						}
						if (this.mfaSendsExhausted(mfa)) {
							return this.adapter.updateById(user._id, { $unset: { "security.mfa": "" } })
								.then(() => this.Promise.reject(this.invalidMfaError()));
						}

						const previous = mfa;
						const rotated = this.rotateMfaCode(previous);
						return this.recordRateLimitHit(ctx, "loginMfaResend", resendRate)
							.then(() => this.adapter.updateById(user._id, { $set: { "security.mfa": rotated.mfa } }))
							.then(() => this.sendMfaCodeEmail(user, rotated.code, ctx))
							.then(() => this.mfaChallengeResponse(rotated.mfa.challengeId, rotated.code))
							.catch((/** @type {any} */ err) => {
								return this.adapter.updateById(user._id, { $set: { "security.mfa": previous } })
									.catch(() => /** @type {any} */ (null))
									.then(() => {
										if (err instanceof MoleculerClientError || err?.code === 429) {
											return this.Promise.reject(err);
										}
										this.logger.error("users.loginMfaResend email failed", err);
										return this.Promise.reject(this.mfaSendFailedError());
									});
							});
					})
					.catch((/** @type {any} */ err) => {
						if (err instanceof MoleculerClientError || err?.code === 429) {
							return this.Promise.reject(err);
						}
						console.error("users.loginMfaResend error: ", err);
						return this.Promise.reject(this.invalidMfaError());
					});
			}
		},


		/**
		 * Impersonate a non-admin user (admin only).
		 *
		 * @actions
		 * @param {String} email - Target user email
		 *
		 * @returns {any} Impersonated user with token + superadmined flag
		 */
		loginAs: {
			auth: "required",
			params: {
				email: { type: "email", min: 2 }
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				if (ctx.meta.user?.type !== "admin") {
					return this.Promise.reject(new MoleculerClientError("Not authorized!", 403, "", [{ field: "login", message: "unauthorized"}]));
				}

				return this.enforceRateLimit(ctx, "impersonate", { limit: 10, windowMs: 15 * 60 * 1000 })
					.then(() => this.adapter.findOne({ email: ctx.params.email }))
					.then((/** @type {any} */ user) => this.superloginJWT(user, ctx))
					.catch((/** @type {any} */ err) => {
						if (err instanceof MoleculerClientError) {
							return this.Promise.reject(err);
						}
						console.error("users.loginAs error: ", err);
						return this.Promise.reject(new MoleculerClientError("Login failed", 422, "", []));
					});
			}
		},


		/**
		 * Restore admin session after impersonation.
		 *
		 * @actions
		 * @returns {any} Admin user with token
		 */
		restoreAdmin: {
			auth: "required",
			params: {},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				return this.enforceRateLimit(ctx, "restoreAdmin", { limit: 20, windowMs: 15 * 60 * 1000 })
					.then(() => this.restoreAdminSession(ctx))
					.catch((/** @type {any} */ err) => {
						if (err instanceof MoleculerClientError) {
							return this.Promise.reject(err);
						}
						console.error("users.restoreAdmin error: ", err);
						return this.Promise.reject(new MoleculerClientError("Restore failed", 422, "", []));
					});
			}
		},


		logout: {
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				const clearAuthCookies = () => {
					ctx.meta.user = null;
					ctx.meta.token = null;
					ctx.meta.userID = null;
					if (ctx.meta.cookies?.["token"]) {
						delete ctx.meta.cookies["token"];
					}
					if (!ctx.meta.makeCookies) {
						ctx.meta.makeCookies = {};
					}
					/** @type {any} */
					const clearOpts = {
						path: "/",
						signed: true,
						expires: new Date(0),
						secure: require("../../../mixins/env.helpers").isCookiesSecure(),
						httpOnly: true
					};
					if (process.env.COOKIES_SAME_SITE) {
						clearOpts.sameSite = process.env.COOKIES_SAME_SITE;
					}
					ctx.meta.makeCookies["token"] = { value: "", options: clearOpts };
					ctx.meta.makeCookies["admin_token"] = { value: "", options: { ...clearOpts } };
					return true;
				};
				const userId = ctx.meta.user?._id;
				if (!userId || typeof this.bumpTokenVersion !== "function") {
					return clearAuthCookies();
				}
				return this.bumpTokenVersion(userId).then(clearAuthCookies);
			}
		},


		/**
		 * Get user by JWT token (for API GW authentication)
		 *
		 * @actions
		 * @param {String} token - JWT token
		 *
		 * @returns {any} Resolved user
		 */
		resolveToken: {
			cache: false,
			params: {
				token: "string"
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				return new this.Promise((/** @type {any} */ resolve, /** @type {any} */ reject) => {
					jwt.verify(ctx.params.token, this.settings.JWT_SECRET, { algorithms: ["HS256"] }, (/** @type {any} */ err, /** @type {any} */ decoded) => {
						if (err) {
							return reject(err);
						}

						resolve(decoded);
					});

				})
					.then((/** @type {any} */ decoded) => {
						if (decoded.id) {
							return this.adapter.findById(decoded.id)
								.then((/** @type {any} */ found) => {
									if (found?.dates?.dateActivated && (new Date(found.dates.dateActivated).getTime() < Date.now()) ) {
										const currentTv = found.security?.tokenVersion ?? 0;
										if ((decoded.tv ?? 0) !== currentTv) {
											return this.Promise.reject(new MoleculerClientError("Invalid token", 422, "", []));
										}
										if (decoded.actAs) {
											found.actAs = true;
											found.adminId = decoded.adminId ? String(decoded.adminId) : undefined;
											found.superadmined = true;
										}
										return found;
									}
								});
						}
					})
					.catch((/** @type {any} */ err) => {
						console.error("users.resolveToken error: ", err);
						return this.Promise.reject(new MoleculerClientError("Invalid token", 422, "", []));
					});
			}
		},


		/**
		 * Get current user entity.
		 * Auth is required!
		 *
		 * @actions
		 *
		 * @returns {any} User entity
		 */
		me: {
			auth: "required",
			cache: {
				keys: ["#userID", "dates.dateUpdated"]
			},
			/**
			 * @this {import("moleculer").Service}
			 * @param {import("../../../types/domain").StretchShopContext} ctx
			 * @returns {any}
		 */
			handler(ctx) {
				if ( ctx.meta.user?._id ) {
					return this.getById(ctx.meta.user._id)
						.then((/** @type {any} */ user) => {
							if (!user) {
								return this.Promise.reject(new MoleculerClientError("User not found!", 400));
							}
							// security is stripped by transformDocuments (not in service fields).
							// Preserve tv so the refreshed JWT still matches resolveToken.
							ctx.meta.issuedTokenVersion = user.security?.tokenVersion ?? 0;
							return this.transformDocuments(ctx, {}, user);
						})
						.then((/** @type {any} */ user) => {
							return this.transformEntity(user, true, ctx);
						})
						.then((/** @type {any} */ entity) => {
							if (ctx.meta.user?.actAs || ctx.meta.actAs) {
								entity.user.superadmined = true;
								entity.user.adminId = ctx.meta.user?.adminId || ctx.meta.adminId;
							}
							return entity;
						})
						.catch((/** @type {any} */ error) => {
							this.logger.error("users.me error", error);
							return /** @type {any} */ (null);
						});
				}
			}
		},
	},

	methods: {
		/**
		 * Password matched for an admin. Store a hashed email code and do not issue a session.
		 * If the mail send fails, drop the challenge.
		 * @this {import("moleculer").Service}
		 * @param {import("../../../types/domain").StretchShopSessionUser} user
		 * @param {any} remember
		 * @param {import("../../../types/domain").StretchShopContext} ctx
		 * @returns {any}
		 */
		beginAdminMfa(user, remember, ctx) {
			const { code, mfa } = this.createMfaChallenge(remember);
			return this.adapter.updateById(user._id, { $set: { "security.mfa": mfa } })
				.then(() => this.sendMfaCodeEmail(user, code, ctx))
				.then(() => this.mfaChallengeResponse(mfa.challengeId, code))
				.catch((/** @type {any} */ err) => {
					return this.adapter.updateById(user._id, { $unset: { "security.mfa": "" } })
						.catch(() => /** @type {any} */ (null))
						.then(() => {
							if (err instanceof MoleculerClientError || err?.code === 429) {
								return this.Promise.reject(err);
							}
							this.logger.error("users.login mfa email failed", err);
							return this.Promise.reject(this.mfaSendFailedError());
						});
				});
		},
	}
};
