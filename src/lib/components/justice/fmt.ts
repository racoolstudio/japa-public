/** Small pure helpers for the court screens: words for time, so nothing on screen is a colour alone. */

/** "2 d 3 h", "3 h 12 min", "4 min 05 s", "12 s", "now" */
export function left(ms: number): string {
	if (!(ms > 0)) return 'now';
	const d = Math.floor(ms / 86_400_000);
	const h = Math.floor((ms % 86_400_000) / 3_600_000);
	const m = Math.floor((ms % 3_600_000) / 60_000);
	const s = Math.floor((ms % 60_000) / 1000);
	if (d > 0) return `${d} d ${h} h`;
	if (h > 0) return `${h} h ${m} min`;
	return m > 0 ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

/** the same for a screen reader */
export function leftSpoken(ms: number): string {
	if (!(ms > 0)) return 'now';
	const d = Math.floor(ms / 86_400_000);
	const h = Math.floor((ms % 86_400_000) / 3_600_000);
	const m = Math.floor((ms % 3_600_000) / 60_000);
	const s = Math.floor((ms % 60_000) / 1000);
	const u = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
	if (d > 0) return `${u(d, 'day')} ${u(h, 'hour')}`;
	if (h > 0) return `${u(h, 'hour')} ${u(m, 'minute')}`;
	return m > 0 ? `${u(m, 'minute')} ${u(s, 'second')}` : u(s, 'second');
}
