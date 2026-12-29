"use strict";

jest.mock("fs-extra", () => ({
	pathExists: jest.fn(),
	readFile: jest.fn(),
}));

jest.mock("../../../services/api/ssr-cache", () => ({
	readSsrCache: jest.fn(),
	renderThroughSidecar: jest.fn(),
}));

jest.mock("../../../services/api/ssr-paths", () => ({
	hasAuthCookie: jest.fn(),
	isPublicSsrPath: jest.fn(),
	normalizePublicPath: jest.fn((path) => path.replace(/\/$/, "") || "/"),
}));

const fs = require("fs-extra");
const { readSsrCache, renderThroughSidecar } = require("../../../services/api/ssr-cache");
const { hasAuthCookie, isPublicSsrPath, normalizePublicPath } = require("../../../services/api/ssr-paths");
const { applySsrStateNonce, serveStorefrontHtml } = require("../../../services/api/ssr-html");

function createRes(cspNonce) {
	return {
		cspNonce,
		setHeader: jest.fn(),
		end: jest.fn(),
	};
}

const paths = {
	indexPath: "/tmp/index.html",
	fallbackPath: "/tmp/fallback.html",
};

describe("serveStorefrontHtml", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		normalizePublicPath.mockImplementation((path) => path.replace(/\/$/, "") || "/");
		fs.pathExists.mockResolvedValue(true);
		fs.readFile.mockResolvedValue("<html>index</html>");
		hasAuthCookie.mockReturnValue(false);
		isPublicSsrPath.mockReturnValue(true);
		readSsrCache.mockResolvedValue(null);
		renderThroughSidecar.mockResolvedValue(null);
	});

	it("serves cached HTML for anonymous public routes", async () => {
		readSsrCache.mockResolvedValue("<html>cached</html>");
		const res = createRes();
		await serveStorefrontHtml({ __stretchshopPath: "/en/page/info", headers: {} }, res, paths);

		expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-cache");
		expect(res.end).toHaveBeenCalledWith("<html>cached</html>");
		expect(renderThroughSidecar).not.toHaveBeenCalled();
	});

	it("stamps the response nonce onto a cached SSR state script", async () => {
		readSsrCache.mockResolvedValue("<html><script>window.__SSR_STATE__={}</script></html>");
		const res = createRes("nonceValue1");
		await serveStorefrontHtml({ __stretchshopPath: "/en/page/info", headers: {} }, res, paths);

		expect(res.end).toHaveBeenCalledWith("<html><script nonce=\"nonceValue1\">window.__SSR_STATE__={}</script></html>");
	});

	it("falls back to sidecar render when cache misses", async () => {
		renderThroughSidecar.mockResolvedValue("<html>rendered</html>");
		const res = createRes();
		await serveStorefrontHtml({ __stretchshopPath: "/en/products/a", headers: {} }, res, paths);

		expect(res.end).toHaveBeenCalledWith("<html>rendered</html>");
	});

	it("stamps the response nonce onto a freshly rendered SSR state script", async () => {
		renderThroughSidecar.mockResolvedValue("<html><script>window.__SSR_STATE__={pinia:{}}</script></html>");
		const res = createRes("nonceValue2");
		await serveStorefrontHtml({ __stretchshopPath: "/en/products/a", headers: {} }, res, paths);

		expect(res.end).toHaveBeenCalledWith("<html><script nonce=\"nonceValue2\">window.__SSR_STATE__={pinia:{}}</script></html>");
	});

	it("serves the client shell for query strings", async () => {
		const res = createRes();
		await serveStorefrontHtml({ __stretchshopPath: "/en/page/info?q=1", headers: {} }, res, paths);

		expect(readSsrCache).not.toHaveBeenCalled();
		expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-cache");
		expect(res.end).toHaveBeenCalledWith("<html>index</html>");
	});

	it("serves the client shell when an auth cookie is present", async () => {
		hasAuthCookie.mockReturnValue(true);
		const res = createRes();
		await serveStorefrontHtml({ __stretchshopPath: "/en/page/info", headers: { cookie: "token=abc" } }, res, paths);

		expect(readSsrCache).not.toHaveBeenCalled();
		expect(res.end).toHaveBeenCalledWith("<html>index</html>");
	});

	it("reads the fallback index when the primary file is missing", async () => {
		fs.pathExists.mockResolvedValue(false);
		fs.readFile.mockResolvedValue("<html>fallback</html>");
		isPublicSsrPath.mockReturnValue(false);
		const res = createRes();
		await serveStorefrontHtml({ __stretchshopPath: "/en/cart", headers: {} }, res, paths);

		expect(fs.readFile).toHaveBeenCalledWith(paths.fallbackPath, "utf8");
		expect(res.end).toHaveBeenCalledWith("<html>fallback</html>");
	});
});

describe("applySsrStateNonce", () => {
	it("replaces an existing nonce on the state script", () => {
		expect(applySsrStateNonce(
			"<script nonce=\"old\">window.__SSR_STATE__={}</script>",
			"freshNonce"
		)).toBe("<script nonce=\"freshNonce\">window.__SSR_STATE__={}</script>");
	});

	it("leaves HTML unchanged when the nonce is missing or unsafe", () => {
		const html = "<script>window.__SSR_STATE__={}</script>";
		expect(applySsrStateNonce(html)).toBe(html);
		expect(applySsrStateNonce(html, "bad nonce")).toBe(html);
		expect(applySsrStateNonce("<html>index</html>", "abc")).toBe("<html>index</html>");
	});
});
