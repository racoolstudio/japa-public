/**
 * The radio's tracks (📻, sound.svelte.ts and audio.ts): the music of static/audio/music with what the radio panel says
 * about each, its title, its artist and its licence. All CC0 1.0 (.qa/audio/LICENCES.md, checked 2026-10-15).
 * Placeholders until Afro-style tracks are licensed (owner, 15 Oct: royalty-free Afro now, emerging Nigerian artists
 * later): a new track is a file in static/audio/music, its manifest row and a line here.
 */
export interface Track {
	/** the manifest id */
	id: string;
	file: string;
	title: string;
	artist: string;
	licence: string;
	licenceUrl: string;
	/** where it came from */
	url: string;
}
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const T = (id: string, title: string, artist: string, page: string): Track => ({ id, file: `/audio/music/${id}.m4a`, title, artist, licence: 'CC0 1.0', licenceUrl: CC0, url: `https://opengameart.org/content/${page}` });
export const TRACKS: readonly Track[] = [
	T('music_funk_groove', 'Funked Up', 'Joth', 'funked-up'),
	T('music_island', 'Feel Good Island', 'Brandon Morris (loop edit: AntumDeluge)', 'feel-good-island-loop'),
	T('music_funky_house', 'Funky House', 'Of Far Different Nature, Fupi, congusbongus', 'funky-house-of-far-different-nature-fupi-congusbongus'),
	T('music_lofi_beat', 'Lofi Hip Hop Loop', 'omfgdude', 'lofi-hip-hop-loop'),
	T('music_funky_menu', 'Funky Menu Loop', 'iamoneabe', 'funky-menu-loop'),
	T('music_chill_lofi', 'Chill Lofi Inspired', 'omfgdude (loop edit: qubodup)', 'chill-lofi-inspired-loop-edit'),
	T('music_calm', 'Calm Loop', 'wipics', 'calm-loop')
];
/** the station (a made-up one: the city's real stations are places on the map) */
export const STATION = 'Japa FM';
