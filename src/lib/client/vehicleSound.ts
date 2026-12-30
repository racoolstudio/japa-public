/**
 * Vehicles on the map (owner, 15 Oct): the engine of a trip's vehicle while it rides (city.ts TripVehicle) and of your
 * work vehicle in the drive view (driveCore.ts DriveVehicle), idling lower and slower at the rank; a car's door at the
 * start and the end; in Nigeria now and then a horn. Client only; CityScene calls these.
 */
import { bed, sfx, type BedWant } from './sound.svelte.ts';

const ENGINE: Record<string, BedWant> = {
	okada: { id: 'amb_okada' },
	moped: { id: 'amb_okada', rate: 1.12, gain: 0.8 },
	keke: { id: 'amb_keke' },
	bus: { id: 'amb_danfo' },
	danfo: { id: 'amb_danfo' },
	sedan: { id: 'amb_danfo', rate: 1.25, gain: 0.6 },
	car: { id: 'amb_danfo', rate: 1.25, gain: 0.6 },
	train: { id: 'amb_cabin', rate: 0.8, gain: 0.9 }
};
const CARS = new Set(['sedan', 'car']);
let tripKind: string | null = null;
let hornT: ReturnType<typeof setTimeout> | undefined;

/** a trip rides (its vehicle: 'okada', 'keke', 'bus', 'train', 'sedan', 'car'; 'figure' walks) or ends (null) */
export function tripSound(kind: string | null, ng = true) {
	clearTimeout(hornT);
	if (tripKind && CARS.has(tripKind) && kind === null) sfx('car_door', { delay: 0.1 });
	tripKind = kind;
	const e = kind ? ENGINE[kind] : undefined;
	bed('vehicle', e ?? null);
	if (!kind || !e) return;
	if (CARS.has(kind)) sfx('car_door');
	if (ng && Math.random() < 0.5) hornT = setTimeout(() => sfx(kind === 'bus' ? 'horn_danfo' : 'horn_car', { gain: 0.7 }), 700 + Math.random() * 1500);
}
/** your drive shift on the map (the vehicle's kind, null when you do not follow it); `idle` at the rank or a stop */
export function driveSound(kind: string | null, idle: boolean) {
	if (tripKind) return;
	const e = kind ? ENGINE[kind] : undefined;
	bed('vehicle', e ? (idle ? { id: e.id, rate: (e.rate ?? 1) * 0.85, gain: (e.gain ?? 1) * 0.55 } : e) : null);
}
/** the map went away: no engine */
export function vehicleOff() {
	clearTimeout(hornT);
	tripKind = null;
	bed('vehicle', null);
}
