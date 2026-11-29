"use strict";

process.env.NODE_ENV = "test";

// dotenv 16+/18 logs "injected env" to console.error by default; quiet it in tests
process.env.DOTENV_CONFIG_QUIET = "true";

if (!process.env.JWT_SECRET) {
	process.env.JWT_SECRET = "test-jwt-secret";
}

if (!process.env.COOKIES_KEY) {
	process.env.COOKIES_KEY = "test-cookies-key";
}

if (!process.env.STRIPE_SECRET_KEY) {
	process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
}

if (!process.env.STRIPE_PUBLISHABLE_KEY) {
	process.env.STRIPE_PUBLISHABLE_KEY = "pk_test_dummy";
}

if (!process.env.STRIPE_WEBHOOK_ENDPOINT_SECRET) {
	process.env.STRIPE_WEBHOOK_ENDPOINT_SECRET = "whsec_test_dummy";
}
