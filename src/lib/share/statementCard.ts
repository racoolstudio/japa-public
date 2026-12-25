/**
 * The printed bank statement: an in-game, stamped card covering the last 28 days of savings. 2D canvas only, drawn with the
 * share-card kit's primitives (canvas.ts), loaded when "Print statement" is tapped. It is a picture of the same rows the
 * Phone's bank lists (statement.ts cardModel), so the opening balance, the lines and the closing balance add up.
 *
 *   paintStatement(model) → HTMLCanvasElement   1200 px wide, as tall as its lines need
 *   renderStatement(model) → { blob, url }      the PNG, and a data: URL of it (for the preview and the print frame)
 *
 * The bank is fictional ("of Your Dreams", like every authority in the game), and the card says it is a game and not a
 * document. Nothing is uploaded: the picture is made, shown, printed or saved on the device.
 */
import { fmtMoney } from '#lib/game/money.ts';
import { kindName, shortDay, fullDay, hhmm, signed, type CardModel } from '#lib/components/bank/statement.ts';
import { FONT, MONO, canvas, clip, fillK, fit, font, fontsReady, guilloche, paperPlane, place, roundRect, roundStampLayer, spaced, stampLayer, stepGradient, toBlob, watermark, wrap, type G } from './canvas.ts';

const W = 1200;
const M = 72;
const INK = '#18212f';
const MUTED = '#59626f';
const GREEN = '#0f6b43';
const DEEP = '#094a30';
const RED = '#b3262c';
const GOLD = '#b8902a';
const PAPER = '#fffdf7';
const RULE = '#dcdfd0';
/** a printed statement lists at most this many movements (the newest); the rest are counted, and the balances include them */
export const CARD_MAX_LINES = 14;

const DEST_NAME: Record<string, string> = { uk: 'UK', ca: 'Canadian', us: 'US' };
const ROUTE_NAME: Record<string, string> = { study: 'student', work: 'work' };
const CITY_NAME: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };

/** the text of a line: brand face, one colour, optional alignment */
function text(g: G, s: string, x: number, y: number, o: { size: number; weight?: number | string; color?: string; align?: CanvasTextAlign; family?: string }) {
	font(g, o.weight ?? 600, o.size, o.family ?? FONT);
	g.fillStyle = o.color ?? INK;
	g.textAlign = o.align ?? 'left';
	if ((o.family ?? FONT) === FONT) fillK(g, s, x, y);
	else g.fillText(s, x, y);
}
/** small spaced capitals, the labels on a statement */
function label(g: G, s: string, x: number, y: number, align: 'left' | 'center' | 'right' = 'left', size = 28) {
	font(g, 700, size, FONT);
	g.fillStyle = MUTED;
	spaced(g, s.toUpperCase(), x, y, 3, align);
}
function rule(g: G, y: number, x0 = M, x1 = W - M, color = RULE, width = 2) {
	g.save();
	g.strokeStyle = color;
	g.lineWidth = width;
	g.beginPath();
	g.moveTo(x0, y);
	g.lineTo(x1, y);
	g.stroke();
	g.restore();
}
/** a text fitted into `max` px: shrinks, then clips */
function fitted(g: G, s: string, x: number, y: number, max: number, o: { size: number; weight?: number | string; color?: string; align?: CanvasTextAlign; min?: number }) {
	const size = fit(g, s, o.weight ?? 700, o.size, max, FONT, o.min ?? 26);
	const t = g.measureText(s).width > max ? clip(g, s, max) : s;
	g.fillStyle = o.color ?? INK;
	g.textAlign = o.align ?? 'left';
	fillK(g, t, x, y);
	return size;
}

/**
 * Draws the statement from the top and returns the y where its content ends (the card's height, then the footer's room
 * is already in it). `H` > 0 also paints the paper behind it; 0 only measures.
 */
function draw(g: G, m: CardModel, H: number): number {
	const cur = m.cur;
	const money = (v: number) => fmtMoney(v, cur);
	if (H > 0) {
		g.fillStyle = PAPER;
		g.fillRect(0, 0, W, H);
		g.save();
		g.beginPath();
		g.rect(0, 0, W, H);
		g.clip();
		guilloche(g, 0, 230, W, H - 230, GREEN, 0.045, Math.max(24, Math.round(H / 48)));
		watermark(g, 'JAPA · GAME STATEMENT · NOT A REAL DOCUMENT', 0, 230, W, H - 230, GREEN, 0.05, 30);
		g.restore();
	}

	// ---- the band
	if (H > 0) {
		stepGradient(g, 0, 0, W, 236, DEEP, GREEN, 48);
		guilloche(g, 0, 0, W, 236, '#ffffff', 0.08, 26);
		g.fillStyle = GOLD;
		g.fillRect(0, 236, W, 8);
		paperPlane(g, M + 52, 122, 104, '#ffffff');
	}
	fitted(g, 'BANK OF YOUR DREAMS', M + 132, 118, W - M * 2 - 132 - 250, { size: 62, weight: 900, color: '#ffffff' });
	font(g, 700, 30, FONT);
	g.fillStyle = 'rgba(255,255,255,0.86)';
	spaced(g, 'SAVINGS ACCOUNT STATEMENT', M + 132, 172, 4, 'left');
	text(g, m.ref, W - M, 104, { size: 32, weight: 700, color: '#ffffff', align: 'right', family: MONO });
	text(g, 'statement no.', W - M, 146, { size: 26, weight: 600, color: 'rgba(255,255,255,0.78)', align: 'right' });

	// ---- who and when
	let y = 244 + 56;
	label(g, 'Account holder', M, y);
	fitted(g, `@${m.handle}`, M, y + 82, W / 2 - M - 20, { size: 78, weight: 800 });
	text(g, `${CITY_NAME[m.city] ?? m.city} · ${cur} savings`, M, y + 134, { size: 40, weight: 600, color: MUTED });
	const rx = W / 2 + 30;
	label(g, 'Statement period', rx, y);
	fitted(g, `${shortDay(m.from)} to ${fullDay(m.to)}`, rx, y + 62, W - M - rx, { size: 46, weight: 800 });
	text(g, m.truncated ? `${m.days} days · from the oldest record kept` : `The last ${m.days} days`, rx, y + 106, { size: 38, weight: 600, color: MUTED });
	text(g, `Printed ${fullDay(m.issuedAt)}, ${hhmm(m.issuedAt)}`, rx, y + 150, { size: 38, weight: 600, color: MUTED });
	y += 196;
	rule(g, y, M, W - M, GOLD, 3);
	y += 36;

	// ---- the numbers
	const bw = (W - 2 * M - 24) / 2;
	const box = (x: number, by: number, w: number, h: number, name: string, value: string, color: string, strong = false) => {
		g.save();
		g.fillStyle = strong ? '#eef6f0' : '#ffffff';
		roundRect(g, x, by, w, h, 18);
		g.fill();
		g.strokeStyle = strong ? GREEN : RULE;
		g.lineWidth = strong ? 3 : 2;
		g.stroke();
		g.restore();
		label(g, name, x + 28, by + 50, 'left', 28);
		fitted(g, value, x + 28, by + 122, w - 56, { size: 64, weight: 800, color, min: 34 });
	};
	box(M, y, bw, 160, 'Opening balance', money(m.opening), INK);
	box(M + bw + 24, y, bw, 160, 'Closing balance', money(m.closing), GREEN, true);
	y += 184;
	box(M, y, bw, 160, 'Money in', m.moneyIn ? `+${money(m.moneyIn)}` : money(0), m.moneyIn ? GREEN : MUTED);
	box(M + bw + 24, y, bw, 160, 'Money out', m.moneyOut ? `−${money(m.moneyOut)}` : money(0), m.moneyOut ? RED : MUTED);
	y += 184;
	// the lowest the balance went: the figure an officer reads first
	g.save();
	g.fillStyle = '#ffffff';
	roundRect(g, M, y, W - 2 * M, 112, 18);
	g.fill();
	g.strokeStyle = RULE;
	g.lineWidth = 2;
	g.stroke();
	g.restore();
	label(g, `Lowest balance in ${m.days} days`, M + 28, y + 66, 'left', 28);
	fitted(g, money(m.lowest), W - M - 28, y + 72, 420, { size: 56, weight: 800, align: 'right', min: 34 });
	y += 112 + 36;

	// ---- the visa, when there is a plan
	if (m.pof) {
		const p = m.pof;
		const flagged = !p.ok && !p.blocked;
		const color = p.blocked ? RED : flagged ? RED : GREEN;
		const status = p.blocked ? 'NOT YET' : flagged ? 'FLAGGED' : 'ENOUGH';
		const dest = DEST_NAME[p.dest] ?? p.dest.toUpperCase();
		const head = `Your ${dest} ${ROUTE_NAME[p.route] ?? p.route} visa asks for ${money(p.need)}`;
		const body =
			p.rule === 'hold'
				? `At or above it for ${p.held} of ${p.hold} days. Lowest over those days: ${money(p.seasoned)}.`
				: `Lowest over this statement: ${money(p.seasoned)}. It must be there when you apply.`;
		font(g, 700, 38, FONT);
		const lines = wrap(g, body, W - 2 * M - 64 - 230, 3);
		const h = 100 + lines.length * 48;
		g.save();
		g.fillStyle = p.blocked || flagged ? '#fbeced' : '#e8f4ec';
		roundRect(g, M, y, W - 2 * M, h, 18);
		g.fill();
		g.strokeStyle = color;
		g.lineWidth = 3;
		g.stroke();
		g.restore();
		fitted(g, head, M + 32, y + 58, W - 2 * M - 64 - 230, { size: 42, weight: 800, min: 28 });
		lines.forEach((l, i) => text(g, l, M + 32, y + 108 + i * 48, { size: 38, weight: 600, color: INK }));
		// the verdict, as a tag on the right
		g.save();
		g.strokeStyle = color;
		g.fillStyle = color;
		g.lineWidth = 4;
		roundRect(g, W - M - 32 - 190, y + h / 2 - 40, 190, 80, 14);
		g.stroke();
		g.restore();
		font(g, 900, 34, FONT);
		g.fillStyle = color;
		spaced(g, status, W - M - 32 - 95, y + h / 2 + 12, 3, 'center');
		y += h + 36;
	}

	// ---- the balance over the period
	const ch = 250;
	label(g, 'Savings balance', M, y + 14);
	text(g, `last ${m.days} days`, W - M, y + 14, { size: 30, weight: 600, color: MUTED, align: 'right' });
	y += 36;
	g.save();
	g.fillStyle = '#f6f7ef';
	roundRect(g, M, y, W - 2 * M, ch, 16);
	g.fill();
	g.strokeStyle = RULE;
	g.lineWidth = 2;
	g.stroke();
	g.restore();
	{
		const pts = m.pts;
		const need = m.pof?.need ?? 0;
		const top = Math.max(...pts.map((p) => p.v));
		// a requirement far above the line is pinned to the top edge, so the line itself stays readable
		const near = need > 0 && need <= top * 1.8;
		const vs = pts.map((p) => p.v).concat(near ? [need] : []);
		let lo = Math.min(...vs);
		let hi = Math.max(...vs);
		if (hi === lo) {
			const pad = Math.max(1, Math.abs(hi) * 0.1);
			lo -= pad;
			hi += pad;
		} else {
			const pad = (hi - lo) * 0.1;
			lo -= pad;
			hi += pad;
		}
		const t0 = pts[0].t;
		const t1 = pts[pts.length - 1].t;
		const cx0 = M + 20, cx1 = W - M - 20, cy0 = y + (near || !need ? 74 : 96), cy1 = y + ch - 62;
		const px = (t: number) => cx0 + ((t - t0) / Math.max(1, t1 - t0)) * (cx1 - cx0);
		const py = (v: number) => cy0 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (cy1 - cy0);
		g.save();
		g.beginPath();
		g.moveTo(px(pts[0].t), py(pts[0].v));
		for (let i = 1; i < pts.length; i++) {
			g.lineTo(px(pts[i].t), py(pts[i - 1].v));
			g.lineTo(px(pts[i].t), py(pts[i].v));
		}
		g.lineTo(px(t1), cy1 + 12);
		g.lineTo(px(t0), cy1 + 12);
		g.closePath();
		g.globalAlpha = 0.16;
		g.fillStyle = GREEN;
		g.fill();
		g.restore();
		if (need > 0) {
			g.save();
			g.strokeStyle = RED;
			g.lineWidth = 3;
			g.setLineDash([16, 12]);
			g.beginPath();
			const ny = near ? py(need) : y + 18;
			g.moveTo(cx0, ny);
			g.lineTo(cx1, ny);
			g.stroke();
			g.restore();
			text(g, `${near ? '' : '▲ '}needed ${money(need)}`, cx1, near ? ny - 12 : ny + 38, { size: 30, weight: 700, color: RED, align: 'right' });
		}
		g.save();
		g.strokeStyle = GREEN;
		g.lineWidth = 6;
		g.lineJoin = 'round';
		g.beginPath();
		g.moveTo(px(pts[0].t), py(pts[0].v));
		for (let i = 1; i < pts.length; i++) {
			g.lineTo(px(pts[i].t), py(pts[i - 1].v));
			g.lineTo(px(pts[i].t), py(pts[i].v));
		}
		g.stroke();
		g.restore();
		text(g, money(Math.max(...pts.map((p) => p.v))), M + 20, y + 52, { size: 32, weight: 700, color: MUTED });
		text(g, shortDay(m.from), M + 20, y + ch - 20, { size: 32, weight: 600, color: MUTED });
		text(g, 'Today', W - M - 20, y + ch - 20, { size: 32, weight: 600, color: MUTED, align: 'right' });
	}
	y += ch + 44;

	// ---- the movements
	label(g, 'Movements on savings', M, y + 14);
	text(g, `${m.lines.length} ${m.lines.length === 1 ? 'line' : 'lines'}`, W - M, y + 14, { size: 30, weight: 600, color: MUTED, align: 'right' });
	y += 36;
	rule(g, y, M, W - M, INK, 3);
	const shown = m.lines.slice(-CARD_MAX_LINES);
	const hidden = m.lines.length - shown.length;
	const rowH = 128;
	const fwd = shown.length ? shown[0].bal - shown[0].d : m.closing;
	// brought forward
	const row = (ry: number, name: string, sub: string, amount: string, amountColor: string, bal: string | null) => {
		fitted(g, name, M, ry + 54, W - 2 * M - 360, { size: 44, weight: 700 });
		font(g, 600, 36, FONT);
		g.fillStyle = MUTED;
		g.textAlign = 'left';
		const s = clip(g, sub, W - 2 * M - 360);
		fillK(g, s, M, ry + 100);
		if (amount) fitted(g, amount, W - M, ry + 54, 340, { size: 44, weight: 800, color: amountColor, align: 'right', min: 30 });
		if (bal) {
			font(g, 600, 36, FONT);
			g.fillStyle = MUTED;
			g.textAlign = 'right';
			fillK(g, bal, W - M, ry + 100);
		}
		rule(g, ry + rowH - 6);
	};
	y += 8;
	row(y, 'Balance brought forward', hidden > 0 ? `${hidden} earlier ${hidden === 1 ? 'line is' : 'lines are'} not listed; the balances count them` : shortDay(m.from), '', INK, money(fwd));
	y += rowH;
	if (!shown.length) {
		row(y, 'No money moved in or out of your savings', 'The balance held for the whole period', '', INK, null);
		y += rowH;
	}
	for (const l of shown) {
		const sub = `${shortDay(l.at)}, ${hhmm(l.at)} · ${kindName(l.kind)}${l.who ? ` · @${l.who}` : ''}`;
		row(y, l.label, sub, signed(l.d, cur), l.d > 0 ? GREEN : RED, `Balance ${money(l.bal)}`);
		y += rowH;
	}
	row(y, 'Closing balance', fullDay(m.to), '', INK, money(m.closing));
	y += rowH + 12;

	// ---- the foot: what this is, and the stamps
	g.save();
	font(g, 600, 34, FONT);
	const note = wrap(g, 'A game statement. It is not a real document and no real money is involved. Made in Japa.', W - 2 * M, 2);
	g.restore();
	note.forEach((l, i) => text(g, l, M, y + 34 + i * 44, { size: 34, weight: 600, color: MUTED }));
	y += 34 + note.length * 44 + 24;
	const top = y;
	if (H > 0) {
		place(g, stampLayer({ top: 'BANK OF YOUR DREAMS', text: 'STAMPED', sub: fullDay(m.issuedAt).toUpperCase(), color: '#223c9a', cx: M + 290, cy: top + 140, w: 500, h: 210, angle: (-7 * Math.PI) / 180, seed: `${m.ref}:s`, alpha: 0.88 }));
		place(g, roundStampLayer({ text: 'JAPA', ring: 'SAVINGS • CERTIFIED COPY • ', sub: m.ref, color: GREEN, cx: W - M - 170, cy: top + 150, r: 150, angle: (11 * Math.PI) / 180, seed: `${m.ref}:r`, alpha: 0.82 }));
	}
	return top + 330;
}

/** paints the statement; the canvas is as tall as it needs */
export async function paintStatement(m: CardModel): Promise<HTMLCanvasElement> {
	await fontsReady();
	const probe = canvas(W, 8);
	const H = Math.ceil(draw(probe.g, m, 0));
	const { c, g } = canvas(W, H);
	draw(g, m, H);
	g.save();
	g.strokeStyle = GOLD;
	g.lineWidth = 4;
	roundRect(g, 10, 10, W - 20, H - 20, 14);
	g.stroke();
	g.restore();
	return c;
}

function dataUrl(blob: Blob): Promise<string> {
	return new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = () => res(String(r.result));
		r.onerror = () => rej(r.error);
		r.readAsDataURL(blob);
	});
}

/** the PNG and a data: URL of it (an image the print frame and the preview can show on any browser) */
export async function renderStatement(m: CardModel): Promise<{ blob: Blob; url: string; w: number; h: number }> {
	const c = await paintStatement(m);
	const blob = await toBlob(c);
	return { blob, url: await dataUrl(blob), w: c.width, h: c.height };
}
