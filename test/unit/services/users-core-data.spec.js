"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const coreDataMethods = require("../../../services/users/methods/core-data.methods");

function createService(extra = {}) {
	return {
		logger: { info() {}, warn() {}, error() {} },
		Promise,
		getCoreDataBase: jest.fn(() => ({
			settings: { business: { account: "secret", name: "Shop" } },
			langs: [{ code: "en" }, { code: "sk" }],
			lang: { code: "en" },
		})),
		removePrivateData: jest.fn((user) => {
			const copy = { ...user };
			delete copy.password;
			return copy;
		}),
		isValidTranslationLanguage: jest.fn((code, langs) => langs.some((l) => l.code === code)),
		getValueByCode: jest.fn((list, code) => list.find((item) => item.code === code) || list[0]),
		specialValuesFromContext: jest.fn((ctx, data) => data),
		...extra,
	};
}

describe("users.getCoreData", () => {
	it("loads translation for anonymous visitors", async () => {
		const service = createService();
		const ctx = {
			params: { transLang: "en", transBlockName: "shop" },
			meta: {},
			call: jest.fn().mockResolvedValue({ hello: "world" }),
		};
		const result = await coreDataMethods.actions.getCoreData.handler.call(service, ctx);
		expect(result.translation).toEqual({ hello: "world" });
		expect(result.settings.business.account).toBeUndefined();
		expect(service.specialValuesFromContext).toHaveBeenCalled();
	});

	it("returns base core data when language is invalid and user is anonymous", async () => {
		const service = createService({
			isValidTranslationLanguage: jest.fn().mockReturnValue(false),
		});
		const ctx = {
			params: {},
			meta: {},
			call: jest.fn(),
		};
		const result = await coreDataMethods.actions.getCoreData.handler.call(service, ctx);
		expect(result.lang.code).toBe("en");
		expect(ctx.call).not.toHaveBeenCalled();
	});

	it("attaches the logged-in user and their translation", async () => {
		const service = createService();
		const ctx = {
			params: { transLang: "sk", transBlockName: "shop" },
			meta: { user: { _id: "u1" } },
			call: jest.fn((action) => {
				if (action === "users.me") {
					return Promise.resolve({
						user: {
							_id: "u1",
							password: "secret",
							settings: { lang: "en" },
						},
					});
				}
				if (action === "users.readTranslation") {
					return Promise.resolve({ title: "Obchod" });
				}
				return Promise.resolve(null);
			}),
		};

		const result = await coreDataMethods.actions.getCoreData.handler.call(service, ctx);
		expect(result.user.password).toBeUndefined();
		expect(result.translation).toEqual({ title: "Obchod" });
		expect(result.lang.code).toBe("sk");
	});

	it("rejects when anonymous translation lookup fails", async () => {
		const service = createService();
		const ctx = {
			params: {},
			meta: {},
			call: jest.fn().mockRejectedValue(new Error("missing dict")),
		};
		await expect(
			coreDataMethods.actions.getCoreData.handler.call(service, ctx)
		).rejects.toBeInstanceOf(MoleculerClientError);
	});
});
