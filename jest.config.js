"use strict";

/** @type {import("jest").Config} */
module.exports = {
	testEnvironment: "node",
	setupFilesAfterEnv: ["<rootDir>/test/setup/jest.setup.js"],
	testMatch: ["<rootDir>/test/unit/**/*.spec.js"],
	moduleNameMapper: {
		"^jsdom$": "<rootDir>/test/mocks/jsdom.js",
		// ESM-only packages — Jest's CJS loader cannot parse their `export` syntax
		"^slug$": "<rootDir>/test/mocks/slug.js",
		"^cookie$": "<rootDir>/test/mocks/cookie.js",
		"^bysquare/pay$": "<rootDir>/test/mocks/bysquare-pay.js",
		// pdfmake 0.3 → pdfkit → fontkit (ESM-only); mock the CJS entry used by pdfprint.mixin
		"^pdfmake/js/index$": "<rootDir>/test/mocks/pdfmake.js",
		"^pdfmake$": "<rootDir>/test/mocks/pdfmake.js",
	},
	collectCoverageFrom: [
		"services/**/*.js",
		"mixins/**/*.js",
		"modules/**/*.js",
		"!services/coverage/**",
	],
	coveragePathIgnorePatterns: [
		"/node_modules/",
		"/coverage/",
	],
	coverageDirectory: "coverage",
	coverageThreshold: {
		global: {
			statements: 60,
			lines: 60,
		},
	},
	forceExit: true,
	testTimeout: 30000,
};
