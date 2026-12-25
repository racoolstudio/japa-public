// Generates flat PNG icons (yellow rounded square, black paper plane) with no dependencies.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc32 = (buf) => {
	let c = 0xffffffff;
	for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
	const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
	const td = Buffer.concat([Buffer.from(type), data]);
	const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
	return Buffer.concat([len, td, crc]);
};
const inTri = (px, py, [ax, ay], [bx, by], [cx, cy]) => {
	const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
	const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
	const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
	const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
	return !(neg && pos);
};
function png(size) {
	const raw = Buffer.alloc((size * 4 + 1) * size);
	const r = size * 0.22;
	const s = size;
	// plane polygon (two triangles), in unit coords
	const P = (x, y) => [x * s, y * s];
	const t1 = [P(0.18, 0.5), P(0.84, 0.22), P(0.48, 0.58)];
	const t2 = [P(0.48, 0.58), P(0.84, 0.22), P(0.58, 0.82)];
	const t3 = [P(0.48, 0.58), P(0.58, 0.82), P(0.44, 0.74)];
	for (let y = 0; y < size; y++) {
		raw[y * (size * 4 + 1)] = 0;
		for (let x = 0; x < size; x++) {
			const i = y * (size * 4 + 1) + 1 + x * 4;
			// rounded square mask
			const dx = Math.max(r - x, 0, x - (size - 1 - r)), dy = Math.max(r - y, 0, y - (size - 1 - r));
			const inside = dx * dx + dy * dy <= r * r;
			let [R, G, B, A] = inside ? [0xf5, 0xc5, 0x18, 255] : [0, 0, 0, 0];
			if (inside && (inTri(x, y, ...t1) || inTri(x, y, ...t2)) && !inTri(x, y, ...t3)) [R, G, B] = [0x11, 0x11, 0x11];
			raw[i] = R; raw[i + 1] = G; raw[i + 2] = B; raw[i + 3] = A;
		}
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const size of [192, 512]) writeFileSync(`static/icon-${size}.png`, png(size));
writeFileSync('static/favicon.png', png(64));
console.log('icons written');
