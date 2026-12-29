"use strict";

const crypto = require("node:crypto");

/**
 * Collapse env CSP text to a single header line.
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeCspEnv(value) {
	if (typeof value !== "string") {
		return "";
	}
	return value.trim().replace(/[\r\n]+/g, " ");
}

/**
 * Per-response nonce for the shop CSP and the inline SSR state script.
 *
 * @returns {string}
 */
function createCspNonce() {
	return crypto.randomBytes(16).toString("base64url");
}

/**
 * @param {unknown} nonce
 * @returns {string}
 */
function nonceSource(nonce) {
	if (typeof nonce !== "string" || !/^[A-Za-z0-9_-]+$/.test(nonce)) {
		return "";
	}
	return `'nonce-${nonce}'`;
}

/**
 * Keep a custom CSP usable for SSR hydration by adding this response's nonce
 * to `script-src`.
 *
 * @param {string} policy
 * @param {string} nonce
 * @returns {string}
 */
function withScriptNonce(policy, nonce) {
	const source = nonceSource(nonce);
	if (!source || policy.includes(source)) {
		return policy;
	}
	if (/\bscript-src\b/.test(policy)) {
		return policy.replace(/\bscript-src\b/, `script-src ${source}`);
	}
	return `${policy}; script-src ${source}`;
}

/**
 * Baseline Content-Security-Policy for the shop SPA and API HTML responses.
 * Hosts match the widgets the Vue app loads, including the frames and API calls
 * those libraries make after the first script:
 * - Stripe Payment Element (js.stripe.com/v3, Link, 3-D Secure, Maps autocomplete)
 * - Google reCAPTCHA v3
 * - Google tag (vue-gtag → googletagmanager.com/gtag/js, then Analytics)
 * - Packeta pickup widget
 * - YouTube and Vimeo embeds from the page editor
 * OpenAPI UI uses a stricter nonce policy in mixins/openapi.ui-url.js instead.
 *
 * `CONTENT_SECURITY_POLICY` replaces this whole header when set. The response
 * nonce is still added to `script-src` so the SSR state script can run.
 * `CSP_SCRIPT_SRC` appends extra `script-src` sources to the default.
 *
 * @param {string} [nonce]
 * @returns {string}
 */
function shopContentSecurityPolicy(nonce) {
	const override = normalizeCspEnv(process.env.CONTENT_SECURITY_POLICY);
	if (override) {
		return nonce ? withScriptNonce(override, nonce) : override;
	}

	const stripeScripts = "https://js.stripe.com https://*.js.stripe.com https://maps.googleapis.com";
	const stripeFrames = "https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com";
	const stripeConnect = "https://api.stripe.com https://maps.googleapis.com https://link.com https://*.link.com";

	const recaptchaScripts = "https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/";
	const recaptchaFrames = "https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/";
	const recaptchaConnect = "https://www.google.com/recaptcha/";

	const gtagScripts = "https://www.googletagmanager.com https://*.googletagmanager.com";
	const gtagConnect = "https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.googletagmanager.com";
	const gtagFrames = "https://www.googletagmanager.com";

	const packetaFrames = [
		"https://widget.packeta.com",
		"https://hd.widget.packeta.com",
		"https://backup.widget.packeta.com",
		"https://error-page-service-widget-errors.prod.packeta-com.codenow.com",
	].join(" ");
	const packetaConnect = "https://widget.packeta.com https://hd.widget.packeta.com";

	const embedFrames = "https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com";
	const extraScriptSrc = normalizeCspEnv(process.env.CSP_SCRIPT_SRC);
	const scriptSrc = [
		"'self'",
		nonceSource(nonce),
		stripeScripts,
		recaptchaScripts,
		gtagScripts,
		"https://widget.packeta.com",
		extraScriptSrc,
	].filter(Boolean).join(" ");

	return [
		"default-src 'self'",
		`script-src ${scriptSrc}`,
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: https:",
		"font-src 'self' data:",
		`connect-src 'self' ${stripeConnect} ${recaptchaConnect} ${gtagConnect} ${packetaConnect}`,
		`frame-src ${stripeFrames} ${recaptchaFrames} ${gtagFrames} ${packetaFrames} ${embedFrames}`,
		"worker-src 'self' blob: https://js.stripe.com https://*.js.stripe.com",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}

/**
 * Apply baseline security headers to an HTTP response.
 * Does not enable Cross-Origin-Embedder-Policy unless COEP_REQUIRE_CORP=true
 * (require-corp breaks Stripe Elements and reCAPTCHA until all embeds send CORP).
 *
 * @param {import("http").ServerResponse & { cspNonce?: string }} res
 * @param {{ cookiesSecure?: boolean, coepRequireCorp?: boolean, nonce?: string }} [options]
 */
function applyBaselineSecurityHeaders(res, options = {}) {
	const cookiesSecure = options.cookiesSecure ?? (process.env.COOKIES_SECURE === "true");
	const coepRequireCorp = options.coepRequireCorp ?? (process.env.COEP_REQUIRE_CORP === "true");
	const nonce = options.nonce || createCspNonce();
	res.cspNonce = nonce;

	res.setHeader("X-Content-Type-Options", "nosniff");
	res.setHeader("X-Frame-Options", "DENY");
	res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
	res.setHeader("Content-Security-Policy", shopContentSecurityPolicy(nonce));
	res.setHeader(
		"Permissions-Policy",
		"camera=(), microphone=(), geolocation=(self \"https://widget.packeta.com\" \"https://hd.widget.packeta.com\" \"https://backup.widget.packeta.com\")"
	);
	res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
	res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
	if (coepRequireCorp) {
		res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
	}
	if (cookiesSecure) {
		res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
	}
}

module.exports = {
	createCspNonce,
	shopContentSecurityPolicy,
	applyBaselineSecurityHeaders,
};
