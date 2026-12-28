"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const requirementMethods = require("../../../services/cart/methods/requirements.methods");

function createService() {
	return {
		logger: { info() {}, warn() {}, error() {} },
		...requirementMethods.methods,
	};
}

function productWithInputs(inputs) {
	return {
		_id: "p1",
		data: {
			requirements: {
				inputs,
			},
		},
	};
}

describe("cart requirement pattern and endpoint checks", () => {
	const originalPort = process.env.PORT;
	const originalHttpsKey = process.env.HTTPS_KEY;
	const originalHttpsCert = process.env.HTTPS_CERT;
	const originalFetch = global.fetch;

	beforeEach(() => {
		global.fetch = jest.fn();
		process.env.PORT = "3000";
		delete process.env.HTTPS_KEY;
		delete process.env.HTTPS_CERT;
	});

	afterAll(() => {
		if (originalPort === undefined) {
			delete process.env.PORT;
		} else {
			process.env.PORT = originalPort;
		}
		if (originalHttpsKey === undefined) {
			delete process.env.HTTPS_KEY;
		} else {
			process.env.HTTPS_KEY = originalHttpsKey;
		}
		if (originalHttpsCert === undefined) {
			delete process.env.HTTPS_CERT;
		} else {
			process.env.HTTPS_CERT = originalHttpsCert;
		}
		global.fetch = originalFetch;
	});

	it("leaves products without requirement inputs unchanged", async () => {
		const service = createService();
		const product = { _id: "p1", data: {} };
		await expect(service.addCartItemRequirements({ params: {} }, product)).resolves.toBe(product);
	});

	it("copies submitted values by codename when no pattern or endpoint is set", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "note",
			name: { en: "Note" },
			description: { en: "Note" },
			type: "text",
		}]);

		const result = await service.addCartItemRequirements({
			params: { requirements: [{ codename: "note", value: "hello" }] },
		}, product);

		expect(result.data.requirements.inputs[0].value).toBe("hello");
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("accepts a value that matches the catalog pattern", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "submini",
			pattern: "^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$",
		}]);

		const result = await service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "my-shop" }] },
		}, product);

		expect(result.data.requirements.inputs[0].value).toBe("my-shop");
	});

	it("rejects a value that does not match the catalog pattern", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "submini",
			pattern: "^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$",
		}]);

		await expect(service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "Bad_Shop" }] },
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("treats the shopper value as text, not as a regex source", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "code",
			pattern: "^abc$",
		}]);

		await expect(service.addCartItemRequirements({
			params: { requirements: [{ codename: "code", value: ".*" }] },
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("ignores a pattern supplied by the client", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "code",
			pattern: "^abc$",
		}]);

		await expect(service.addCartItemRequirements({
			params: {
				requirements: [{ codename: "code", value: "zzz", pattern: ".*" }],
			},
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("rejects an invalid catalog pattern", async () => {
		const service = createService();
		expect(() => service.compileRequirementPattern("(")).toThrow(MoleculerClientError);
		expect(() => service.compileRequirementPattern("")).toThrow(MoleculerClientError);
		expect(() => service.compileRequirementPattern("a".repeat(201))).toThrow(MoleculerClientError);
	});

	it("requires a value when pattern or endpoint is set", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "submini",
			pattern: "^[a-z0-9]+$",
		}]);

		await expect(service.addCartItemRequirements({ params: {} }, product))
			.rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("rejects unsafe requirement values", () => {
		const service = createService();
		expect(() => service.sanitizeRequirementValue(12)).toThrow(MoleculerClientError);
		expect(() => service.sanitizeRequirementValue("")).toThrow(MoleculerClientError);
		expect(() => service.sanitizeRequirementValue("ok\nvalue")).toThrow(MoleculerClientError);
		expect(() => service.sanitizeRequirementValue("a".repeat(257))).toThrow(MoleculerClientError);
		expect(service.sanitizeRequirementValue("  shop  ")).toBe("shop");
	});

	it("normalizes local endpoints and rejects remote or traversing paths", () => {
		const service = createService();
		expect(service.normalizeLocalRequirementEndpoint("reqs/sub-mini")).toBe("reqs/sub-mini");
		expect(service.normalizeLocalRequirementEndpoint("/api/v1/reqs/sub-mini")).toBe("reqs/sub-mini");
		expect(() => service.normalizeLocalRequirementEndpoint("https://evil.example/reqs")).toThrow(MoleculerClientError);
		expect(() => service.normalizeLocalRequirementEndpoint("//evil.example/reqs")).toThrow(MoleculerClientError);
		expect(() => service.normalizeLocalRequirementEndpoint("reqs/../users")).toThrow(MoleculerClientError);
		expect(() => service.normalizeLocalRequirementEndpoint("reqs/sub-mini?x=1")).toThrow(MoleculerClientError);
	});

	it("POSTs the escaped value to the local endpoint and accepts true", async () => {
		const service = createService();
		global.fetch.mockResolvedValue({
			ok: true,
			text: async () => "true",
		});
		const product = productWithInputs([{
			codename: "submini",
			endpoint: "reqs/sub-mini",
		}]);

		const result = await service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "my-shop" }] },
		}, product);

		expect(result.data.requirements.inputs[0].value).toBe("my-shop");
		expect(global.fetch).toHaveBeenCalledWith(
			"http://127.0.0.1:3000/api/v1/reqs/sub-mini",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({ value: "my-shop" }),
				redirect: "error",
			})
		);
	});

	it("rejects the cart line when the local endpoint does not return true", async () => {
		const service = createService();
		global.fetch.mockResolvedValue({
			ok: true,
			text: async () => "false",
		});
		const product = productWithInputs([{
			codename: "submini",
			endpoint: "reqs/sub-mini",
		}]);

		await expect(service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "taken" }] },
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
	});

	it("does not call a remote endpoint", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "submini",
			endpoint: "https://evil.example/check",
		}]);

		await expect(service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "my-shop" }] },
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("checks pattern before calling the endpoint", async () => {
		const service = createService();
		const product = productWithInputs([{
			codename: "submini",
			pattern: "^[a-z0-9]+$",
			endpoint: "reqs/sub-mini",
		}]);

		await expect(service.addCartItemRequirements({
			params: { requirements: [{ codename: "submini", value: "NOPE" }] },
		}, product)).rejects.toBeInstanceOf(MoleculerClientError);
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("returns false when the endpoint request fails", async () => {
		const service = createService();
		global.fetch.mockRejectedValue(new Error("network"));
		await expect(service.checkRequirementEndpoint("reqs/sub-mini", "my-shop")).resolves.toBe(false);
	});

	it("returns false when the local endpoint responds with an error or a non-true body", async () => {
		const service = createService();
		global.fetch.mockResolvedValueOnce({
			ok: false,
			text: async () => "true",
		});
		await expect(service.checkRequirementEndpoint("reqs/sub-mini", "my-shop")).resolves.toBe(false);

		global.fetch.mockResolvedValueOnce({
			ok: true,
			text: async () => "{\"ok\":true}",
		});
		await expect(service.checkRequirementEndpoint("reqs/sub-mini", "my-shop")).resolves.toBe(false);
	});

	it("uses https loopback when the API is configured for TLS", () => {
		process.env.HTTPS_KEY = "/tmp/key.pem";
		process.env.HTTPS_CERT = "/tmp/cert.pem";
		const service = createService();
		expect(service.localRequirementApiOrigin()).toBe("https://127.0.0.1:3000");
	});

	it("rejects a catalog pattern that contains control characters", () => {
		const service = createService();
		expect(() => service.compileRequirementPattern("ab\u0000c")).toThrow(MoleculerClientError);
	});
});
