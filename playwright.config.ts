import { defineConfig } from '@playwright/test';

/**
 * End-to-end suite for Japa. Expects the dev server to already be running
 * (pnpm dev, port 5173) with TIME_SCALE=2000 in .env so real-time waits are short.
 * The suite talks to one shared SQLite file and creates fresh accounts per run,
 * so it runs with a single worker, in file order (01-journey, 02-social, 03-economy).
 */
export default defineConfig({
	testDir: './tests/e2e',
	outputDir: './tests/results',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 90_000,
	expect: { timeout: 10_000 },
	reporter: [['list'], ['html', { outputFolder: 'tests/report', open: 'never' }]],
	use: {
		baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
		headless: true,
		viewport: { width: 900, height: 1000 },
		screenshot: 'only-on-failure',
		trace: 'retain-on-failure',
		video: 'off',
		actionTimeout: 15_000,
		navigationTimeout: 30_000,
		launchOptions: {
			// software WebGL so the three.js city renders headless; the chips under the map work either way
			args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl']
		}
	},
	projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
});
