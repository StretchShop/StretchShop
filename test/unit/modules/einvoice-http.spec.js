"use strict";

const EventEmitter = require("events");

jest.mock("http", () => ({ request: jest.fn() }));
jest.mock("https", () => ({ request: jest.fn() }));

const http = require("http");
const https = require("https");
const { request } = require("../../../modules/einvoice/http");

function mockTransport(transport, { status = 200, body = "ok", fail = null, triggerTimeout = false } = {}) {
	const req = new EventEmitter();
	req.write = jest.fn();
	req.end = jest.fn();
	req.destroy = jest.fn((err) => {
		if (err) {
			req.emit("error", err);
		}
	});
	req.setTimeout = jest.fn((ms, cb) => {
		if (triggerTimeout) {
			cb();
		}
	});

	transport.request.mockImplementation((_opts, onResponse) => {
		if (fail) {
			process.nextTick(() => req.emit("error", fail));
			return req;
		}
		process.nextTick(() => {
			const res = new EventEmitter();
			res.statusCode = status;
			onResponse(res);
			res.emit("data", Buffer.from(body));
			res.emit("end");
		});
		return req;
	});

	return req;
}

describe("einvoice http request helper", () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it("rejects invalid URLs", async () => {
		await expect(request({ url: "not-a-url" })).rejects.toThrow();
	});

	it("posts over https and resolves status/body", async () => {
		const req = mockTransport(https, { status: 201, body: "{\"ok\":true}" });
		const result = await request({
			url: "https://einvoice.example/api",
			method: "POST",
			headers: { "content-type": "application/xml" },
			body: "<Invoice/>",
			tls: { cert: "c", key: "k" },
		});

		expect(https.request).toHaveBeenCalled();
		expect(http.request).not.toHaveBeenCalled();
		expect(req.write).toHaveBeenCalledWith("<Invoice/>");
		expect(result).toEqual({ status: 201, body: "{\"ok\":true}" });
	});

	it("uses http transport for http URLs", async () => {
		mockTransport(http, { status: 200, body: "plain" });
		const result = await request({ url: "http://localhost:8080/ping" });
		expect(http.request).toHaveBeenCalled();
		expect(result.body).toBe("plain");
	});

	it("destroys the request on timeout", async () => {
		mockTransport(https, { triggerTimeout: true });
		await expect(request({ url: "https://einvoice.example/slow" }))
			.rejects.toThrow("e-invoice request timed out");
	});
});
