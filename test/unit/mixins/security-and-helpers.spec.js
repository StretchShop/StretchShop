"use strict";

const path = require("path");
const os = require("os");
const fs = require("fs");
const { MoleculerClientError } = require("moleculer").Errors;
const { resolveSafePath, sanitizeUploadFilename, sanitizePathSegment, assertResolvedUnderRoot } = require("../../../mixins/path.security");
const {
	escapeRegex,
	sanitizeMongoQuery,
	allowlistQueryFields,
} = require("../../../mixins/mongo.security");
const HelpersMixin = require("../../../mixins/helpers.mixin");
const FileHelpers = require("../../../mixins/file.helpers.mixin");
const validateAddress = require("../../../mixins/validate.address.mixin");
const { isOpenApiEnabled } = require("../../../mixins/openapi.enabled");
const {
	jsonForHtmlScript,
	resolveOpenApiUiSpecUrl,
	renderOpenApiUiHtml,
	openApiUiCsp,
} = require("../../../mixins/openapi.ui-url");
const subproject = require("../../../mixins/subproject.helper");
const dbMixinFactory = require("../../../mixins/db.mixin");

function createHelpersService() {
	return {
		logger: { info() {}, warn() {}, error() {}, debug() {} },
		Promise,
		...HelpersMixin.methods,
	};
}

describe("path.security", () => {
	it("resolves a safe basename under the root", () => {
		const root = os.tmpdir();
		const resolved = resolveSafePath(root, "photo.jpg");
		expect(resolved).toBe(path.resolve(root, "photo.jpg"));
	});

	it("rejects unsafe names and empty files", () => {
		expect(() => resolveSafePath("/tmp", "bad name.jpg")).toThrow(MoleculerClientError);
		expect(() => resolveSafePath("/tmp", "")).toThrow(MoleculerClientError);
		expect(() => resolveSafePath("/tmp", "payload.exe")).not.toThrow();
		expect(() => sanitizeUploadFilename("../etc/passwd.jpg")).not.toThrow();
	});

	it("sanitizes path segments and contains resolved paths", () => {
		expect(sanitizePathSegment("about-page")).toBe("about-page");
		expect(() => sanitizePathSegment("../../app/package")).toThrow(MoleculerClientError);
		expect(() => sanitizePathSegment("foo/bar")).toThrow(MoleculerClientError);
		const root = os.tmpdir();
		const nested = path.resolve(root, "child");
		expect(assertResolvedUnderRoot(root, nested)).toBe(nested);
		expect(() => assertResolvedUnderRoot(root, path.resolve(root, "..", "etc", "passwd"))).toThrow(MoleculerClientError);
	});

	it("sanitizes upload filenames and rejects unknown extensions", () => {
		expect(sanitizeUploadFilename("My Photo!.PNG")).toEqual({ base: "My_Photo_.png", ext: "png" });
		expect(() => sanitizeUploadFilename("payload.exe")).toThrow(MoleculerClientError);
		expect(() => sanitizeUploadFilename("noext")).toThrow(MoleculerClientError);
	});

	it("rejects traversal slugs used as upload directories", () => {
		const helperMethods = require("../../../services/api/methods/helpers.methods");
		const service = {
			logger: { info() {}, warn() {}, error() {} },
			stringReplaceParams: (s) => s,
			arrayReplaceParams: (arr) => arr,
			stringChunk: (s) => s,
			...helperMethods.methods,
		};
		expect(() => service.prepareFilePathNameData(
			{ $params: {}, $ctx: { service: { settings: { assets: { folder: "/tmp" } } } } },
			{ destination: "pages/cover", stringToChunk: "../../etc", chunkSize: 0, fileName: ["cover"] },
			{},
			{ file: { filepath: "/tmp/x", originalFilename: "a.jpg" } },
			"file"
		)).toThrow(MoleculerClientError);
	});
});

describe("mongo.security", () => {
	it("escapes regex metacharacters", () => {
		expect(escapeRegex("a.b*c")).toBe("a\\.b\\*c");
		expect(escapeRegex(null)).toBe("");
	});

	it("strips forbidden operators and prototype keys", () => {
		const cleaned = sanitizeMongoQuery({
			name: "shirt",
			$where: "1==1",
			__proto__: { polluted: true },
			constructor: { prototype: {} },
			nested: { $gt: { $ne: 1 } },
		}, { allowedOperators: ["$gt"] });

		expect(cleaned.name).toBe("shirt");
		expect(cleaned.$where).toBeUndefined();
		expect(cleaned.nested).toBeUndefined();
	});

	it("keeps allowlisted operators with safe values", () => {
		const cleaned = sanitizeMongoQuery({
			price: { $gte: 10, $lte: 50 },
			tags: { $in: ["a", "b", { nested: true }] },
			active: { $exists: true },
			name: { $regex: "sh.rt" },
			$or: [{ sku: "A" }, { sku: "B" }, "skip-me"],
		}, { allowedOperators: ["$gte", "$lte", "$in", "$exists", "$regex", "$or"] });

		expect(cleaned.price.$gte).toBe(10);
		expect(cleaned.tags.$in).toEqual(["a", "b"]);
		expect(cleaned.active.$exists).toBe(true);
		expect(cleaned.name.$regex).toBeInstanceOf(RegExp);
		expect(cleaned.$or).toHaveLength(2);
	});

	it("allowlists query fields", () => {
		const query = allowlistQueryFields(
			{ name: "x", secret: "nope", $or: [{ name: "y" }] },
			["name"],
			{ allowedOperators: ["$or"] }
		);
		expect(query).toEqual({ name: "x" });
	});
});

describe("password.policy", () => {
	const { getPasswordPolicyError, assertPasswordPolicy } = require("../../../mixins/password.policy");

	it("rejects short, overlong, and denylisted passwords", () => {
		expect(getPasswordPolicyError("short")).toMatchObject({ message: "too short" });
		expect(getPasswordPolicyError("password")).toMatchObject({ message: "too common" });
		expect(getPasswordPolicyError("a".repeat(73))).toMatchObject({ message: "too long" });
		expect(getPasswordPolicyError("secret12")).toBeNull();
		expect(() => assertPasswordPolicy("password")).toThrow(MoleculerClientError);
	});
});

describe("restrictions.security", () => {
	const { restrictionMatchesRequest } = require("../../../mixins/restrictions.security");

	it("matches restriction paths case-insensitively as a prefix, not a substring", () => {
		expect(restrictionMatchesRequest("PUT /products", "PUT", "/api/v1/PRODUCTS")).toBe(true);
		expect(restrictionMatchesRequest("PUT /products", "put", "/api/v1/products")).toBe(true);
		expect(restrictionMatchesRequest("PUT /products", "GET", "/api/v1/products")).toBe(false);
		expect(restrictionMatchesRequest("PUT /products", "PUT", "/api/v1/notproducts")).toBe(false);
	});
});

describe("rate-limit.mixin", () => {
	const rateLimit = require("../../../mixins/rate-limit.mixin");
	const originalStrict = process.env.RATE_LIMIT_STRICT;
	const originalLoginLimit = process.env.RATE_LIMIT_LOGIN_LIMIT;
	const originalNodeEnv = process.env.NODE_ENV;

	beforeEach(() => {
		rateLimit.resetRateLimitBuckets();
		delete process.env.RATE_LIMIT_STRICT;
		delete process.env.RATE_LIMIT_LOGIN_LIMIT;
		process.env.NODE_ENV = "test";
	});

	afterAll(() => {
		if (originalStrict === undefined) {
			delete process.env.RATE_LIMIT_STRICT;
		} else {
			process.env.RATE_LIMIT_STRICT = originalStrict;
		}
		if (originalLoginLimit === undefined) {
			delete process.env.RATE_LIMIT_LOGIN_LIMIT;
		} else {
			process.env.RATE_LIMIT_LOGIN_LIMIT = originalLoginLimit;
		}
		process.env.NODE_ENV = originalNodeEnv;
	});

	it("keys login by email and ip so one account does not lock another", async () => {
		process.env.RATE_LIMIT_STRICT = "true";
		const service = { Promise, ...rateLimit.methods };
		const ctxA = { meta: { remoteAddress: "10.0.0.1" } };
		const ctxB = { meta: { remoteAddress: "10.0.0.1" } };
		for (let i = 0; i < 5; i++) {
			await service.enforceRateLimit(ctxA, "login", { limit: 5, windowMs: 60_000, keyExtra: "a@example.com" });
		}
		await expect(
			service.enforceRateLimit(ctxA, "login", { limit: 5, windowMs: 60_000, keyExtra: "a@example.com" })
		).rejects.toMatchObject({ code: 429 });
		await expect(
			service.enforceRateLimit(ctxB, "login", { limit: 5, windowMs: 60_000, keyExtra: "b@example.com" })
		).resolves.toBeUndefined();
	});

	it("checkOnly rejects when over limit without consuming an extra slot", async () => {
		process.env.RATE_LIMIT_STRICT = "true";
		const service = { Promise, ...rateLimit.methods };
		const ctx = { meta: { remoteAddress: "10.0.0.2" } };
		const opts = { limit: 2, windowMs: 60_000, keyExtra: "fail@example.com" };
		await service.recordRateLimitHit(ctx, "login", opts);
		await service.recordRateLimitHit(ctx, "login", opts);
		await expect(
			service.enforceRateLimit(ctx, "login", { ...opts, checkOnly: true })
		).rejects.toMatchObject({ code: 429 });
		await expect(
			service.enforceRateLimit(ctx, "login", { ...opts, checkOnly: true })
		).rejects.toMatchObject({ code: 429 });
	});

	it("resetRateLimit clears failures so login can proceed again", async () => {
		process.env.RATE_LIMIT_STRICT = "true";
		const service = { Promise, ...rateLimit.methods };
		const ctx = { meta: { remoteAddress: "10.0.0.3" } };
		const opts = { limit: 1, windowMs: 60_000, keyExtra: "ok@example.com" };
		await service.recordRateLimitHit(ctx, "login", opts);
		await expect(
			service.enforceRateLimit(ctx, "login", { ...opts, checkOnly: true })
		).rejects.toMatchObject({ code: 429 });
		await service.resetRateLimit(ctx, "login", opts);
		await expect(
			service.enforceRateLimit(ctx, "login", { ...opts, checkOnly: true })
		).resolves.toBeUndefined();
	});

	it("relaxes limits outside production unless RATE_LIMIT_STRICT=true", () => {
		process.env.NODE_ENV = "development";
		delete process.env.RATE_LIMIT_STRICT;
		const relaxed = rateLimit.resolveRateLimitOptions("register", { limit: 3, windowMs: 60_000 });
		expect(relaxed.limit).toBeGreaterThanOrEqual(50);

		process.env.RATE_LIMIT_STRICT = "true";
		const strict = rateLimit.resolveRateLimitOptions("register", { limit: 3, windowMs: 60_000 });
		expect(strict.limit).toBe(3);
	});

	it("honors RATE_LIMIT_LOGIN_LIMIT env override", () => {
		process.env.RATE_LIMIT_STRICT = "true";
		process.env.RATE_LIMIT_LOGIN_LIMIT = "7";
		const resolved = rateLimit.resolveRateLimitOptions("login", { limit: 5, windowMs: 60_000 });
		expect(resolved.limit).toBe(7);
	});
});

describe("order-work.mixin", () => {
	const OrderWorkMixin = require("../../../mixins/order-work.mixin");

	it("isolates order drafts between concurrent requests", async () => {
		const service = {
			settings: { orderTemp: {}, orderErrors: { itemErrors: [], userErrors: [], orderErrors: [] } },
			...OrderWorkMixin.methods,
		};
		const first = service.withOrderWork(async () => {
			service.getOrderWork().orderTemp = { user: { email: "a@a.a" } };
			await new Promise((r) => setTimeout(r, 20));
			return service.getOrderWork().orderTemp.user.email;
		});
		const second = service.withOrderWork(async () => {
			service.getOrderWork().orderTemp = { user: { email: "b@b.b" } };
			await new Promise((r) => setTimeout(r, 5));
			return service.getOrderWork().orderTemp.user.email;
		});
		const [a, b] = await Promise.all([first, second]);
		expect(a).toBe("a@a.a");
		expect(b).toBe("b@b.b");
	});

	it("keeps order drafts on ctx.locals across async hops", async () => {
		const service = {
			settings: { orderTemp: {}, orderErrors: { itemErrors: [], userErrors: [], orderErrors: [] } },
			...OrderWorkMixin.methods,
		};
		const ctxA = { meta: {}, locals: {} };
		const ctxB = { meta: {}, locals: {} };
		const first = service.withOrderWork(ctxA, async () => {
			service.getOrderWork(ctxA).orderTemp = { user: { email: "a@a.a" } };
			await new Promise((r) => setTimeout(r, 20));
			return service.getOrderWork(ctxA).orderTemp.user.email;
		});
		const second = service.withOrderWork(ctxB, async () => {
			service.getOrderWork(ctxB).orderTemp = { user: { email: "b@b.b" } };
			await new Promise((r) => setTimeout(r, 5));
			return service.getOrderWork(ctxB).orderTemp.user.email;
		});
		const [a, b] = await Promise.all([first, second]);
		expect(a).toBe("a@a.a");
		expect(b).toBe("b@b.b");
		expect(ctxA.locals.orderWork.orderTemp.user.email).toBe("a@a.a");
		expect(ctxB.locals.orderWork.orderTemp.user.email).toBe("b@b.b");
		expect(ctxA.meta.orderWork).toBeUndefined();
		expect(ctxB.meta.orderWork).toBeUndefined();
	});

	it("does not store in-flight checkout data on this.settings", () => {
		const service = {
			settings: { orderTemp: { leaked: true }, orderErrors: { itemErrors: [], userErrors: [], orderErrors: [] } },
			...OrderWorkMixin.methods,
		};
		const ctx = { meta: {}, locals: {} };
		service.withOrderWork(ctx, () => {
			service.getOrderWork(ctx).orderTemp = { user: { email: "a@a.a" } };
		});
		expect(service.settings.orderTemp).toEqual({ leaked: true });
		expect(ctx.locals.orderWork.orderTemp.user.email).toBe("a@a.a");
	});
});

describe("order-params.security", () => {
	const {
		pickAllowedOrderParams,
		hasAllowedOrderParamUpdates,
		mergeAllowedOrderParams,
	} = require("../../../mixins/order-params.security");

	const orderTemplate = {
		lang: { code: "sk", longCode: "sk-SK", name: "Slovensky" },
		country: { code: "SK", name: "Slovakia" },
		addresses: {
			invoiceAddress: null,
			deliveryAddress: null,
		},
		dates: {
			datePaid: null,
			userConfirmation: null,
		},
		data: {
			deliveryData: null,
			paymentData: null,
			couponData: null,
			subscription: null,
		},
		notes: {
			customerNote: null,
		},
		items: [{ _id: "p1", price: 100 }],
		prices: { priceTotal: 10 },
		status: "cart",
	};

	it("rejects prototype pollution keys and unknown top-level fields", () => {
		const picked = pickAllowedOrderParams({
			__proto__: { polluted: true },
			constructor: { prototype: {} },
			prototype: { polluted: true },
			status: "saved",
			prices: { priceTotal: 0 },
			notes: { customerNote: "hello" },
		});
		expect(picked).toEqual({ notes: { customerNote: "hello" } });
		expect(hasAllowedOrderParamUpdates({
			__proto__: { polluted: true },
		})).toBe(false);
	});

	it("merges only allowlisted nested checkout fields", () => {
		const merged = mergeAllowedOrderParams(
			JSON.parse(JSON.stringify(orderTemplate)),
			{
				addresses: {
					invoiceAddress: {
						email: "buyer@example.com",
						nameFirst: "Jane",
						__proto__: { polluted: true },
					},
				},
				data: {
					deliveryData: {
						codename: {
							physical: { value: "personally", price: 0, taxData: { tax: 0 } },
						},
					},
					paymentData: {
						codename: "online_stripe",
						price: 0,
						name: { en: "Free" },
						taxData: { tax: 0 },
					},
				},
				dates: { userConfirmation: 123 },
			}
		);

		expect(merged.addresses.invoiceAddress).toEqual({
			email: "buyer@example.com",
			nameFirst: "Jane",
		});
		expect(merged.data.deliveryData.codename.physical).toEqual({
			value: "personally",
		});
		expect(merged.data.paymentData).toEqual({
			codename: "online_stripe",
		});
		expect(merged.dates.userConfirmation).toBe(123);
		expect(merged.status).toBe("cart");
		expect(merged.prices.priceTotal).toBe(10);
		expect(Object.prototype.polluted).toBeUndefined();
	});

	it("blocks client items, prices, payment date, and subscription terms", () => {
		const attackPayload = {
			items: [{ _id: "hack", price: 0.01, amount: 1, data: { subscription: { period: "day", cycles: 1 } } }],
			prices: { priceTotal: 0.01, priceItems: 0.01 },
			status: "paid",
			dates: {
				datePaid: "2020-01-01T00:00:00.000Z",
				userConfirmation: Date.now(),
			},
			data: {
				subscription: {
					period: "day",
					duration: 1,
					cycles: 999,
				},
				paymentData: {
					codename: "online_stripe",
					price: 0,
				},
			},
		};

		const picked = pickAllowedOrderParams(attackPayload);
		expect(picked.items).toBeUndefined();
		expect(picked.prices).toBeUndefined();
		expect(picked.status).toBeUndefined();
		expect(picked.dates).toEqual({ userConfirmation: attackPayload.dates.userConfirmation });
		expect(picked.data.subscription).toBeUndefined();
		expect(picked.data.paymentData).toEqual({ codename: "online_stripe" });

		const merged = mergeAllowedOrderParams(
			JSON.parse(JSON.stringify(orderTemplate)),
			attackPayload
		);
		expect(merged.items).toEqual([{ _id: "p1", price: 100 }]);
		expect(merged.prices.priceTotal).toBe(10);
		expect(merged.status).toBe("cart");
		expect(merged.dates.datePaid).toBeNull();
		expect(merged.data.subscription).toBeNull();
	});

	it("keeps a pickup destination and drops extra delivery fields", () => {
		const picked = pickAllowedOrderParams({
			data: {
				deliveryData: {
					codename: { physical: { value: "packeta", price: 5 } },
					destination: {
						supplier: "packeta",
						externalId: "42",
						name: "Z-BOX",
						street: "Main",
						city: "Bratislava",
						zip: "81101",
						country: "sk",
						raw: { secret: true },
						trackingId: "Z1",
					},
					expedition: { trackingId: "Z1" },
				},
			},
		});

		expect(picked.data.deliveryData.destination).toEqual({
			supplier: "packeta",
			externalId: "42",
			name: "Z-BOX",
			street: "Main",
			city: "Bratislava",
			zip: "81101",
			country: "sk",
		});
		expect(picked.data.deliveryData.expedition).toBeUndefined();
		expect(picked.data.deliveryData.codename.physical).toEqual({ value: "packeta" });
	});

	it("blocks the reported deliveryData __proto__ pollution payload", () => {
		const attackPayload = {
			orderParams: {
				data: {
					deliveryData: {
						__proto__: { Polluted: "MARKER" },
					},
				},
			},
		};

		expect(pickAllowedOrderParams(attackPayload.orderParams)).toEqual({});
		expect(hasAllowedOrderParamUpdates(attackPayload.orderParams)).toBe(false);

		const merged = mergeAllowedOrderParams(
			JSON.parse(JSON.stringify(orderTemplate)),
			attackPayload.orderParams
		);
		expect(merged.data.deliveryData).toBeNull();
		expect({}.Polluted).toBeUndefined();
		expect(Object.prototype.Polluted).toBeUndefined();
	});
});

describe("helpers.mixin", () => {
	const service = createHelpersService();

	it("chunks strings and replaces params", () => {
		expect(service.stringChunk("abcdef", 2, "/")).toBe("ab/cd/ef");
		expect(service.stringChunk("", 2, "/")).toBe("");
		expect(service.stringReplaceParams("/:lang/page/:slug", { lang: "en", slug: "about" })).toBe("/en/page/about");
		expect(service.arrayReplaceParams(["/:lang", "/static"], { lang: "sk" })).toEqual(["/sk", "/static"]);
		expect(service.arrayReplaceParams([], { lang: "sk" })).toEqual([]);
	});

	it("rounds and formats prices", () => {
		expect(service.roundNumber(1.234)).toBeCloseTo(1.23);
		expect(service.roundNumber(1.235, 2)).toBeCloseTo(1.24);
		expect(service.roundNumber(10)).toBe(10);
		expect(service.formatPrice(1.239)).toBe(1.24);
	});

	it("picks values, sorts objects, and reads addresses", () => {
		expect(service.getValueByCode([{ code: "en", name: "English" }, { code: "sk" }], "sk")).toEqual({ code: "sk" });
		expect(service.sortObject({ b: 2, a: { d: 1, c: 0 } })).toEqual({ a: { c: 0, d: 1 }, b: 2 });
		const user = {
			addresses: [
				{ type: "invoice", city: "Bratislava" },
				{ type: "delivery", city: "Kosice" },
			],
		};
		expect(service.getUserAddress(user, "delivery").city).toBe("Kosice");
		expect(service.getUserAddress(user).city).toBe("Bratislava");
		expect(service.getUserAddress({})).toBeNull();
	});

	it("computes VAT and IT tax data", () => {
		const vat = service.getProductTaxData({ price: 100 }, { global: { taxDecimal: 0.2 }, taxType: "VAT" });
		expect(vat.taxData.priceWithTax).toBe(100);
		expect(vat.taxData.priceWithoutTax).toBe(80);

		const it = service.getProductTaxData({ price: 100, tax: 0.1 }, { global: { taxDecimal: 0.2 }, taxType: "IT" });
		expect(it.taxData.priceWithoutTax).toBe(100);
		expect(it.taxData.priceWithTax).toBe(110);
	});

	it("reads request data, strips diacritics, and merges objects", () => {
		const ctx = {
			options: {
				parentCtx: {
					params: {
						req: {
							parsedUrl: "/en/products",
							query: { q: "shirt" },
							headers: { host: "example.com" },
						},
					},
				},
			},
		};
		expect(service.getRequestData(ctx)).toMatchObject({
			url: { string: "/en/products", array: ["", "en", "products"] },
			query: { q: "shirt" },
			headers: { host: "example.com" },
		});
		expect(service.removeDiacritics("čučoriedka")).toBe("cucoriedka");
		expect(service.updateObject({ a: 1, nested: { b: 2 } }, { nested: { c: 3 }, d: 4, constructor: { x: 1 } }))
			.toEqual({ a: 1, nested: { b: 2, c: 3 }, d: 4 });
		expect(service.updateObject(null, { a: 1 })).toBeUndefined();
	});

	it("strips javascript from strings, objects, and arrays", () => {
		expect(service.removeJavascriptTag(null)).toBeNull();
		expect(service.unJsString("<script>alert(1)</script>safe")).not.toMatch(/script/i);
		expect(service.unJsString({ html: "<script>x</script>ok" }).html).toContain("ok");
		expect(service.unJsString(["<script>x</script>ok"])[0]).toContain("ok");
	});

	it("adds months and days and merges content-dependency codes", () => {
		const jan31 = new Date(2024, 0, 31);
		expect(service.addMonths(jan31, 1).getMonth()).toBe(1);
		expect(service.addDays(new Date("2024-01-01T00:00:00Z"), 2).getUTCDate()).toBe(3);
		expect(service.mergeContentDependencyCodes(["a"], ["a", "b"])).toEqual(["a", "b"]);
		expect(service.mergeContentDependencyCodes(null, "nope")).toEqual([]);
	});

	it("extracts and restores subscription content dependencies", async () => {
		expect(service.getContentDependencyRemovalParamsFromSubscription({})).toBeNull();
		const subscription = {
			userId: "user-1",
			data: { product: { contentDependency: true, orderCode: "P-1" } },
		};
		expect(service.getContentDependencyRemovalParamsFromSubscription(subscription)).toEqual({
			userId: "user-1",
			productCodes: ["P-1"],
		});

		const ctx = { call: jest.fn().mockResolvedValue(true) };
		await expect(service.removeSubscriptionContentDependencies(ctx, {})).resolves.toBeNull();
		await service.restoreSubscriptionContentDependencies(ctx, subscription);
		expect(ctx.call).toHaveBeenCalledWith("users.addContentDependencies", {
			userId: "user-1",
			productCodes: ["P-1"],
		});
	});

	it("rejects non-admins", async () => {
		await expect(service.requireAdmin({ meta: { user: { type: "user" } } })).rejects.toMatchObject({ code: 403 });
		expect(service.requireAdmin({ meta: { user: { type: "admin" } } })).toBeNull();
	});
});

describe("file.helpers.mixin", () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ss-file-helpers-"));
	const service = {
		logger: { info() {}, warn() {}, error() {} },
		...FileHelpers.methods,
	};

	afterAll(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it("splits paths and reads files with language fallback", async () => {
		expect(service.splitPath("/pages/about-en.html")).toMatchObject({
			name: "about",
			lang: "en",
			ext: "html",
		});
		expect(service.getExtension("cover.jpg")).toBe("jpg");
		expect(service.removeParentTraversing("../resources/pages")).toBe("resources/pages");

		const withLang = path.join(tmpDir, "page-en.html");
		fs.writeFileSync(withLang, "hello-en");
		await expect(service.getCorrectFile(withLang)).resolves.toBe("hello-en");
		await expect(service.fileExists(withLang)).resolves.toBe(true);

		const missingLang = path.join(tmpDir, "fallback-sk.html");
		const noLang = path.join(tmpDir, "fallback.html");
		fs.writeFileSync(noLang, "hello");
		await expect(service.getCorrectFile(missingLang)).resolves.toBe("hello");
		expect(service.getCorrectFile(path.join(tmpDir, "missing-en.html"))).toBeNull();
	});
});

describe("validate.address.mixin", () => {
	it("reports empty required fields", () => {
		const result = validateAddress({
			nameFirst: "Jane",
			nameLast: "",
			street: "Main",
			zip: "123",
			city: "Town",
			country: "SK",
			phone: "123",
			street2: "",
		});
		expect(result.result).toBe(false);
		expect(result.errors).toEqual([{ name: "nameLast", action: "is empty" }]);
	});
});

describe("openapi.enabled", () => {
	const original = { ...process.env };

	afterEach(() => {
		process.env.NODE_ENV = original.NODE_ENV;
		if (original.OPENAPI_ENABLED === undefined) {
			delete process.env.OPENAPI_ENABLED;
		} else {
			process.env.OPENAPI_ENABLED = original.OPENAPI_ENABLED;
		}
		if (original.SITE_URL === undefined) {
			delete process.env.SITE_URL;
		} else {
			process.env.SITE_URL = original.SITE_URL;
		}
	});

	it("follows explicit flags, env, and demo host", () => {
		process.env.OPENAPI_ENABLED = "true";
		expect(isOpenApiEnabled()).toBe(true);
		process.env.OPENAPI_ENABLED = "false";
		expect(isOpenApiEnabled()).toBe(false);
		delete process.env.OPENAPI_ENABLED;
		process.env.NODE_ENV = "production";
		process.env.SITE_URL = "https://demo.stretchshop.app";
		expect(isOpenApiEnabled()).toBe(true);
		process.env.SITE_URL = "https://shop.example.com";
		expect(isOpenApiEnabled()).toBe(false);
	});
});

describe("openapi.ui-url", () => {
	const xssUrl = "</script><script>alert(1)</script>";

	it("accepts missing or local schema url and rejects anything else", () => {
		expect(resolveOpenApiUiSpecUrl(undefined).url).toBe("/openapi/openapi.json");
		expect(resolveOpenApiUiSpecUrl("").url).toBe("/openapi/openapi.json");
		expect(resolveOpenApiUiSpecUrl("/openapi/openapi.json").url).toBe("/openapi/openapi.json");
		expect(resolveOpenApiUiSpecUrl(xssUrl).ok).toBe(false);
		expect(resolveOpenApiUiSpecUrl("javascript:alert(1)").ok).toBe(false);
		expect(resolveOpenApiUiSpecUrl("https://evil.example/openapi.json").ok).toBe(false);
		expect(resolveOpenApiUiSpecUrl("//evil.example/openapi/openapi.json").ok).toBe(false);
	});

	it("encodes script-breakout sequences in JSON embedded in HTML", () => {
		const encoded = jsonForHtmlScript({ url: xssUrl });
		expect(encoded).not.toMatch(/<\/script>/i);
		expect(encoded).toContain("\\u003c/script\\u003e");
	});

	it("renders UI HTML that cannot close the settings script with a hostile url", () => {
		const html = renderOpenApiUiHtml({
			specUrl: xssUrl,
			assetsPath: "/openapi/assets",
			oauth2RedirectUrl: "/openapi/oauth2-redirect",
			nonce: "test-nonce",
		});
		expect(html).not.toContain(xssUrl);
		expect(html).toContain("\\u003c/script\\u003e");
		expect(html).toContain("nonce=\"test-nonce\"");
		expect(openApiUiCsp("test-nonce")).toContain("script-src 'nonce-test-nonce' 'self'");
	});
});

describe("openapi.ui action", () => {
	const openapi = require("../../../services/openapi/openapi.service");
	const xssUrl = "</script><script>alert(1)</script>";
	const service = {
		getOpenApiPaths: async () => ({
			schemaPath: "/openapi/openapi.json",
			assetsPath: "/openapi/assets",
			oauth2RedirectPath: "/openapi/oauth2-redirect",
		}),
		settings: {},
	};

	it("rejects a script-breakout url query", async () => {
		const ctx = { params: { url: xssUrl }, meta: {} };
		await expect(openapi.actions.ui.handler.call(service, ctx)).rejects.toMatchObject({
			code: 400,
			type: "INVALID_OPENAPI_URL",
		});
	});

	it("serves the local spec when url is omitted", async () => {
		const ctx = { params: {}, meta: {} };
		const html = await openapi.actions.ui.handler.call(service, ctx);
		expect(html).toContain("/openapi/openapi.json");
		expect(html).not.toContain(xssUrl);
		expect(ctx.meta.$responseHeaders["Content-Security-Policy"]).toMatch(/nonce-/);
		expect(ctx.meta.$responseHeaders["Cross-Origin-Opener-Policy"]).toBe("same-origin");
		expect(ctx.meta.$responseHeaders["Cross-Origin-Resource-Policy"]).toBe("same-origin");
	});
});

describe("security.headers", () => {
	const {
		shopContentSecurityPolicy,
		applyBaselineSecurityHeaders,
	} = require("../../../mixins/security.headers");

	it("builds a CSP with script-src, object-src, and base-uri beyond frame-ancestors", () => {
		const originalScriptSrc = process.env.CSP_SCRIPT_SRC;
		const originalFull = process.env.CONTENT_SECURITY_POLICY;
		delete process.env.CSP_SCRIPT_SRC;
		delete process.env.CONTENT_SECURITY_POLICY;
		try {
			const csp = shopContentSecurityPolicy();
			expect(csp).toMatch(/script-src/);
			expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
			expect(csp).toMatch(/object-src 'none'/);
			expect(csp).toMatch(/base-uri 'none'/);
			expect(csp).toMatch(/frame-ancestors 'none'/);
			expect(csp).toMatch(/https:\/\/js\.stripe\.com/);
			expect(csp).toMatch(/script-src[^;]*https:\/\/\*\.js\.stripe\.com/);
			expect(csp).toMatch(/script-src[^;]*https:\/\/www\.google\.com\/recaptcha\//);
			expect(csp).toMatch(/script-src[^;]*https:\/\/www\.gstatic\.com\/recaptcha\//);
			expect(csp).toMatch(/script-src[^;]*https:\/\/www\.googletagmanager\.com/);
			expect(csp).toMatch(/script-src[^;]*https:\/\/widget\.packeta\.com/);
			expect(csp).toMatch(/connect-src[^;]*https:\/\/api\.stripe\.com/);
			expect(csp).toMatch(/connect-src[^;]*https:\/\/www\.google\.com\/recaptcha\//);
			expect(csp).toMatch(/connect-src[^;]*https:\/\/\*\.google-analytics\.com/);
			expect(csp).toMatch(/connect-src[^;]*https:\/\/widget\.packeta\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/hooks\.stripe\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/link\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/recaptcha\.google\.com\/recaptcha\//);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/widget\.packeta\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/backup\.widget\.packeta\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/www\.youtube\.com/);
			expect(csp).toMatch(/frame-src[^;]*https:\/\/player\.vimeo\.com/);
		} finally {
			if (originalScriptSrc === undefined) {
				delete process.env.CSP_SCRIPT_SRC;
			} else {
				process.env.CSP_SCRIPT_SRC = originalScriptSrc;
			}
			if (originalFull === undefined) {
				delete process.env.CONTENT_SECURITY_POLICY;
			} else {
				process.env.CONTENT_SECURITY_POLICY = originalFull;
			}
		}
	});

	it("sets COOP and CORP and leaves COEP off by default", () => {
		const headers = {};
		const res = {
			setHeader(name, value) {
				headers[name] = value;
			},
		};
		const originalCoep = process.env.COEP_REQUIRE_CORP;
		delete process.env.COEP_REQUIRE_CORP;
		applyBaselineSecurityHeaders(res, { cookiesSecure: false, coepRequireCorp: false });
		expect(res.cspNonce).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(headers["Content-Security-Policy"]).toMatch(new RegExp(`script-src[^;]*'nonce-${res.cspNonce}'`));
		expect(headers["Content-Security-Policy"]).toMatch(/script-src/);
		expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
		expect(headers["Cross-Origin-Resource-Policy"]).toBe("same-origin");
		expect(headers["Cross-Origin-Embedder-Policy"]).toBeUndefined();
		expect(headers["X-Frame-Options"]).toBe("DENY");
		expect(headers["Permissions-Policy"]).toMatch(/geolocation=\(self "https:\/\/widget\.packeta\.com"/);
		if (originalCoep === undefined) {
			delete process.env.COEP_REQUIRE_CORP;
		} else {
			process.env.COEP_REQUIRE_CORP = originalCoep;
		}
	});

	it("enables COEP only when requested", () => {
		const headers = {};
		const res = {
			setHeader(name, value) {
				headers[name] = value;
			},
		};
		applyBaselineSecurityHeaders(res, { coepRequireCorp: true });
		expect(headers["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
	});

	it("appends CSP_SCRIPT_SRC to the default script-src", () => {
		const original = process.env.CSP_SCRIPT_SRC;
		const originalFull = process.env.CONTENT_SECURITY_POLICY;
		delete process.env.CONTENT_SECURITY_POLICY;
		process.env.CSP_SCRIPT_SRC = "'unsafe-inline'";
		try {
			const csp = shopContentSecurityPolicy();
			expect(csp).toMatch(/script-src[^;]*'unsafe-inline'/);
			expect(csp).toMatch(/script-src[^;]*https:\/\/js\.stripe\.com/);
		} finally {
			if (original === undefined) {
				delete process.env.CSP_SCRIPT_SRC;
			} else {
				process.env.CSP_SCRIPT_SRC = original;
			}
			if (originalFull === undefined) {
				delete process.env.CONTENT_SECURITY_POLICY;
			} else {
				process.env.CONTENT_SECURITY_POLICY = originalFull;
			}
		}
	});

	it("uses CONTENT_SECURITY_POLICY when set", () => {
		const original = process.env.CONTENT_SECURITY_POLICY;
		process.env.CONTENT_SECURITY_POLICY = "default-src 'none'; script-src 'self'\n";
		try {
			expect(shopContentSecurityPolicy()).toBe("default-src 'none'; script-src 'self'");
		} finally {
			if (original === undefined) {
				delete process.env.CONTENT_SECURITY_POLICY;
			} else {
				process.env.CONTENT_SECURITY_POLICY = original;
			}
		}
	});

	it("adds the response nonce to the default script-src", () => {
		const originalScriptSrc = process.env.CSP_SCRIPT_SRC;
		const originalFull = process.env.CONTENT_SECURITY_POLICY;
		delete process.env.CSP_SCRIPT_SRC;
		delete process.env.CONTENT_SECURITY_POLICY;
		try {
			const csp = shopContentSecurityPolicy("abc123");
			expect(csp).toMatch(/script-src 'self' 'nonce-abc123'/);
			expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
		} finally {
			if (originalScriptSrc === undefined) {
				delete process.env.CSP_SCRIPT_SRC;
			} else {
				process.env.CSP_SCRIPT_SRC = originalScriptSrc;
			}
			if (originalFull === undefined) {
				delete process.env.CONTENT_SECURITY_POLICY;
			} else {
				process.env.CONTENT_SECURITY_POLICY = originalFull;
			}
		}
	});

	it("adds the response nonce to a CONTENT_SECURITY_POLICY override", () => {
		const original = process.env.CONTENT_SECURITY_POLICY;
		process.env.CONTENT_SECURITY_POLICY = "default-src 'none'; script-src 'self'";
		try {
			expect(shopContentSecurityPolicy("abc123")).toBe("default-src 'none'; script-src 'nonce-abc123' 'self'");
			process.env.CONTENT_SECURITY_POLICY = "default-src 'none'; script-src 'nonce-abc123' 'self'";
			expect(shopContentSecurityPolicy("abc123")).toBe("default-src 'none'; script-src 'nonce-abc123' 'self'");
			process.env.CONTENT_SECURITY_POLICY = "default-src 'none'";
			expect(shopContentSecurityPolicy("abc123")).toBe("default-src 'none'; script-src 'nonce-abc123'");
		} finally {
			if (original === undefined) {
				delete process.env.CONTENT_SECURITY_POLICY;
			} else {
				process.env.CONTENT_SECURITY_POLICY = original;
			}
		}
	});

	it("sets HSTS when cookies are marked secure", () => {
		const headers = {};
		const res = {
			setHeader(name, value) {
				headers[name] = value;
			},
		};
		applyBaselineSecurityHeaders(res, { cookiesSecure: true, coepRequireCorp: false, nonce: "abc123" });
		expect(headers["Strict-Transport-Security"]).toMatch(/max-age=31536000/);
		expect(headers["Content-Security-Policy"]).toMatch(/'nonce-abc123'/);
	});
});

describe("subproject.helper", () => {
	it("merges missing aliases protectively", () => {
		const merged = subproject.mergePropertiesProtective(
			{ keep: 1, aliases: { a: 1 } },
			{ keep: 9, extra: 2 }
		);
		expect(merged).toEqual({ keep: 1, aliases: { a: 1 }, extra: 2 });
		expect(subproject.subprojectPathFix(__dirname, "/does-not-exist.js")).toContain("does-not-exist.js");
	});
});

describe("db.mixin methods", () => {
	const originalMongoUri = process.env.MONGO_URI;
	process.env.MONGO_URI = "mongodb://localhost:27017/coverage-test";
	const mixin = dbMixinFactory("coverage-collection");
	if (originalMongoUri === undefined) {
		delete process.env.MONGO_URI;
	} else {
		process.env.MONGO_URI = originalMongoUri;
	}
	const service = {
		...mixin.methods,
		adapter: {
			stringToObjectID: (id) => ({ oid: id }),
		},
	};

	it("normalizes ids and sanitizes updates", () => {
		expect(service.idToString(null)).toBeNull();
		expect(service.idToString("abc")).toBe("abc");
		expect(service.idToString(["nested"])).toBe("nested");
		expect(service.idToString({ $oid: "oid-1" })).toBe("oid-1");
		expect(service.idToString({ toHexString: () => "hex" })).toBe("hex");
		expect(service.sanitizeForMongoUpdate(10n)).toBe(10);
		expect(service.sanitizeForMongoUpdate({ a: new Date("2024-01-01"), b: [1, 2] })).toMatchObject({
			b: [1, 2],
		});
		const request = { query: { _id: "507f1f77bcf86cd799439011" } };
		service.fixRequestIds(request);
		expect(request.query._id).toEqual({ oid: "507f1f77bcf86cd799439011" });
	});
});
