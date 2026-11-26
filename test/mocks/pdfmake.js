"use strict";

/**
 * Lightweight CJS stand-in for `pdfmake` under Jest.
 * pdfmake 0.3.x pulls in ESM-only `fontkit` via pdfkit, which Jest's CJS
 * loader cannot require.
 */
function createPdf() {
	return {
		write: () => Promise.resolve(),
		getBuffer: () => Promise.resolve(Buffer.from("%PDF-mock")),
		getBase64: () => Promise.resolve(""),
		getDataUrl: () => Promise.resolve("data:application/pdf;base64,"),
		getStream: () => null,
	};
}

module.exports = {
	setFonts() {},
	setLocalAccessPolicy() {},
	createPdf,
};
