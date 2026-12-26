// @ts-check
"use strict";


/**
 * Keep this file free of project `require()`s (e.g. mixins/*).
 * Moleculer hot-reload treats config dependencies as brokerRestart triggers;
 * on macOS fs.watch often emits spurious "change" events when watchers are
 * recreated after a restart, which causes an infinite restart loop.
 */

/**
 * @returns {import("moleculer").CacherConfig}
 */
function getCacherConfig() {
	const useRedis = process.env.NODE_ENV === "production" && !!process.env.TRANSPORTER?.trim();
	if (useRedis) {
		const redis = process.env.REDIS_URL;
		if (!redis || !redis.toString().trim()) {
			throw new Error("Missing required environment variable: REDIS_URL");
		}
		return {
			type: "Redis",
			options: {
				prefix: process.env.CACHER_PREFIX || "stretchshop",
				ttl: parseInt(process.env.CACHER_TTL || "3600", 10),
				redis: /** @type {any} */ (redis),
				maxParamsLength: 100,
			},
		};
	}
	return {
		type: "Memory",
		options: {
			maxParamsLength: 100,
		},
	};
}

/**
 * @param {import("moleculer").ServiceBroker} broker
 */
function replaceMoleculerCrashHandlers(broker) {
	if (process.env.NODE_ENV === "test") {
		return;
	}
	const log = (broker && broker.logger) ? broker.logger : console;
	process.removeAllListeners("unhandledRejection");
	process.removeAllListeners("uncaughtException");
	process.on("unhandledRejection", (reason) => {
		log.error("Unhandled Rejection — process kept alive", reason);
	});
	process.on("uncaughtException", (err) => {
		log.error("Uncaught Exception — process kept alive", err);
	});
}

/** @type {import("moleculer").BrokerOptions & { timeout?: number }} */
module.exports = {
	timeout: 10000,
	namespace: "stretchshop",
	created: replaceMoleculerCrashHandlers,
	//transporter: "TCP",
	logger: {
		type: "Console",
		options: {
			// Using colors on the output
			colors: true,
			// Print module names with different colors (like docker-compose for containers)
			moduleColors: false,
		}
	},
	cacher: getCacherConfig(),

	// Prometheus HTTP server — bind to localhost by default; enable only when configured.
	// Set METRICS_ENABLED=true to force on, =false to force off. METRICS_HOST defaults to 127.0.0.1.
	metrics: {
		enabled: process.env.METRICS_ENABLED === "true" || (
			process.env.METRICS_ENABLED !== "false" &&
			!["development", "dockerdev", "test"].includes(process.env.NODE_ENV)
		),
		reporter: {
			type: "Prometheus",
			options: {
				port: parseInt(process.env.METRICS_PORT || "3030", 10),
				path: "/metrics",
				// Restrict exposure; scrape via localhost or sidecar, not the public interface
				host: process.env.METRICS_HOST || "127.0.0.1",
				defaultLabels: registry => ({
					namespace: registry.broker.namespace,
					nodeID: registry.broker.nodeID
				})
			}
		}
	},

	tracing: {
		enabled: true,
		exporter: {
			type: "Console", // Console exporter is only for development!
			options: {
				logger: null,
				colors: true,
				width: 100,
				gaugeWidth: 40
			}
		}
	},
};
