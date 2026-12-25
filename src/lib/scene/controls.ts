/**
 * Safe teardown for three.js OrbitControls / MapControls.
 *
 * When they connect, the controls hang a keydown (and later a keyup) listener on the canvas's root node,
 * which is the page's document while the canvas is in the page. On dispose they take it off whatever root
 * node the canvas has *then*. A Svelte teardown usually runs after the canvas has already left the page, so
 * that root is the detached canvas itself and the document keeps the listener, and through it the controls,
 * the camera, the scene and everything the scene's closure holds: about 9 MB per city visit, 6 MB per globe.
 *
 * Call `controlsDisposer(controls)` right after creating the controls (the canvas still in the page) and call
 * what it returns in place of `controls.dispose()`.
 */
interface Disposable {
	dispose(): void;
	domElement: Element | null;
}

export function controlsDisposer(controls: Disposable): () => void {
	const root = controls.domElement?.getRootNode() ?? null;
	let done = false;
	return () => {
		if (done) return;
		done = true;
		controls.dispose();
		if (!root) return;
		// private in three.js's types, but present on every OrbitControls since r160
		const c = controls as unknown as { _interceptControlDown?: EventListener; _interceptControlUp?: EventListener };
		if (c._interceptControlDown) root.removeEventListener('keydown', c._interceptControlDown, { capture: true });
		if (c._interceptControlUp) root.removeEventListener('keyup', c._interceptControlUp, { capture: true });
	};
}
