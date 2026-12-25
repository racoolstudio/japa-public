/**
 * A small brag card: one stamp, a line, a stat, your handle. Story 9:16 and post 4:5,
 * same layout as the other share cards (the story keeps words inside the safe band).
 */
import type { BragData } from '#lib/game/brags.ts';
import { CARD_SIZE, hostOf, type CardFormat, type CardMe } from './share.ts';
import { FONT, canvas, fit, font, fontsReady, paperPlane, roundRect, stepGlow, stepGradient, wrap } from './canvas.ts';

const W = 1080;
const BOX_H = 1350;
const SAFE_TOP = 250;

const INK = '#142018';
const GREEN = '#0f6a42';
const CREAM = '#f6f1e4';

/** a post-sized card, or the same card set into a story */
export const paintBrag = async (data: BragData, me: CardMe, format: CardFormat): Promise<HTMLCanvasElement> => {
	await fontsReady();
	const H = CARD_SIZE[format].h;
	const story = format === 'story';
	const oy = story ? SAFE_TOP : 0;
	const { c, g } = canvas(W, H);
	stepGradient(g, 0, 0, W, H, '#062b1c', '#0b3d28', 72);
	stepGlow(g, W * 0.5, oy + 520, 880, '#ffffff', 0.1, 14);
	if (story) {
		g.save();
		g.globalAlpha = 0.28;
		paperPlane(g, 180, 120, 70, '#86efac');
		paperPlane(g, 900, 1700, 64, '#fde68a');
		g.restore();
	}
	const x = 56;
	const y = oy + 36;
	const w = W - 112;
	const h = BOX_H - 72;
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.35)';
	g.shadowBlur = 28;
	g.shadowOffsetY = 12;
	g.fillStyle = CREAM;
	roundRect(g, x, y, w, h, 36);
	g.fill();
	g.restore();

	g.textAlign = 'center';
	font(g, 600, 40);
	const lines = wrap(g, data.line, w - 140, 5);
	// the block sits in the middle of the ticket: label, stamp, title, line, stat, handle
	const block = 70 + 200 + 100 + lines.length * 54 + 110 + 120;
	let cy = y + Math.max(80, (h - block) / 2);

	g.fillStyle = GREEN;
	font(g, 800, 28);
	g.fillText('BRAG CARD', W / 2, cy);
	cy += 150;

	g.textBaseline = 'middle';
	font(g, 400, 140, '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif');
	g.fillText(data.emoji, W / 2, cy);
	g.textBaseline = 'alphabetic';
	cy += 130;

	g.fillStyle = INK;
	fit(g, data.title, 800, 78, w - 120, FONT, 36);
	g.fillText(data.title, W / 2, cy);
	cy += 72;

	font(g, 600, 38);
	for (const line of lines) {
		g.fillText(line, W / 2, cy);
		cy += 54;
	}
	cy += 28;

	fit(g, data.stat, 800, 32, w - 220, FONT, 18);
	const statW = Math.min(w - 160, g.measureText(data.stat).width + 64);
	g.fillStyle = '#e7f6ee';
	roundRect(g, (W - statW) / 2, cy - 46, statW, 64, 32);
	g.fill();
	g.fillStyle = GREEN;
	g.fillText(data.stat, W / 2, cy);
	cy += 90;

	g.fillStyle = INK;
	const handle = `@${me.handle.replace(/^@/, '')}`;
	fit(g, handle, 800, 36, w - 120, FONT, 22);
	g.fillText(handle, W / 2, cy);

	g.fillStyle = '#5c6b62';
	font(g, 600, 26);
	g.fillText('Post it. Tag a friend who should start.', W / 2, cy + 48);

	g.fillStyle = '#d1fae5';
	font(g, 700, 28);
	g.fillText(`${hostOf(me.host)}  ·  a game`, W / 2, oy + BOX_H - 8);
	g.textAlign = 'left';
	return c;
};
