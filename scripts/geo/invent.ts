/**
 * Draws the six made-up city maps (docs/MAPS.md). Nothing here is traced or downloaded: each city is a short design
 * (a coast, some districts, a few big roads) and everything else is grown from it with a seeded generator.
 *
 *   pnpm tsx scripts/geo/invent.ts [lagos abuja ph london toronto houston]
 *
 * The same design always writes the same files: src/lib/game/geo/<city>.json, venues.json and landmarks.json.
 * After a change run scripts/lots/build.ts, which cuts the building plots from the new maps.
 * Designs are in map units: x east, y south, the slab x -30..390, y -30..330.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { City } from '../../src/lib/game/types.ts';
import { clipLineToBox, clipRingToBox, inArea, type CityRaw, type GreenKind, type RailClass, type RoadClass, type WaterKind } from '../../src/lib/game/geo/index.ts';
import { CITY_BBOX, CITY_NAMES, CITY_TRANSFORMS } from '../../src/lib/game/geo/cities.ts';
import { mapToMetres, SLAB_BOX, unproject, type MapPt } from '../../src/lib/game/geo/transform.ts';
import { PLACES } from '../../src/lib/game/places.ts';

type XY = [number, number];
interface District { t: string; at: XY; /** places that stand here */ v?: string[]; /** no arterial road to it */ alone?: true }
interface Design {
	seed: number;
	/** filled water: an outline to smooth, or a channel along a line */
	water: { k: WaterKind; n?: string; ring?: XY[]; line?: XY[]; w?: number; holes?: XY[][] }[];
	/** creeks and bayous drawn as a ribbon */
	creeks?: { n: string; p: XY[] }[];
	districts: District[];
	/** the big roads, drawn by hand */
	roads: { c: RoadClass; n: string; p: XY[]; bridge?: string }[];
	rail: { c: RailClass; n: string; p: XY[] }[];
	airports: { n: string; iata: string; at: XY; turn: number; len: number }[];
	parks: { k: GreenKind; n?: string; at: XY; r: number }[];
	/** places with a spot of their own: beside the water, by the airport, or far out of town */
	pinned: Record<string, XY>;
	landmark?: { kind: 'cnTower' | 'towerBridge' | 'asoRock'; name: string; at: XY };
	/** the class of the roads between districts */
	arterial: [RoadClass, RoadClass];
}

const DESIGNS: Record<City, Design> = {
	lagos: {
		seed: 158, arterial: ['trunk', 'primary'],
		water: [
			{ k: 'sea', n: 'Atlantic Ocean', ring: [[-60, 312], [20, 306], [90, 309], [160, 303], [240, 308], [320, 300], [420, 304], [420, 380], [-60, 380]] },
			{ k: 'lagoon', n: 'Lagos Lagoon', ring: [[182, 60], [215, 28], [270, 22], [330, 40], [420, 34], [420, 172], [340, 176], [270, 186], [205, 178], [178, 140], [170, 98]] },
			{ k: 'lagoon', n: 'Harbour', line: [[206, 172], [160, 192], [126, 214], [108, 248], [104, 282], [100, 330]], w: 15 }
		],
		creeks: [],
		districts: [
			{ t: 'Ikeja', at: [58, 48], v: ['shrine', 'computerVillage', 'hall', 'radio', 'hospital'] },
			{ t: 'Mushin', at: [48, 128], v: [] },
			{ t: 'Yaba', at: [132, 134], v: ['church', 'yabaHub', 'mosque'] },
			{ t: 'Surulere', at: [66, 188], v: ['salon', 'stadium'] },
			{ t: 'Apapa', at: [44, 262], v: ['danfo'] },
			{ t: 'Lagos Island', at: [160, 238], v: ['balogun', 'highCourt', 'marina', 'freedomPark', 'stateHouse'] },
			{ t: 'Ikoyi', at: [240, 216], v: ['golf', 'gym', 'library'] },
			{ t: 'Victoria Island', at: [226, 274], v: ['ekoHotel', 'rooftop', 'quilox', 'casino'] },
			{ t: 'Lekki Phase I', at: [322, 238], v: ['palms', 'lcc'] },
			{ t: 'Ketu', at: [140, 30], v: [] }
		],
		roads: [
			{ c: 'motorway', n: 'Mainland Expressway', p: [[96, -40], [102, 40], [96, 110], [104, 170], [140, 206], [190, 226]], bridge: 'Third Mainland Bridge' },
			{ c: 'motorway', n: 'Coastal Expressway', p: [[190, 226], [212, 246], [280, 256], [340, 262], [420, 254]] },
			{ c: 'trunk', n: 'Harbour Road', p: [[-40, 226], [20, 232], [82, 236], [140, 258], [196, 252]], bridge: 'Harbour Bridge' }
		],
		rail: [{ c: 'rail', n: 'Mainland Line', p: [[20, -40], [30, 60], [26, 150], [24, 220], [30, 290]] }],
		airports: [{ n: 'Murtala Muhammed International Airport', iata: 'LOS', at: [-2, 84], turn: 0.25, len: 44 }],
		parks: [{ k: 'golf', n: 'Palmcourt Golf Club', at: [282, 214], r: 12 }, { k: 'park', n: 'Freedom Park', at: [184, 266], r: 9 }, { k: 'reserve', at: [350, 208], r: 14 }],
		// home, the viewing centre, the amala joint and the first job keep the trip lengths the fares are tuned for (sim-rules)
		pinned: { home: [48, 196], viewingCentre: [64, 204], buka: [38, 171], ojuelegba: [92, 189], airport: [24, 100], unilag: [160, 110], boat: [204, 196], elegushi: [306, 286] }
	},
	abuja: {
		seed: 163, arterial: ['trunk', 'primary'],
		water: [{ k: 'reservoir', n: 'Jabi Reservoir', ring: [[62, 92], [84, 78], [108, 88], [112, 112], [94, 128], [70, 122], [56, 108]] }],
		creeks: [{ n: 'Usuma Stream', p: [[250, 340], [236, 270], [262, 214], [330, 196], [400, 212]] }],
		districts: [
			{ t: 'Gwarinpa', at: [44, 30], v: ['home'] },
			{ t: 'Jabi District', at: [48, 152], v: ['nile'] },
			{ t: 'Wuse District', at: [148, 116], v: ['wuse'] },
			{ t: 'Wuse II District', at: [176, 66], v: [] },
			{ t: 'Maitama District', at: [238, 44], v: ['transcorp', 'maitama', 'millennium', 'ventures'] },
			{ t: 'Garki District', at: [212, 178], v: ['cbd', 'nationalMosque', 'christianCentre', 'shehu'] },
			{ t: 'Asokoro District', at: [312, 150], v: ['secretariat'] },
			{ t: 'Katampe', at: [118, 14], v: ['asoRadio'] },
			{ t: 'Kukwaba', at: [118, 208], v: ['abjStadium'] },
			{ t: 'Lugbe', at: [64, 278], v: [] }
		],
		roads: [
			{ c: 'motorway', n: 'Outer Ring', p: [[-40, 232], [40, 226], [120, 246], [208, 236], [290, 206], [346, 120], [330, 30], [350, -40]] },
			{ c: 'motorway', n: 'Airport Road', p: [[-40, 324], [30, 300], [92, 254], [150, 174], [196, 134], [262, 106], [346, 96]] }
		],
		rail: [{ c: 'light_rail', n: 'City Rail', p: [[-40, 196], [40, 184], [110, 170], [176, 204], [204, 250], [200, 340]] }],
		airports: [],
		parks: [{ k: 'park', n: 'Millennium Park', at: [278, 74], r: 14 }, { k: 'park', at: [182, 150], r: 10 }, { k: 'reserve', at: [366, 60], r: 22 }, { k: 'wood', at: [330, 280], r: 26 }],
		pinned: { jabi: [120, 82], abjAirport: [-190, 410], gwagwalada: [-800, 440], abjHospital: [-826, 462] },
		landmark: { kind: 'asoRock', name: 'Aso Rock', at: [366, 92] }
	},
	ph: {
		seed: 51, arterial: ['trunk', 'primary'],
		water: [
			{ k: 'river', n: 'Bonny River', ring: [[60, 296], [120, 286], [186, 296], [250, 284], [330, 292], [420, 272], [420, 380], [40, 380]] },
			{ k: 'river', n: 'New Calabar River', line: [[-20, -50], [-8, 30], [-18, 110], [0, 190], [14, 260], [50, 350]], w: 11 },
			{ k: 'river', n: 'Amadi Creek', line: [[330, 330], [322, 256], [340, 204], [420, 186]], w: 9 }
		],
		creeks: [{ n: 'Ntawogba Creek', p: [[120, 120], [146, 176], [140, 230], [158, 300]] }],
		districts: [
			{ t: 'Choba', at: [44, 36], v: ['uniport', 'upth'] },
			{ t: 'Rumuokoro', at: [128, 44], v: ['home', 'phChurch'] },
			{ t: 'Eliozu', at: [240, 38], v: [] },
			{ t: 'Rumu-Ola', at: [186, 104], v: ['rumuola', 'boleSpot'] },
			{ t: 'Old GRA', at: [94, 160], v: ['phGra', 'phHub'] },
			{ t: 'Elekahia', at: [256, 142], v: ['phStadium', 'pleasurePark', 'aba'] },
			{ t: 'Trans Amadi', at: [286, 208], v: ['oilBase'] },
			{ t: 'Diobu', at: [62, 226], v: [] },
			{ t: 'Borokiri', at: [198, 254], v: ['creekRoad', 'phMall'] }
		],
		roads: [
			{ c: 'motorway', n: 'East-West Road', p: [[-40, 8], [40, 14], [130, 18], [220, 66], [310, 84], [420, 76]], bridge: 'Choba Bridge' },
			{ c: 'trunk', n: 'Aba Road', p: [[420, 24], [320, 60], [250, 110], [214, 170], [178, 214], [172, 280]] }
		],
		rail: [{ c: 'rail', n: 'Eastern Line', p: [[420, 140], [340, 156], [282, 178], [232, 220], [224, 276]] }],
		airports: [],
		parks: [{ k: 'park', n: 'Pleasure Park', at: [298, 118], r: 10 }, { k: 'golf', at: [118, 196], r: 11 }, { k: 'wetland', at: [374, 238], r: 20 }, { k: 'wood', at: [368, 44], r: 18 }],
		pinned: { bonny: [138, 272], phAirport: [20, -190] }
	},
	london: {
		seed: 41, arterial: ['trunk', 'trunk'],
		water: [
			{ k: 'river', n: 'River Thames', line: [[-60, 122], [0, 138], [46, 112], [96, 104], [140, 128], [186, 142], [228, 118], [276, 124], [330, 150], [420, 138]], w: 11 },
			{ k: 'dock', n: 'West Dock', ring: [[204, 96], [220, 94], [222, 101], [205, 103]] },
			{ k: 'reservoir', ring: [[250, -10], [270, -18], [282, -4], [268, 12], [252, 8]] }
		],
		creeks: [{ n: 'River Lea', p: [[250, -40], [226, 20], [238, 70], [230, 116]] }, { n: 'Ravensbourne', p: [[150, 330], [168, 260], [150, 190], [162, 134]] }],
		districts: [
			{ t: 'Westminster', at: [28, 66], v: ['oxford'] },
			{ t: 'City of London', at: [116, 70], v: ['tube'] },
			{ t: 'Shoreditch', at: [150, 28], v: ['shoreditch'] },
			{ t: 'Peckham', at: [70, 184], v: ['tesco', 'peckham', 'mosque'] },
			{ t: 'Lewisham', at: [128, 226], v: ['nhs', 'home'] },
			{ t: 'Greenwich', at: [206, 190], v: [] },
			{ t: 'Woolwich', at: [290, 196], v: ['carehome', 'church'] },
			{ t: 'East Ham', at: [290, 62], v: [] },
			{ t: 'Dagenham', at: [352, 34], v: ['dagenham'] },
			{ t: 'Croydon', at: [44, 290], v: ['homeOffice'] }
		],
		roads: [
			{ c: 'motorway', n: 'North Circular', p: [[-40, 8], [50, -4], [120, -12], [210, 0], [300, 6], [420, -8]] },
			{ c: 'trunk', n: 'South Road', p: [[-40, 236], [30, 236], [100, 256], [190, 250], [290, 262], [420, 240]] },
			{ c: 'trunk', n: 'Tunnel Road', p: [[232, 330], [240, 240], [250, 160], [244, 90], [256, 20], [250, -40]], bridge: 'Reach Bridge' }
		],
		rail: [
			{ c: 'rail', n: 'Southern Main Line', p: [[60, 340], [82, 250], [102, 160], [92, 40], [80, -40]] },
			{ c: 'rail', n: 'Estuary Line', p: [[120, 44], [200, 50], [300, 94], [420, 90]] },
			{ c: 'light_rail', n: 'Dockside Railway', p: [[132, 50], [190, 74], [216, 112], [204, 164], [170, 224]] }
		],
		airports: [{ n: 'London City Airport', iata: 'LCY', at: [334, 104], turn: 0.05, len: 22 }],
		parks: [{ k: 'park', n: 'Royal Park', at: [-8, 86], r: 15 }, { k: 'park', n: 'Peckham Rye', at: [40, 208], r: 11 }, { k: 'park', at: [178, 176], r: 13 }, { k: 'golf', at: [330, 290], r: 18 }, { k: 'wood', at: [240, 300], r: 18 }, { k: 'park', at: [186, 60], r: 10 }],
		pinned: { canary: [196, 82], warehouse: [560, 210] },
		landmark: { kind: 'towerBridge', name: 'Tower Bridge', at: [142, 128] }
	},
	toronto: {
		seed: 53, arterial: ['trunk', 'primary'],
		water: [{ k: 'lake', n: 'Lake Ontario', ring: [[-60, 316], [30, 300], [96, 272], [150, 252], [210, 246], [270, 226], [330, 204], [420, 170], [420, 380], [-60, 380]], holes: [[[196, 268], [214, 262], [232, 264], [226, 274], [206, 277]]] }],
		creeks: [{ n: 'Humber River', p: [[96, -40], [112, 50], [104, 130], [128, 200], [134, 262]] }, { n: 'Don River', p: [[262, -40], [248, 60], [262, 140], [244, 236]] }],
		districts: [
			{ t: 'Brampton', at: [6, 40], v: ['brampton'] },
			{ t: 'Vaughan', at: [160, 4], v: [] },
			{ t: 'Mississauga', at: [22, 214], v: ['mississauga', 'church'] },
			{ t: 'Etobicoke', at: [78, 176], v: ['ircc'] },
			{ t: 'North York', at: [196, 82], v: ['timmies'] },
			{ t: 'Dufferin', at: [162, 150], v: ['transfer'] },
			{ t: 'Toronto', at: [200, 206], v: ['downtown', 'bay', 'eaton', 'ttc'] },
			{ t: 'Scarborough', at: [316, 104], v: ['home', 'hospital', 'mosque'] }
		],
		roads: [
			{ c: 'motorway', n: 'Highway 401', p: [[-40, 140], [50, 120], [140, 104], [230, 118], [310, 70], [420, 44]] },
			{ c: 'motorway', n: 'Lakeshore Expressway', p: [[-40, 280], [40, 262], [112, 240], [180, 230], [246, 206], [290, 160], [300, 60], [312, -40]] },
			{ c: 'motorway', n: 'Highway 400', p: [[132, -40], [140, 50], [138, 140], [146, 232]] }
		],
		rail: [{ c: 'rail', n: 'Lakeshore Line', p: [[-40, 246], [60, 230], [130, 212], [196, 226], [262, 176], [350, 150], [420, 124]] }, { c: 'light_rail', n: 'Yonge Line', p: [[214, -40], [220, 60], [222, 150], [216, 224]] }],
		airports: [{ n: 'Toronto Pearson International Airport', iata: 'YYZ', at: [70, 84], turn: -0.5, len: 26 }],
		parks: [{ k: 'park', n: 'High Park', at: [120, 188], r: 12 }, { k: 'reserve', at: [370, 90], r: 18 }, { k: 'park', at: [258, 30], r: 13 }, { k: 'golf', at: [28, 150], r: 12 }],
		pinned: {},
		landmark: { kind: 'cnTower', name: 'CN Tower', at: [176, 232] }
	},
	houston: {
		seed: 67, arterial: ['trunk', 'primary'],
		water: [{ k: 'reservoir', n: 'West Reservoir', ring: [[52, 78], [74, 70], [88, 84], [82, 104], [58, 106], [46, 94]] }, { k: 'lake', ring: [[330, -4], [346, -14], [362, 2], [352, 20], [334, 16]] }],
		creeks: [{ n: 'Buffalo Bayou', p: [[88, 96], [140, 112], [186, 100], [236, 118], [300, 108], [420, 124]] }, { n: 'Brays Bayou', p: [[-40, 214], [60, 206], [130, 220], [204, 206], [280, 226], [420, 208]] }, { n: 'White Oak Bayou', p: [[120, -40], [150, 20], [214, 54], [240, 112]] }, { n: 'Brazos River', p: [[-40, 274], [10, 290], [60, 280], [110, 306], [150, 340]] }],
		districts: [
			{ t: 'Katy', at: [2, 58], v: ['katy'] },
			{ t: 'Alief', at: [66, 170], v: ['home', 'alief', 'mosque'] },
			{ t: 'Sugar Land', at: [58, 254], v: [] },
			{ t: 'Westchase', at: [118, 144], v: ['heb'] },
			{ t: 'Uptown', at: [170, 160], v: ['galleria'] },
			{ t: 'Houston Heights', at: [186, 74], v: [] },
			{ t: 'Houston', at: [262, 142], v: ['downtown', 'midtown'] },
			{ t: 'Texas Medical Center', at: [228, 238], v: ['medcenter'] },
			{ t: 'Greenspoint', at: [252, 12], v: ['uscis', 'warehouse'] },
			{ t: 'Gulf Gate', at: [332, 252], v: ['dealer'] }
		],
		roads: [
			{ c: 'motorway', n: 'Katy Freeway', p: [[-40, 124], [50, 130], [140, 88], [230, 92], [310, 128], [420, 146]] },
			{ c: 'motorway', n: 'Gulf Freeway', p: [[236, -40], [226, 50], [230, 110], [286, 186], [350, 286], [380, 340]] },
			{ c: 'motorway', n: 'The Loop', p: [[150, 70], [148, 160], [170, 206], [240, 270], [310, 210], [318, 110], [270, 48], [200, 40], [150, 70]] }
		],
		rail: [{ c: 'rail', n: 'Gulf Line', p: [[-40, 180], [90, 190], [190, 182], [250, 172], [330, 176], [420, 184]] }],
		airports: [{ n: 'William P. Hobby Airport', iata: 'HOU', at: [288, 292], turn: 0.7, len: 26 }, { n: 'George Bush Intercontinental Airport', iata: 'IAH', at: [318, -8], turn: 0.1, len: 24 }],
		parks: [{ k: 'park', n: 'Memorial Park', at: [172, 122], r: 11 }, { k: 'park', at: [360, 70], r: 17 }, { k: 'golf', at: [100, 28], r: 15 }, { k: 'reserve', at: [24, 104], r: 13 }],
		pinned: { i10: [110, 98] }
	}
};

// ---------------------------------------------------------------- drawing

const rngOf = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
type Rng = () => number;
const P = ([x, y]: XY): MapPt => ({ x, y });
const dist = (a: MapPt, b: MapPt) => Math.hypot(a.x - b.x, a.y - b.y);

/** a smooth curve through the points (Catmull-Rom), about one point every 4 units */
function curve(pts: MapPt[], closed = false): MapPt[] {
	const n = pts.length, out: MapPt[] = [];
	const at = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
	for (let i = 0; i < (closed ? n : n - 1); i++) {
		const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		const steps = Math.max(2, Math.round(dist(b, c) / 4));
		for (let k = 0; k < steps; k++) {
			const t = k / steps, u = t * t, v = u * t;
			const f = (p: number, q: number, r: number, s: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * u + (3 * q - p - 3 * r + s) * v);
			out.push({ x: f(a.x, b.x, c.x, d.x), y: f(a.y, b.y, c.y, d.y) });
		}
	}
	if (!closed) out.push(pts[n - 1]);
	return out;
}
/** small bends, so nothing looks ruled */
const rough = (pts: MapPt[], rng: Rng, by: number) => pts.map((p) => ({ x: p.x + (rng() - 0.5) * by, y: p.y + (rng() - 0.5) * by }));
function channel(line: MapPt[], w: number, rng: Rng): MapPt[] {
	const left: MapPt[] = [], right: MapPt[] = [];
	line.forEach((p, i) => {
		const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = dist(a, b) || 1;
		const nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, h = (w / 2) * (0.9 + rng() * 0.2);
		left.push({ x: p.x + nx * h, y: p.y + ny * h });
		right.push({ x: p.x - nx * h, y: p.y - ny * h });
	});
	return [...left, ...right.reverse()];
}
const blob = (c: MapPt, r: number, rng: Rng) => curve(Array.from({ length: 8 }, (_, i) => {
	const a = (i / 8) * Math.PI * 2, q = r * (0.75 + rng() * 0.45);
	return { x: c.x + Math.cos(a) * q, y: c.y + Math.sin(a) * q * 0.85 };
}), true);

function draw(city: City): { raw: CityRaw; venues: Record<string, MapPt> } {
	const d = DESIGNS[city], rng = rngOf(d.seed), T = CITY_TRANSFORMS[city], q = 10;
	const metres = (p: MapPt) => { const m = mapToMetres(T, p.x, p.y); return [Math.round(m.e / q), Math.round(m.n / q)] as XY; };
	/** first point, then steps */
	const flat = (pts: MapPt[]) => { let x = 0, y = 0; return pts.flatMap((p) => { const [e, n] = metres(p), o = [e - x, n - y]; x = e; y = n; return o; }); };
	const ringOut = (r: MapPt[]) => { const c = clipRingToBox(r, SLAB_BOX); return c.length >= 3 ? flat(c) : null; };

	// water
	const shapes = d.water.map((w) => ({
		k: w.k, n: w.n,
		rings: [w.ring ? curve(rough(w.ring.map(P), rng, 5), true) : channel(curve(w.line!.map(P)), w.w!, rng), ...(w.holes ?? []).map((h) => curve(h.map(P), true))]
	}));
	const wet = (p: MapPt) => shapes.some((s) => inArea(p, s.rings));
	const nearWet = (p: MapPt, r: number) => wet(p) || Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2).some((a) => wet({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }));

	// roads: the big ones by hand, then a tree of arterials between the districts, a few loops, and local streets
	const roads: { c: RoadClass; n?: string; pts: MapPt[]; bridge?: string }[] = d.roads.map((r) => ({ c: r.c, n: r.n, pts: curve(rough(r.p.map(P), rng, 3)), bridge: r.bridge }));
	const hubs = d.districts.map((x) => ({ t: x.t, ...P(x.at) }));
	const street = (a: MapPt, b: MapPt) => {
		const l = dist(a, b), bend = (rng() - 0.5) * l * 0.22, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
		return curve([a, { x: a.x + (b.x - a.x) * 0.35 + nx * bend, y: a.y + (b.y - a.y) * 0.35 + ny * bend }, { x: a.x + (b.x - a.x) * 0.7 + nx * bend * 0.6, y: a.y + (b.y - a.y) * 0.7 + ny * bend * 0.6 }, b]);
	};
	const linked = new Set([0]), joined = new Set<string>();
	const join = (i: number, j: number, c: RoadClass) => { joined.add([i, j].sort().join()); roads.push({ c, n: `${hubs[i].t.replace(/ District$/, '')} Road`, pts: street(hubs[i], hubs[j]) }); };
	while (linked.size < hubs.length) {
		let best = { i: 0, j: 0, l: Infinity };
		for (const i of linked) for (let j = 0; j < hubs.length; j++) if (!linked.has(j) && dist(hubs[i], hubs[j]) < best.l) best = { i, j, l: dist(hubs[i], hubs[j]) };
		linked.add(best.j);
		join(best.i, best.j, d.arterial[0]);
	}
	hubs.forEach((h, i) => {
		const next = hubs.map((o, j) => ({ j, l: dist(h, o) })).filter((o) => o.j !== i && !joined.has([i, o.j].sort().join()) && o.l < 130).sort((a, b) => a.l - b.l)[0];
		if (next && !wet({ x: (h.x + hubs[next.j].x) / 2, y: (h.y + hubs[next.j].y) / 2 })) join(i, next.j, d.arterial[1]);
	});
	for (const h of hubs) for (let k = 0; k < 2; k++) {
		const a = rng() * Math.PI + k * 1.4, l = 26 + rng() * 14;
		const pts = street({ x: h.x - Math.cos(a) * l, y: h.y - Math.sin(a) * l }, { x: h.x + Math.cos(a) * l, y: h.y + Math.sin(a) * l });
		if (!pts.some((p) => nearWet(p, 4))) roads.push({ c: 'secondary', pts });
	}

	// airports
	const airports = d.airports.map((a) => {
		const c = P(a.at), cs = Math.cos(a.turn), sn = Math.sin(a.turn);
		const L = (x: number, y: number) => ({ x: c.x + x * cs - y * sn, y: c.y + x * sn + y * cs });
		const h = a.len / 2;
		return { n: a.n, iata: a.iata, ring: [L(-h, -7), L(h, -8), L(h + 1, 6), L(4, 8), L(-h, 7)], runways: [[L(-h + 3, -4), L(h - 3, -4)], [L(-h + 5, 3), L(h - 6, 3)]] };
	});

	// places: a spiral out from the district's middle, on dry ground, off the roads and apart from each other
	const placed: Record<string, MapPt> = Object.fromEntries(Object.entries(d.pinned).map(([k, p]) => [k, P(p)]));
	const drawn = roads.filter((r) => r.c !== 'secondary' || city === 'abuja' || city === 'ph').flatMap((r) => r.pts);
	const clear = (p: MapPt, gap: number) =>
		p.x > 0 && p.x < 360 && p.y > 0 && p.y < 300 && !nearWet(p, 6) && drawn.every((r) => dist(r, p) > 6) &&
		Object.values(placed).every((o) => dist(o, p) > gap) && airports.every((a) => dist(P([(a.ring[0].x + a.ring[2].x) / 2, (a.ring[0].y + a.ring[2].y) / 2]), p) > 20);
	for (const x of d.districts) for (const id of x.v ?? []) {
		const c = P(x.at), turn = rng() * 6.28;
		let spot: MapPt | null = null;
		for (const gap of [22, 19, 16]) {
			for (let r = 8; r < 60 && !spot; r += 2) for (let k = 0; k < 16 && !spot; k++) {
				const a = turn + (k / 16) * Math.PI * 2, p = { x: Math.round((c.x + Math.cos(a) * r) * 10) / 10, y: Math.round((c.y + Math.sin(a) * r) * 10) / 10 };
				if (clear(p, gap)) spot = p;
			}
			if (spot) break;
		}
		if (!spot) throw new Error(`${city}: no room for ${id} in ${x.t}`);
		placed[id] = spot;
	}
	const missing = PLACES[city].filter((p) => !placed[p.id]).map((p) => p.id);
	if (missing.length) throw new Error(`${city}: no spot for ${missing.join(', ')}`);

	// parks: the named ones, and a scatter of small greens where nothing else is
	const green = d.parks.map((g) => ({ k: g.k, n: g.n, ring: blob(P(g.at), g.r, rng) }));
	for (let i = 0; i < 40; i++) {
		const p = { x: -20 + rng() * 400, y: -20 + rng() * 340 }, r = 7 + rng() * 7;
		if (nearWet(p, r + 3) || Object.values(placed).some((o) => dist(o, p) < r + 12) || hubs.some((h) => dist(h, p) < 34)) continue;
		green.push({ k: rng() < 0.6 ? 'park' : 'wood', n: undefined, ring: blob(p, r, rng) });
	}

	/** lines cut at the slab, with a bridge wherever they cross water */
	const cut = (pts: MapPt[]) => clipLineToBox(pts, SLAB_BOX).map((s) => {
		const b: number[] = [];
		for (let i = 0; i < s.pts.length; i++) {
			if (!wet(s.pts[i])) continue;
			let j = i;
			while (j + 1 < s.pts.length && wet(s.pts[j + 1])) j++;
			const from = Math.max(0, i - 1), to = Math.min(s.pts.length - 1, j + 1);
			if (b.length && from <= b[b.length - 1]) b[b.length - 1] = to;
			else if (to > from) b.push(from, to);
			i = j;
		}
		return { p: flat(s.pts), b };
	});
	const sw = metres({ x: SLAB_BOX.minX, y: SLAB_BOX.maxY }), ne = metres({ x: SLAB_BOX.maxX, y: SLAB_BOX.minY });
	const order: RoadClass[] = ['motorway', 'trunk', 'primary', 'secondary'];
	const named = <T extends object>(n: string | undefined, o: T) => ({ ...(n ? { n } : {}), ...o });
	const raw: CityRaw = {
		v: 1, city, name: CITY_NAMES[city], attribution: 'Made-up map', licence: 'Drawn by scripts/geo/invent.ts for Japa. MIT, like the rest of the code.', fetched: null,
		bbox: CITY_BBOX[city], q, rect: [sw[0] * q, sw[1] * q, ne[0] * q, ne[1] * q], transform: T,
		water: shapes.flatMap((s) => { const [o, ...h] = s.rings.map(ringOut); return o ? [{ k: s.k, ...named(s.n, { p: [o, ...h.filter((x): x is number[] => !!x)] }) }] : []; }),
		rivers: [
			...d.water.filter((w) => w.line).flatMap((w) => cut(curve(w.line!.map(P))).map((s) => ({ k: 'river' as const, ...named(w.n, { a: 1 as const, p: s.p }) }))),
			...(d.creeks ?? []).flatMap((c) => cut(curve(rough(c.p.map(P), rng, 6))).map((s) => ({ k: 'river' as const, n: c.n, p: s.p })))
		],
		green: green.flatMap((g) => { const r = ringOut(g.ring); return r ? [{ k: g.k, ...named(g.n, { p: [r] }) }] : []; }),
		roads: roads.sort((a, b) => order.indexOf(a.c) - order.indexOf(b.c)).flatMap((r) => cut(r.pts).map((s) => ({ c: r.c, ...named(r.n, { p: s.p }), ...(s.b.length ? { b: s.b, bn: s.b.filter((_, i) => i % 2).map(() => r.bridge ?? ''), bw: s.b.filter((_, i) => i % 2).map(() => 1) } : {}) }))),
		rail: d.rail.flatMap((r) => cut(curve(r.p.map(P))).map((s) => ({ c: r.c, n: r.n, p: s.p, ...(s.b.length ? { b: s.b, bw: s.b.filter((_, i) => i % 2).map(() => 1) } : {}) }))),
		airports: airports.map((a) => ({ n: a.n, iata: a.iata, p: [flat(a.ring)], rw: a.runways.map((r) => ({ w: Math.round(T.mPerUnit * 1.6), p: flat(r) })) })),
		places: hubs.map((h) => ({ t: h.t, k: 'suburb', p: metres(h) }))
	};
	return { raw, venues: placed };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/lib/game/geo');
const read = (f: string) => { try { return JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')) as Record<string, unknown>; } catch { return {}; } };
const write = (f: string, x: unknown) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(x) + '\n');
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const ll = (city: City, p: MapPt) => { const g = unproject(CITY_TRANSFORMS[city], p.x, p.y); return { lat: r5(g.lat), lon: r5(g.lon) }; };

const picked = process.argv.slice(2);
const venues = read('venues.json'), landmarks: Record<string, unknown> = {};
for (const city of Object.keys(DESIGNS) as City[]) {
	const lm = DESIGNS[city].landmark;
	if (lm) landmarks[city] = [{ kind: lm.kind, name: lm.name, ...ll(city, P(lm.at)) }];
	if (picked.length && !picked.includes(city)) continue;
	const { raw, venues: at } = draw(city);
	write(`${city}.json`, raw);
	venues[city] = Object.fromEntries(PLACES[city].map((p) => [p.id, ll(city, at[p.id])]));
	console.log(`${city}: water ${raw.water.length}, roads ${raw.roads.length}, green ${raw.green.length}, places ${PLACES[city].length}`);
}
write('venues.json', venues);
write('landmarks.json', landmarks);
