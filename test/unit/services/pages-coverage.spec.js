"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const helpers = require("../../../services/pages/methods/helpers.methods");
const listMixin = require("../../../services/pages/mixins/pages.actions.list.mixin");
const contentMixin = require("../../../services/pages/mixins/pages.actions.content.mixin");
const FileHelpers = require("../../../mixins/file.helpers.mixin");

function createService(extra = {}) {
	return {
		logger: { info() { }, warn() { }, error() { }, debug() { } },
		Promise,
		settings: { paths: { resources: "resources", assets: "public" } },
		schema: { methods: {} },
		removeParentTraversing: FileHelpers.methods.removeParentTraversing,
		...helpers.methods,
		...extra,
	};
}

describe("pages helpers", () => {
	const service = createService();

	it("builds template vars and falls back to default", () => {
		const vars = service.getTemplateVars("en", "about---docs");
		expect(vars.pageName).toBe("default");
		expect(vars.templateName).toBe("docs");
		expect(vars.filepath).toContain("default-en.html");
	});

	it("always uses the homepage subtype for the homepage slug", () => {
		const withoutSubtype = service.getTemplateVars("en", "homepage");
		expect(withoutSubtype.pageName).toBe("homepage");
		expect(withoutSubtype.templateName).toBe("_default");
		expect(withoutSubtype.filepath).toContain("homepage-en.html");

		const otherSubtype = service.getTemplateVars("en", "homepage", "pricing");
		expect(otherSubtype.pageName).toBe("homepage");
		expect(otherSubtype.templateName).toBe("_default");

		const slugSubtype = service.getTemplateVars("sk", "homepage", "slug");
		expect(slugSubtype.pageName).toBe("homepage");
		expect(slugSubtype.templateName).toBe("_default");
		expect(slugSubtype.filepath).toContain("homepage-sk.html");
	});

	it("uses the subtype template by default", () => {
		const vars = service.getTemplateVars("sk", "mrkvanux", "pricing");
		expect(vars.pageName).toBe("pricing");
		expect(vars.templateName).toBe("_default");
		expect(vars.filepath).toContain("pricing-sk.html");
		expect(vars.parentDir).toContain("pricing");
	});

	it("uses the subtype template instead of a directory named after the slug", () => {
		const vars = service.getTemplateVars("en", "info", "pricing");
		expect(vars.pageName).toBe("pricing");
		expect(vars.templateName).toBe("_default");
	});

	it("falls back to default when the page has no subtype", () => {
		const vars = service.getTemplateVars("en", "info");
		expect(vars.pageName).toBe("default");
		expect(vars.templateName).toBe("_default");
	});

	it("falls back to default when the subtype template is missing", () => {
		const vars = service.getTemplateVars("en", "about", "missing-subtype");
		expect(vars.pageName).toBe("default");
		expect(vars.templateName).toBe("_default");
	});

	it("loads a per-slug template from _slugs when subtype is slug", () => {
		const fs = require("fs");
		const os = require("os");
		const path = require("path");
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pages-"));
		try {
			const dir = path.join(root, "pages", "_slugs", "mrkvanux");
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(path.join(dir, "mrkvanux-sk.html"), "slug template");
			const slugService = createService({
				settings: { paths: { resources: root, assets: "public" } },
			});
			const vars = slugService.getTemplateVars("sk", "mrkvanux", "slug");
			expect(vars.templateName).toBe("_slugs");
			expect(vars.pageName).toBe("mrkvanux");
			expect(vars.filepath).toBe(path.join(dir, "mrkvanux-sk.html"));
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("falls back to default when subtype slug has no template", () => {
		const vars = service.getTemplateVars("en", "mrkvanux", "slug");
		expect(vars.pageName).toBe("default");
		expect(vars.templateName).toBe("_default");
	});

	it("attaches parent category details", () => {
		const result = service.pageGlobalResultHelper_ParentCat(
			{ staticData: {}, data: {}, global: {} },
			{ slug: "news" },
			[true, true]
		);
		expect(result.staticData.parentCategoryDetail.slug).toBe("news");
		expect(result.data.parentCategoryDetail.slug).toBe("news");
		expect(result.global.parentCategoryDetail.slug).toBe("news");
	});

	it("extracts page functions from placeholders", () => {
		expect(service.getPageFunctions("{{{getProductsById(123)}}}")).toEqual([
			{ method: "getProductsById", params: ["123"] },
		]);
		expect(service.getPageFunctions(
			"{{{getProductsById(A;B)}}} <p>x</p> {{{getProductsById(bestsellers-5)}}}"
		)).toEqual([
			{ method: "getProductsById", params: ["A", "B"] },
			{ method: "getProductsById", params: ["bestsellers-5"] },
		]);
		expect(service.checkAndRunPageFunctions({}, { data: { blocks: [{}] } }, "en")).toBeUndefined();
	});

	it("does not run filterFields or other DbService helpers from page bodies", async () => {
		const filterFields = jest.fn(() => ({ leaked: "JWT_SECRET" }));
		const service = createService({
			schema: { methods: { filterFields } },
			filterFields,
		});
		const page = {
			data: {
				blocks: [{
					en: "{{{filterFields(broker.services.$.settings.JWT_SECRET)}}}",
				}],
			},
		};
		const result = await service.checkAndRunPageFunctions({}, page, "en");
		expect(filterFields).not.toHaveBeenCalled();
		expect(JSON.stringify(result || [])).not.toContain("JWT_SECRET");
	});

	it("rejects path-traversal page slugs", () => {
		const service = createService();
		expect(() => service.getTemplateVars("en", "../../app/package")).toThrow(MoleculerClientError);
		expect(() => service.getTemplateVars("en", "..%2F..%2Fapp%2Fpackage")).toThrow(MoleculerClientError);
	});

	it("filters inactive pages for non-admins", () => {
		const adminQuery = service.filterOnlyActivePages({ $and: [] }, { meta: { user: { type: "admin" } } });
		expect(adminQuery.$and).toHaveLength(0);

		const publicQuery = service.filterOnlyActivePages({ $and: [] }, { meta: { user: { type: "user" } } });
		expect(publicQuery.$and).toHaveLength(2);
	});
});

describe("pages.pagesList", () => {
	it("lists pages for a category with subcategories", async () => {
		const service = createService();
		const ctx = {
			params: { category: "news", filter: { query: { slug: "about" }, limit: 200 } },
			meta: { user: { type: "user" } },
			call: jest.fn((action) => {
				if (action === "categories.detail") {
					return Promise.resolve({ pathSlug: "news", subsSlugs: ["news/blog"] });
				}
				if (action === "pages.find") {
					return Promise.resolve([{ slug: "about" }]);
				}
				if (action === "categories.findActive") {
					return Promise.resolve([{ slug: "blog" }]);
				}
				if (action === "pages.count") {
					return Promise.resolve(3);
				}
				return Promise.resolve([]);
			}),
		};

		const result = await listMixin.actions.pagesList.handler.call(service, ctx);
		expect(result.results).toEqual([{ slug: "about" }]);
		expect(result.categories).toEqual([{ slug: "blog" }]);
		expect(result.filteredPagesCount).toBe(3);
		expect(ctx.call).toHaveBeenCalledWith("pages.find", expect.objectContaining({
			limit: 100,
			sort: "-dates.dateUpdated",
		}));
	});

	it("rejects when the category lookup fails", async () => {
		const service = createService();
		const ctx = {
			params: { category: "missing" },
			call: jest.fn().mockRejectedValue(new Error("no category")),
		};
		await expect(listMixin.actions.pagesList.handler.call(service, ctx)).rejects.toBeInstanceOf(MoleculerClientError);
	});
});

describe("pages.findWithCount", () => {
	it("returns results with count", async () => {
		const service = createService();
		const ctx = {
			params: {
				query: { categories: { $in: ["news"] }, pages: { $in: ["about"] } },
				limit: 200,
				offset: 10,
				sort: "slug",
			},
			meta: { user: { type: "admin" } },
			call: jest.fn((action) => {
				if (action === "pages.find") {
					return Promise.resolve([{ slug: "about" }]);
				}
				if (action === "pages.count") {
					return Promise.resolve(1);
				}
				return Promise.resolve([]);
			}),
		};

		const result = await listMixin.actions.findWithCount.handler.call(service, ctx);
		expect(result.results).toEqual([{ slug: "about" }]);
		expect(result.filteredPagesCount).toBe(1);
		expect(result.categories).toEqual(["news"]);
	});

	it("skips count when minimalData is true", async () => {
		const service = createService();
		const ctx = {
			params: { query: {}, minimalData: true },
			meta: { user: { type: "admin" } },
			call: jest.fn().mockResolvedValue([]),
		};
		const result = await listMixin.actions.findWithCount.handler.call(service, ctx);
		expect(result.results).toEqual([]);
		expect(result.filteredPagesCount).toBeUndefined();
	});

	it("drops $where from pages.findWithCount client queries", async () => {
		const service = createService();
		const ctx = {
			params: {
				query: { $where: "return 6*7==42", categories: { $in: ["news"] } },
			},
			meta: { user: { type: "admin" } },
			call: jest.fn((action) => {
				if (action === "pages.find") {
					return Promise.resolve([]);
				}
				if (action === "pages.count") {
					return Promise.resolve(0);
				}
				return Promise.resolve([]);
			}),
		};
		await listMixin.actions.findWithCount.handler.call(service, ctx);
		const findArgs = ctx.call.mock.calls.find((c) => c[0] === "pages.find")[1];
		expect(JSON.stringify(findArgs.query)).not.toContain("$where");
		expect(JSON.stringify(findArgs.query)).not.toContain("6*7");
	});
});

describe("pages content actions", () => {
	it("converts string ids in findWithId", async () => {
		const service = createService({
			fixStringToId: (id) => ({ oid: id }),
			adapter: { find: jest.fn().mockResolvedValue([{ slug: "about" }]) },
		});
		const result = await contentMixin.actions.findWithId.handler.call(service, {
			params: { query: { _id: "507f1f77bcf86cd799439011" } },
		});
		expect(service.adapter.find).toHaveBeenCalledWith({
			query: { _id: { oid: "507f1f77bcf86cd799439011" } },
		});
		expect(result).toEqual([{ slug: "about" }]);
	});

	it("loads page detail with language fallback", async () => {
		const service = createService({
			getPageDetail: jest.fn().mockResolvedValue({ slug: "about" }),
			adapter: { find: jest.fn().mockResolvedValue([]) },
		});
		const result = await contentMixin.actions.detail.handler.call(service, {
			params: { page: "about", lang: " sk " },
		});
		expect(service.adapter.find).toHaveBeenCalledWith({ query: { slug: "about" } });
		expect(service.getPageDetail).toHaveBeenCalled();
		expect(service.getPageDetail.mock.calls[0][1].pageName).toBe("default");
		expect(result).toEqual({ slug: "about" });
	});

	it("loads the homepage template even when the page has no homepage subtype", async () => {
		const service = createService({
			getPageDetail: jest.fn().mockResolvedValue({ body: "homepage" }),
			adapter: { find: jest.fn().mockResolvedValue([{ slug: "homepage", subtype: "pricing" }]) },
		});
		await contentMixin.actions.detail.handler.call(service, {
			params: { page: "homepage", lang: "en" },
		});
		expect(service.getPageDetail.mock.calls[0][1].pageName).toBe("homepage");
		expect(service.getPageDetail.mock.calls[0][1].filepath).toContain("homepage-en.html");
	});

	it("selects the subtype template in page detail", async () => {
		const service = createService({
			getPageDetail: jest.fn().mockResolvedValue({ slug: "mrkvanux" }),
			adapter: { find: jest.fn().mockResolvedValue([{ slug: "mrkvanux", subtype: "pricing" }]) },
		});
		await contentMixin.actions.detail.handler.call(service, {
			params: { page: "mrkvanux", lang: "sk" },
		});
		expect(service.getPageDetail.mock.calls[0][1].pageName).toBe("pricing");
	});

	it("forbids import and delete for non-admins", async () => {
		const service = createService();
		const ctx = { meta: { user: { type: "user" } }, params: {} };
		await expect(contentMixin.actions.import.handler.call(service, ctx)).rejects.toMatchObject({ code: 403 });
		await expect(contentMixin.actions.delete.handler.call(service, ctx)).rejects.toMatchObject({ code: 403 });
	});

	it("returns empty import/delete results for admins with no entities", async () => {
		const service = createService();
		const ctx = { meta: { user: { type: "admin" } }, params: {} };
		await expect(contentMixin.actions.import.handler.call(service, ctx)).resolves.toEqual([]);
		await expect(contentMixin.actions.delete.handler.call(service, ctx)).resolves.toEqual([]);
	});

	it("checks authorship and updatePageImage", async () => {
		const service = createService({
			adapter: { find: jest.fn().mockResolvedValue([{ slug: "about" }]) },
		});
		await expect(contentMixin.actions.checkAuthor.handler.call(service, {
			params: { data: { slug: "about", publisher: "ed@example.com" } },
		})).resolves.toBe(true);
		expect(contentMixin.actions.checkAuthor.handler.call(service, { params: { data: {} } })).toBe(false);
		expect(contentMixin.actions.updatePageImage.handler.call(service, {
			params: { params: { slug: "about" } },
		})).toBeUndefined();
	});
});
