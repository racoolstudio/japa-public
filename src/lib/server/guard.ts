/**
 * CRASH-1: one stray promise (a mail or push call nobody awaited) must not take the whole game down. Node 22 exits the
 * process on an unhandled rejection by default, dropping every request and every in-memory limit; this logs it instead.
 * uncaughtException stays fatal. Registered once per process: the dev server reloads modules, and a flag on globalThis
 * keeps the listeners from piling up. Imported for its side effect by auth.ts (loaded at boot) and mail.ts.
 */
const g = globalThis as { __japaRejectionGuard?: boolean };
if (!g.__japaRejectionGuard) {
	g.__japaRejectionGuard = true;
	process.on('unhandledRejection', (reason) => {
		console.error('[unhandledRejection]', reason instanceof Error ? (reason.stack ?? reason.message) : reason);
	});
}

export {};
