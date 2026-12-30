/**
 * Ad impressions: loading a board is not seeing it, so the client tells the server when a paid
 * board is really on screen (POST /ad/<id>). The server counts one view per viewer per hour; this
 * side just avoids sending the same id more than once an hour from one tab.
 */
const sentAt = new Map<number, number>();
const HOUR = 60 * 60 * 1000;

export function adSeen(id: number | null | undefined) {
	if (typeof window === 'undefined' || !id || !Number.isSafeInteger(id) || id < 1) return;
	const now = Date.now();
	const last = sentAt.get(id);
	if (last && now - last < HOUR) return;
	sentAt.set(id, now);
	const url = `/ad/${id}`;
	try {
		if (navigator.sendBeacon?.(url)) return;
	} catch {
		/* fall through to fetch */
	}
	fetch(url, { method: 'POST', keepalive: true }).catch(() => {});
}

/** Svelte action: counts the ad once the element has been at least half on screen for a second. */
export function adOnScreen(node: HTMLElement, id: number | null | undefined) {
	let current = id;
	let timer: ReturnType<typeof setTimeout> | undefined;
	if (typeof IntersectionObserver === 'undefined') {
		adSeen(current);
		return { update: (n: number | null | undefined) => { current = n; adSeen(n); }, destroy() {} };
	}
	const io = new IntersectionObserver(
		(es) => {
			const visible = es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5);
			clearTimeout(timer);
			if (visible && current) timer = setTimeout(() => { if (!document.hidden) adSeen(current); }, 1000);
		},
		{ threshold: [0, 0.5, 1] }
	);
	io.observe(node);
	return {
		update(n: number | null | undefined) {
			if (n === current) return;
			current = n;
			io.unobserve(node);
			io.observe(node);
		},
		destroy() {
			clearTimeout(timer);
			io.disconnect();
		}
	};
}
