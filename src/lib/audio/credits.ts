/**
 * The sounds and music in the game and where each came from (the /credits page). Generated from .qa/audio/credits.json
 * and static/audio/manifest.json by .qa/audio/builder/gen_credits.py: rerun it after the audio changes, do not edit by hand.
 * Every source is CC0 1.0 or public domain (checked 2026-10-15, .qa/audio/LICENCES.md); none needs attribution,
 * the credits are given anyway.
 */
export const CREDITS_CHECKED = "2026-10-15";
export interface CreditSource {
	key: string;
	title: string;
	author: string;
	licence: string;
	licenceUrl: string;
	url: string;
}
export interface CreditSound {
	id: string;
	label: string;
	kind: 'music' | 'sfx' | 'amb';
	/** keys of CREDIT_SOURCES */
	sources: string[];
	note: string;
	/** footsteps: how many takes of the sound */
	takes: number;
}
export const CREDIT_SOURCES: readonly CreditSource[] = [
 {
  "key": "c_janruttner_horn",
  "title": "Car Horn",
  "author": "15HPanska_Ruttner_Jan (original on Freesound, CC0 copy on Commons)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://commons.wikimedia.org/wiki/File:Car_Horn.wav"
 },
 {
  "key": "c_aishatu_market",
  "title": "Audio recording of market activities",
  "author": "Aishatu98",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://commons.wikimedia.org/wiki/File:Audio_recording_of_market_activities.ogg"
 },
 {
  "key": "o_antum_island",
  "title": "Feel Good Island Loop",
  "author": "AntumDeluge (loop edit of \"Feel Good Island\" by Brandon Morris)",
  "licence": "CC0 1.0 (page offers CC0 or OGA-BY 3.0; used under CC0)",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/feel-good-island-loop"
 },
 {
  "key": "c_cori_rain",
  "title": "Rain against the window",
  "author": "cori (via PDSounds)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Rain_against_the_window.ogg"
 },
 {
  "key": "c_eguobyte_crowd",
  "title": "large crowd, medium distance (stereo)",
  "author": "eguobyte (original on Freesound, CC0 copy on Commons)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://commons.wikimedia.org/wiki/File:360703_eguobyte_large-crowd-medium-distance-stereo.wav"
 },
 {
  "key": "c_ezwa_frying",
  "title": "Frying fries going in and out of oil",
  "author": "ezwa (via PDSounds)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Frying_fries_going_in_and_out_of_oil.ogg"
 },
 {
  "key": "c_ezwa_motorbike",
  "title": "Motorbike 1 and Motorbike 4",
  "author": "ezwa (via PDSounds)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Motorbike_1.ogg"
 },
 {
  "key": "c_ezwa_rain",
  "title": "Rain (1) and Thunder and rain on a veranda",
  "author": "ezwa (via PDSounds)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Rain_(1).ogg"
 },
 {
  "key": "o_ggbot_cars",
  "title": "Car Sound Effects Pack (Low Quality)",
  "author": "GGBotNet",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/car-sound-effects-pack-low-quality"
 },
 {
  "key": "c_grachev_an24",
  "title": "Sound of AN-24 airplane",
  "author": "Grachev (ru.wikipedia)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Sound_of_AN-24_airplane.ogg"
 },
 {
  "key": "o_iamoneabe_funkymenu",
  "title": "Funky Menu Loop",
  "author": "iamoneabe",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/funky-menu-loop"
 },
 {
  "key": "o_ignasd_traffic",
  "title": "High traffic road sounds",
  "author": "IgnasD",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/high-traffic-road-sounds"
 },
 {
  "key": "o_joth_funkedup",
  "title": "Funked Up",
  "author": "Joth",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/funked-up"
 },
 {
  "key": "k_digital",
  "title": "Digital Audio",
  "author": "Kenney Vleugels (Kenney.nl)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://kenney.nl/assets/digital-audio"
 },
 {
  "key": "k_impact",
  "title": "Impact Sounds",
  "author": "Kenney Vleugels (Kenney.nl)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://kenney.nl/assets/impact-sounds"
 },
 {
  "key": "k_interface",
  "title": "Interface Sounds",
  "author": "Kenney Vleugels (Kenney.nl)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://kenney.nl/assets/interface-sounds"
 },
 {
  "key": "k_jingles",
  "title": "Music Jingles",
  "author": "Kenney Vleugels (Kenney.nl)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://kenney.nl/assets/music-jingles"
 },
 {
  "key": "k_rpg",
  "title": "RPG Audio",
  "author": "Kenney Vleugels (Kenney.nl)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://kenney.nl/assets/rpg-audio"
 },
 {
  "key": "o_glitchart_funkyhouse",
  "title": "Funky House (Of Far Different Nature & Fupi & Congusbongus)",
  "author": "Of Far Different Nature, mixed with Fupi and congusbongus (posted by glitchart)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/funky-house-of-far-different-nature-fupi-congusbongus"
 },
 {
  "key": "o_omfgdude_lofi",
  "title": "Lofi Hip Hop Loop",
  "author": "omfgdude",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/lofi-hip-hop-loop"
 },
 {
  "key": "o_pauliuw_engine",
  "title": "Engine sounds(2)",
  "author": "pauliuw",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/engine-sounds2"
 },
 {
  "key": "o_qubodup_chilllofi",
  "title": "Chill lofi inspired [loop edit]",
  "author": "qubodup (loop edit of a track by omfgdude)",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/chill-lofi-inspired-loop-edit"
 },
 {
  "key": "c_ranch_ac",
  "title": "Resident air-conditioned out door unit",
  "author": "Ranch9613",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://commons.wikimedia.org/wiki/File:Resident_air-conditioned_out_door_unit.ogg"
 },
 {
  "key": "o_rubberduck_sfx2",
  "title": "100 CC0 SFX #2",
  "author": "rubberduck",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/100-cc0-sfx-2"
 },
 {
  "key": "o_syncopika_coins",
  "title": "coin sounds",
  "author": "syncopika",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/coin-sounds"
 },
 {
  "key": "c_thore_kettle",
  "title": "Electric kettle and a gastherme",
  "author": "thore (via PDSounds)",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Electric_kettle_and_a_gastherme.ogg"
 },
 {
  "key": "c_twoscarsup_organ",
  "title": "Hartford City Presbyterian Pipe Organ",
  "author": "TwoScarsUp",
  "licence": "Public domain (as tagged on the Commons file page)",
  "licenceUrl": "https://commons.wikimedia.org/wiki/Commons:Licensing",
  "url": "https://commons.wikimedia.org/wiki/File:Hartford_City_Presbyterian_Pipe_Organ.ogg"
 },
 {
  "key": "o_coindrop",
  "title": "Coin Drop",
  "author": "Vinrax",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/coin-drop"
 },
 {
  "key": "o_wipics_calm",
  "title": "Calm Loop",
  "author": "wipics",
  "licence": "CC0 1.0",
  "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
  "url": "https://opengameart.org/content/calm-loop"
 }
];
export const CREDIT_SOUNDS: readonly CreditSound[] = [
 {
  "id": "music_calm",
  "label": "Calm Loop",
  "kind": "music",
  "sources": [
   "o_wipics_calm"
  ],
  "note": "19 s loop repeated twice",
  "takes": 1
 },
 {
  "id": "music_chill_lofi",
  "label": "Chill Lofi Inspired",
  "kind": "music",
  "sources": [
   "o_qubodup_chilllofi"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "music_island",
  "label": "Feel Good Island",
  "kind": "music",
  "sources": [
   "o_antum_island"
  ],
  "note": "tropical, relaxed",
  "takes": 1
 },
 {
  "id": "music_funk_groove",
  "label": "Funked Up",
  "kind": "music",
  "sources": [
   "o_joth_funkedup"
  ],
  "note": "funk groove, Rhodes + guitar (not Afrobeat)",
  "takes": 1
 },
 {
  "id": "music_funky_house",
  "label": "Funky House",
  "kind": "music",
  "sources": [
   "o_glitchart_funkyhouse"
  ],
  "note": "summer / beach house groove",
  "takes": 1
 },
 {
  "id": "music_funky_menu",
  "label": "Funky Menu Loop",
  "kind": "music",
  "sources": [
   "o_iamoneabe_funkymenu"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "music_lofi_beat",
  "label": "Lofi Hip Hop Loop",
  "kind": "music",
  "sources": [
   "o_omfgdude_lofi"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "ui_back",
  "label": "Back",
  "kind": "sfx",
  "sources": [
   "k_interface"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "car_door",
  "label": "Car door",
  "kind": "sfx",
  "sources": [
   "o_ggbot_cars"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "horn_car",
  "label": "Car horn",
  "kind": "sfx",
  "sources": [
   "c_janruttner_horn"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "cash_in",
  "label": "Cash in (ka-ching)",
  "kind": "sfx",
  "sources": [
   "k_rpg",
   "k_impact",
   "o_coindrop"
  ],
  "note": "ka-ching: drawer latch + bell ring + coin drop, layered",
  "takes": 1
 },
 {
  "id": "cash_out",
  "label": "Cash out (coins)",
  "kind": "sfx",
  "sources": [
   "k_rpg"
  ],
  "note": "coins handled, spending",
  "takes": 1
 },
 {
  "id": "horn_danfo",
  "label": "Danfo horn",
  "kind": "sfx",
  "sources": [
   "o_ggbot_cars"
  ],
  "note": "double honk, two detuned layers (derived from one car-horn recording)",
  "takes": 1
 },
 {
  "id": "toast",
  "label": "Done",
  "kind": "sfx",
  "sources": [
   "k_interface"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "door_close",
  "label": "Door closing",
  "kind": "sfx",
  "sources": [
   "k_rpg"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "door_open",
  "label": "Door opening",
  "kind": "sfx",
  "sources": [
   "k_rpg"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "foot_carpet",
  "label": "Footsteps on carpet",
  "kind": "sfx",
  "sources": [
   "k_impact"
  ],
  "note": "",
  "takes": 3
 },
 {
  "id": "foot_concrete",
  "label": "Footsteps on concrete",
  "kind": "sfx",
  "sources": [
   "k_impact"
  ],
  "note": "",
  "takes": 3
 },
 {
  "id": "foot_tile",
  "label": "Footsteps on tiles",
  "kind": "sfx",
  "sources": [
   "k_impact"
  ],
  "note": "tile = concrete step re-voiced",
  "takes": 3
 },
 {
  "id": "foot_wood",
  "label": "Footsteps on wood",
  "kind": "sfx",
  "sources": [
   "k_impact"
  ],
  "note": "",
  "takes": 3
 },
 {
  "id": "gen_start",
  "label": "Generator starting",
  "kind": "sfx",
  "sources": [
   "o_ggbot_cars",
   "o_pauliuw_engine"
  ],
  "note": "generator pull-start catching into a hum (derived: car start pitched down + diesel hum)",
  "takes": 1
 },
 {
  "id": "level_up",
  "label": "Good-news jingle",
  "kind": "sfx",
  "sources": [
   "k_jingles"
  ],
  "note": "steel-drum jingle",
  "takes": 1
 },
 {
  "id": "kettle_click",
  "label": "Kettle switch",
  "kind": "sfx",
  "sources": [
   "k_rpg"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "power_cut",
  "label": "NEPA takes light",
  "kind": "sfx",
  "sources": [
   "o_rubberduck_sfx2",
   "c_ranch_ac"
  ],
  "note": "NEPA light-out: switch click + hum dying",
  "takes": 1
 },
 {
  "id": "notify",
  "label": "Notification",
  "kind": "sfx",
  "sources": [
   "k_interface"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "okada_pass",
  "label": "Okada passing",
  "kind": "sfx",
  "sources": [
   "c_ezwa_motorbike"
  ],
  "note": "motorbike passing (public-domain recording)",
  "takes": 1
 },
 {
  "id": "plane_takeoff",
  "label": "Plane taking off",
  "kind": "sfx",
  "sources": [
   "c_grachev_an24"
  ],
  "note": "turboprop pass used as the takeoff roar (AN-24 recording; a jet takeoff is on the owner fetch list)",
  "takes": 1
 },
 {
  "id": "pos_beep",
  "label": "POS beep",
  "kind": "sfx",
  "sources": [
   "k_digital"
  ],
  "note": "POS / card machine beep",
  "takes": 1
 },
 {
  "id": "pot_clang",
  "label": "Pot on the stove",
  "kind": "sfx",
  "sources": [
   "k_rpg"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "promotion",
  "label": "Promotion jingle",
  "kind": "sfx",
  "sources": [
   "k_jingles"
  ],
  "note": "sax jingle",
  "takes": 1
 },
 {
  "id": "error",
  "label": "Something went wrong",
  "kind": "sfx",
  "sources": [
   "k_interface"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "ui_tap",
  "label": "Tap",
  "kind": "sfx",
  "sources": [
   "k_interface"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "task_star",
  "label": "Task star",
  "kind": "sfx",
  "sources": [
   "k_digital"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "thunder_1",
  "label": "Thunder",
  "kind": "sfx",
  "sources": [
   "o_rubberduck_sfx2"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "thunder_2",
  "label": "Thunder with rain",
  "kind": "sfx",
  "sources": [
   "c_ezwa_rain"
  ],
  "note": "thunder roll with rain bed (public-domain recording)",
  "takes": 1
 },
 {
  "id": "amb_bank_queue",
  "label": "Bank queue",
  "kind": "amb",
  "sources": [
   "c_eguobyte_crowd",
   "c_ranch_ac"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_street_lagos",
  "label": "Busy street",
  "kind": "amb",
  "sources": [
   "o_ignasd_traffic",
   "c_eguobyte_crowd",
   "o_ggbot_cars",
   "c_ezwa_motorbike"
  ],
  "note": "composite bed: city-traffic recording + distant crowd + horns + bike passes (no Lagos-specific CC0 recording found)",
  "takes": 1
 },
 {
  "id": "amb_church",
  "label": "Church (organ, far off)",
  "kind": "amb",
  "sources": [
   "c_twoscarsup_organ"
  ],
  "note": "organ + choir recording low-passed at 450 Hz and reverberated: wordless hum, no lyrics intelligible",
  "takes": 1
 },
 {
  "id": "amb_danfo",
  "label": "Danfo engine",
  "kind": "amb",
  "sources": [
   "o_ggbot_cars",
   "o_pauliuw_engine"
  ],
  "note": "van engine: car engine loop pitched down + diesel rumble",
  "takes": 1
 },
 {
  "id": "amb_sizzle",
  "label": "Frying",
  "kind": "amb",
  "sources": [
   "c_ezwa_frying"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_generator",
  "label": "Generator",
  "kind": "amb",
  "sources": [
   "o_pauliuw_engine"
  ],
  "note": "diesel engine recording, low-passed, used as a generator hum",
  "takes": 1
 },
 {
  "id": "amb_rain_heavy",
  "label": "Heavy rain",
  "kind": "amb",
  "sources": [
   "c_ezwa_rain"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_keke",
  "label": "Keke engine",
  "kind": "amb",
  "sources": [
   "o_ggbot_cars"
  ],
  "note": "derived: small-engine loop pitched down with a put-put amplitude pulse",
  "takes": 1
 },
 {
  "id": "amb_kettle",
  "label": "Kettle boiling",
  "kind": "amb",
  "sources": [
   "c_thore_kettle"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_rain_light",
  "label": "Light rain",
  "kind": "amb",
  "sources": [
   "c_cori_rain"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_market",
  "label": "Market",
  "kind": "amb",
  "sources": [
   "c_eguobyte_crowd",
   "c_aishatu_market",
   "o_syncopika_coins",
   "c_ezwa_motorbike"
  ],
  "note": "market murmur: CC0 crowd + CC0 market recording (two offset segments, low-passed so speech stays a murmur) + coins + a bike",
  "takes": 1
 },
 {
  "id": "amb_office",
  "label": "Office air conditioning",
  "kind": "amb",
  "sources": [
   "c_ranch_ac",
   "c_eguobyte_crowd"
  ],
  "note": "",
  "takes": 1
 },
 {
  "id": "amb_okada",
  "label": "Okada engine",
  "kind": "amb",
  "sources": [
   "o_ggbot_cars"
  ],
  "note": "small-engine loop (GGBot car-pack engine) voiced as an okada",
  "takes": 1
 },
 {
  "id": "amb_cabin",
  "label": "Plane cabin",
  "kind": "amb",
  "sources": [
   "c_grachev_an24",
   "c_ranch_ac"
  ],
  "note": "cabin drone: turboprop recording low-passed + fan hum (derived)",
  "takes": 1
 },
 {
  "id": "amb_mosque_quiet",
  "label": "Quiet prayer hall (room tone)",
  "kind": "amb",
  "sources": [
   "c_ranch_ac",
   "k_impact"
  ],
  "note": "built from room tone only: air-conditioning hum + very distant carpet steps. No voices, no recitation, no adhan.",
  "takes": 1
 }
];
