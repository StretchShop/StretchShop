"use strict";

const coreMethods = require("../../../services/categories/methods/core.methods");

function createService() {
	return {
		...coreMethods.methods,
	};
}

describe("categories core methods", () => {
	const service = createService();

	describe("extractChildCategoriesByArrayOrder", () => {
		it("keeps children whose parentPath matches the master prefix", () => {
			const children = [
				{ slug: "a", parentPath: ["root", "books"] },
				{ slug: "b", parentPath: ["root", "music"] },
				{ slug: "c", parentPath: ["root", "books", "fiction"] },
			];
			const result = service.extractChildCategoriesByArrayOrder(children, ["root", "books"]);
			expect(result.map((c) => c.slug)).toEqual(["a", "c"]);
		});

		it("returns empty when no child matches", () => {
			const children = [{ slug: "x", parentPath: ["other"] }];
			expect(service.extractChildCategoriesByArrayOrder(children, ["root"])).toEqual([]);
		});
	});

	describe("extractParentCategoriesByArrayOrder", () => {
		it("keeps categories whose slug is in the master array", () => {
			const categories = [
				{ slug: "root" },
				{ slug: "books" },
				{ slug: "music" },
			];
			const result = service.extractParentCategoriesByArrayOrder(categories, ["books", "music"]);
			expect(result.map((c) => c.slug)).toEqual(["books", "music"]);
		});
	});

	describe("getAllPathSlugs", () => {
		it("collects defined pathSlug values and skips missing ones", () => {
			expect(service.getAllPathSlugs([
				{ pathSlug: "root-books" },
				{ slug: "no-path" },
				{ pathSlug: "root-music" },
			])).toEqual(["root-books", "root-music"]);
		});
	});

	describe("getAllParentPathsOfCategory", () => {
		it("builds progressive slugged parent paths", () => {
			const result = service.getAllParentPathsOfCategory(["Root", "Books", "Fiction"]);
			expect(result).toEqual(["root", "root-books", "root-books-fiction"]);
		});

		it("returns empty for missing or empty arrays", () => {
			expect(service.getAllParentPathsOfCategory(null)).toEqual([]);
			expect(service.getAllParentPathsOfCategory([])).toEqual([]);
		});
	});

	describe("filterOnlyActiveCategories", () => {
		it("leaves the query unchanged for admins", () => {
			const query = { $and: [{ slug: "books" }] };
			const result = service.filterOnlyActiveCategories(query, {
				meta: { user: { type: "admin" } },
			});
			expect(result.$and).toHaveLength(1);
		});

		it("adds activity start/end constraints for guests", () => {
			const query = { $and: [{ slug: "books" }] };
			const result = service.filterOnlyActiveCategories(query, { meta: {} });
			expect(result.$and).toHaveLength(3);
			expect(result.$and[1]).toHaveProperty("$or");
			expect(result.$and[2]).toHaveProperty("$or");
		});
	});
});
