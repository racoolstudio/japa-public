/**
 * Where each place in places.ts really is. `osm` is a case-insensitive regex matched against
 * OSM names within `r` metres of `near` (an approximate position from general knowledge);
 * the closest match wins. `fictional` places (Home, Mama Tee's...) get a plausible real spot:
 * either `near` itself or an OSM locality matched by `osm`, and are always marked 'chosen'.
 * `filter` narrows the OSM search (an Overpass tag filter such as [aeroway=aerodrome]).
 */
import type { City } from '../../src/lib/game/types.ts';

export interface VenueSpec {
	near: [number, number];
	osm?: string;
	r?: number;
	filter?: string;
	fictional?: boolean;
	note: string;
}

export const VENUE_SPECS: Record<City, Record<string, VenueSpec>> = {
	lagos: {
		airport: { near: [6.5774, 3.3212], osm: 'Murtala', r: 4000, filter: '[aeroway=aerodrome]', note: 'Murtala Muhammed International Airport, Ikeja' },
		shrine: { near: [6.6035, 3.3505], osm: 'Afrika?n? Shrine', r: 3000, note: 'New Afrika Shrine, Agidingbi, Ikeja' },
		computerVillage: { near: [6.5960, 3.3425], osm: 'Computer Village', r: 2000, note: 'Computer Village, Otigba Street, Ikeja' },
		hall: { near: [6.5790, 3.3560], osm: '^Ikeja G\\.?R\\.?A\\.?$|^GRA,? Ikeja', r: 3000, filter: '[place]', fictional: true, note: 'fictional owambe hall; placed in Ikeja GRA' },
		unilag: { near: [6.5158, 3.3896], osm: '^University of Lagos$|^UNILAG$', r: 3000, note: 'University of Lagos, Akoka' },
		radio: { near: [6.6150, 3.3550], osm: 'Radio Lagos|Lagos Television|^LTV|Lagos State Television|Radio', r: 5000, note: 'Radio Lagos / LTV, Agidingbi, Ikeja (the "Radio house" is a stand-in)' },
		hospital: { near: [6.5935, 3.3500], osm: 'Lagos State University Teaching Hospital|LASUTH|General Hospital,? Ikeja', r: 3000, note: 'LASUTH, the old General Hospital Ikeja' },
		church: { near: [6.5085, 3.3720], fictional: true, note: 'fictional church; placed in Sabo, Yaba' },
		yabaHub: { near: [6.5068, 3.3776], osm: 'Co-?Creation Hub|CcHub', r: 2500, note: 'Co-Creation Hub, Herbert Macaulay Way, Yaba (the tech hub stand-in)' },
		salon: { near: [6.4935, 3.3555], fictional: true, note: "fictional salon; placed on Adeniran Ogunsanya Street, Surulere" },
		ojuelegba: { near: [6.5090, 3.3650], osm: '^Ojuelegba', r: 1500, note: 'Ojuelegba junction and bridge, Surulere' },
		home: { near: [6.4890, 3.3420], osm: '^Aguda$', r: 2500, filter: '[place]', fictional: true, note: 'fictional home; placed in Aguda, Surulere (affordable mainland)' },
		stadium: { near: [6.4983, 3.3649], osm: '^National Stadium', r: 2000, note: 'National Stadium, Surulere (the bowl is unnamed in OSM; hand-placed when no match)' },
		buka: { near: [6.5030, 3.3530], osm: 'Amala Shitta', r: 2500, note: 'Amala Shitta, Surulere (the amala joint stand-in)' },
		viewingCentre: { near: [6.4960, 3.3515], fictional: true, note: 'fictional viewing centre; placed off Bode Thomas Street, Surulere' },
		mosque: { near: [6.4850, 3.3810], osm: 'Central Mosque', r: 6000, filter: '[amenity=place_of_worship]', note: 'a mainland central mosque' },
		danfo: { near: [6.4790, 3.3700], osm: '^Costain', r: 2000, fictional: true, note: 'danfo park on the Apapa Road side; placed at Costain, Ebute-Metta' },
		balogun: { near: [6.4595, 3.3880], osm: 'Balogun', r: 1500, note: 'Balogun Market, Lagos Island' },
		highCourt: { near: [6.4505, 3.3995], osm: 'High Court', r: 1500, note: 'Lagos State High Court, Igbosere' },
		marina: { near: [6.4512, 3.3925], note: 'Marina, the banking waterfront of Lagos Island (hand-placed on the street, by the banks)' },
		freedomPark: { near: [6.4495, 3.3975], osm: '^Freedom Park', r: 1500, note: 'Freedom Park (the old Broad Street prison), Lagos Island' },
		golf: { near: [6.4520, 3.4330], osm: 'Ikoyi Club|Ikoyi Golf', r: 2000, filter: '[leisure=golf_course]', note: 'Ikoyi Club 1938 golf course' },
		gym: { near: [6.4470, 3.4290], osm: 'i-?Fitness', r: 3000, note: 'i-Fitness, Ikoyi' },
		boat: { near: [6.4430, 3.4210], osm: 'Five Cowries', r: 2500, note: 'Five Cowries Creek, between Ikoyi and Victoria Island' },
		library: { near: [6.4550, 3.4270], fictional: true, note: 'fictional IELTS prep centre; placed on Awolowo Road, Ikoyi' },
		ekoHotel: { near: [6.4265, 3.4310], osm: '^Eko Hotel', r: 2000, note: 'Eko Hotel & Suites, Victoria Island' },
		rooftop: { near: [6.4305, 3.4200], fictional: true, note: 'fictional rooftop lounge; placed on Adeola Odeku Street, Victoria Island' },
		quilox: { near: [6.4385, 3.4300], osm: 'Quilox', r: 3000, note: 'Quilox, Ozumba Mbadiwe Avenue, Victoria Island (the Club Eko stand-in)' },
		casino: { near: [6.4275, 3.4110], osm: 'Federal Palace', r: 2500, note: 'Federal Palace Hotel & Casino, Victoria Island (the Eko Casino stand-in)' },
		palms: { near: [6.4355, 3.4505], osm: 'Palms', r: 4000, note: 'The Palms Shopping Mall, Lekki' },
		lcc: { near: [6.4410, 3.5360], osm: 'Lekki Conservation Cent', r: 3000, note: 'Lekki Conservation Centre canopy walk' },
		elegushi: { near: [6.4238, 3.4790], osm: 'Elegushi', r: 3000, filter: '[natural=beach]', note: 'Elegushi Royal Beach, Lekki (at the end of Elegushi Beach Road)' },
		stateHouse: { near: [6.4480, 3.4030], osm: '^State House|^Lagos House|Governor.?s Office', r: 2000, note: 'Lagos State House, Marina' }
	},
	abuja: {
		abjAirport: { near: [9.0068, 7.2632], osm: 'Nnamdi Azikiwe', r: 5000, filter: '[aeroway=aerodrome]', note: 'Nnamdi Azikiwe International Airport' },
		gwagwalada: { near: [8.9430, 7.0830], osm: '^Gwagwalada$', r: 6000, filter: '[place]', note: 'Gwagwalada town' },
		abjHospital: { near: [8.9530, 7.0700], osm: 'University of Abuja Teaching Hospital', r: 6000, note: 'University of Abuja Teaching Hospital, Gwagwalada' },
		// in from the map edge (it was in Lugbe, the south-west corner): from Mpape the first view on a phone takes in the CBD's places
		home: { near: [9.1150, 7.4900], fictional: true, note: 'fictional home; placed in Mpape, on the hill above Maitama (cheap, and still far from town)' },
		wuse: { near: [9.0640, 7.4710], osm: 'Wuse Market', r: 2000, note: 'Wuse Market, Wuse Zone 5' },
		secretariat: { near: [9.0510, 7.4960], osm: 'Federal Secretariat', r: 2500, note: 'Federal Secretariat, Shehu Shagari Way' },
		cbd: { near: [9.0530, 7.4870], osm: '^Central Business District$', r: 3000, filter: '[place]', note: 'Central Business District' },
		transcorp: { near: [9.0735, 7.4935], osm: 'Transcorp Hilton', r: 2000, note: 'Transcorp Hilton, Maitama' },
		maitama: { near: [9.0850, 7.4950], osm: '^Maitama$', r: 3000, filter: '[place]', fictional: true, note: 'fictional lounge; placed in Maitama' },
		jabi: { near: [9.0770, 7.4250], osm: 'Jabi Lake Mall', r: 2500, note: 'Jabi Lake Mall' },
		millennium: { near: [9.0680, 7.5070], osm: '^Millennium Park', r: 2500, note: 'Millennium Park, Maitama' },
		nationalMosque: { near: [9.0610, 7.4900], osm: 'National Mosque', r: 2500, note: 'Abuja National Mosque' },
		christianCentre: { near: [9.0560, 7.4830], osm: 'National Christian Cent|Ecumenical Cent', r: 2500, note: 'National Christian Centre (Ecumenical Centre)' },
		ventures: { near: [9.0830, 7.4880], osm: 'Ventures Park', r: 6000, note: 'Ventures Park, Maitama' },
		asoRadio: { near: [9.1050, 7.4350], osm: 'Aso Radio', r: 6000, note: 'Aso Radio, Katampe' },
		nile: { near: [9.0200, 7.4050], osm: '^Nile University', r: 6000, note: 'Nile University of Nigeria' },
		abjStadium: { near: [9.0430, 7.4550], osm: 'Moshood Abiola|National Stadium', r: 3000, note: 'Moshood Abiola National Stadium, Kukwaba' },
		shehu: { near: [9.0590, 7.4930], osm: '^Shehu Shagari Way', r: 3000, filter: '[highway]', note: 'Shehu Shagari Way, CBD' }
	},
	ph: {
		phAirport: { near: [5.0155, 6.9496], osm: 'Port Harcourt', r: 6000, filter: '[aeroway=aerodrome]', note: 'Port Harcourt International Airport, Omagwa' },
		uniport: { near: [4.9045, 6.9170], note: 'University of Port Harcourt, Abuja campus, Choba (no single campus outline in OSM; placed among its buildings by the senate)' },
		// the Rumuokoro side toward town rather than the junction itself, so the first view on a phone reaches Rumuola, GRA and the stadium
		home: { near: [4.8549, 7.0000], fictional: true, note: 'fictional home; placed at the south end of Rumuokoro, toward town' },
		upth: { near: [4.8830, 6.9420], osm: 'University of Port Harcourt Teaching Hospital|UPTH', r: 5000, note: 'UPTH, Alakahia' },
		phHub: { near: [4.8240, 7.0000], fictional: true, note: 'fictional tech hub; placed in GRA Phase 2' },
		phGra: { near: [4.8050, 7.0120], osm: '^Old G\\.?R\\.?A|^G\\.?R\\.?A\\.? Phase', r: 3000, filter: '[place]', note: 'Government Reserved Area' },
		rumuola: { near: [4.8370, 7.0050], osm: '^Rumuola$', r: 3000, filter: '[place]', fictional: true, note: 'fictional lounge; placed at Rumuola, by GRA' },
		phMall: { near: [4.7980, 7.0130], osm: '^Port Harcourt Mall', r: 3000, note: 'Port Harcourt Mall, Azikiwe Road' },
		pleasurePark: { near: [4.8450, 7.0240], osm: 'Pleasure Park', r: 4000, note: 'Port Harcourt Pleasure Park, Aba Road' },
		creekRoad: { near: [4.7600, 7.0200], osm: 'Creek Road', r: 3000, note: 'Creek Road Market, Old Township' },
		boleSpot: { near: [4.8400, 7.0000], fictional: true, note: 'fictional bole spot; placed off Ikwerre Road, Rumuola' },
		oilBase: { near: [4.8100, 7.0450], osm: '^Trans.?Amadi', r: 4000, note: 'Trans-Amadi industrial layout' },
		bonny: { near: [4.7610, 7.0230], osm: 'Jetty|Waterside|Wharf', r: 3000, fictional: true, note: 'boats to Bonny leave from the Old Township waterfront' },
		phChurch: { near: [4.8650, 6.9850], osm: '^Rumuokwuta', r: 3000, filter: '[place]', fictional: true, note: 'fictional Pentecostal church (Dominion Overflow Cathedral); placed in Rumuokwuta as the game says' },
		phStadium: { near: [4.8260, 7.0230], osm: 'Liberation Stadium|Yakubu Gowon Stadium', r: 3000, note: 'Liberation (Yakubu Gowon) Stadium, Elekahia' },
		aba: { near: [4.8350, 7.0300], osm: 'Aba', r: 3000, filter: '[highway]', note: 'Aba Road (Port Harcourt–Aba Expressway)' }
	},
	london: {
		home: { near: [51.4450, -0.0205], osm: '^Catford$', r: 2000, filter: '[place]', fictional: true, note: 'fictional home; placed in Catford, South London' },
		tesco: { near: [51.4705, -0.0680], osm: '^Tesco', r: 1500, note: 'Tesco, Peckham' },
		warehouse: { near: [51.4660, 0.3700], osm: 'Amazon', r: 5000, note: 'Amazon fulfilment centre, Tilbury' },
		carehome: { near: [51.4880, 0.0600], fictional: true, note: 'fictional care home; placed in Woolwich' },
		peckham: { near: [51.4700, -0.0693], osm: '^Peckham Rye$', r: 1500, filter: '[railway=station]', note: 'Peckham Rye station' },
		shoreditch: { near: [51.5233, -0.0752], osm: '^Shoreditch High Street', r: 1500, filter: '[railway=station]', note: 'Shoreditch High Street' },
		canary: { near: [51.5050, -0.0195], osm: '^Canary Wharf$', r: 1500, note: 'Canary Wharf' },
		nhs: { near: [51.4525, -0.0175], osm: 'University Hospital Lewisham', r: 2000, note: 'University Hospital Lewisham' },
		homeOffice: { near: [51.3757, -0.0937], osm: '^Lunar House', r: 1500, note: 'Lunar House, Croydon' },
		oxford: { near: [51.5152, -0.1420], osm: '^Oxford Street$', r: 1500, filter: '[highway]', note: 'Oxford Street' },
		dagenham: { near: [51.5400, 0.1480], osm: '^Dagenham$', r: 3000, filter: '[place]', fictional: true, note: 'fictional wedding hall; placed in Dagenham' },
		church: { near: [51.4900, 0.0700], osm: 'Redeemed Christian Church|RCCG', r: 3000, fictional: true, note: 'a Nigerian church in Woolwich' },
		// mosques abroad (hm M): fictional names, placed where Nigerian Muslims pray. London's Nigerian Muslims centre on the
		// Old Kent Road (the Muslim Association of Nigeria's mosque there is a converted Victorian pub); this one is a converted
		// Victorian building at the road's south-east end, off any real mosque's site
		mosque: { near: [51.4800, -0.0560], fictional: true, note: 'fictional mosque (Masjid al-Bayan), a converted Victorian building; placed at the south-east end of the Old Kent Road, Southwark' },
		tube: { near: [51.4979, -0.0499], osm: '^Canada Water$', r: 1500, filter: '[railway=station]', note: 'Canada Water station, Zone 2' }
	},
	toronto: {
		// still Scarborough (the "Basement, Scarborough" of the housing list), but its west side, in from the east edge of the map
		home: { near: [43.7992, -79.2967], fictional: true, note: "fictional basement; placed in L'Amoreaux, west Scarborough" },
		brampton: { near: [43.6850, -79.7600], osm: '^Brampton$', r: 6000, filter: '[place]', note: 'Brampton' },
		timmies: { near: [43.7680, -79.4130], osm: '^Tim Hortons', r: 1200, note: 'a Tim Hortons in North York Centre' },
		downtown: { near: [43.6480, -79.3960], fictional: true, note: 'downtown: Queen West by Spadina' },
		bay: { near: [43.6480, -79.3800], osm: '^Bay Street$', r: 800, filter: '[highway]', note: 'Bay Street, Financial District' },
		eaton: { near: [43.6544, -79.3807], osm: 'Eaton Cent', r: 1500, filter: '[shop=mall]', note: 'CF Toronto Eaton Centre' },
		mississauga: { near: [43.5930, -79.6420], osm: '^Square One|^Mississauga City Cent', r: 3000, fictional: true, note: 'fictional wedding hall; placed in Mississauga City Centre' },
		ircc: { near: [43.6440, -79.5250], fictional: true, note: 'fictional IRCC office; placed in Etobicoke' },
		transfer: { near: [43.6560, -79.4350], osm: '^Dufferin Mall', r: 1500, fictional: true, note: 'fictional money transfer; placed by Dufferin Mall' },
		hospital: { near: [43.7550, -79.2460], osm: 'Scarborough', r: 2500, filter: '[amenity=hospital]', note: 'Scarborough General Hospital' },
		// fictional (hm M): was a real RCCG parish's building; now a hand-picked spot in west Brampton, where Nigerian churches meet
		church: { near: [43.6990, -79.7950], fictional: true, note: 'fictional Nigerian Pentecostal church (Fountain of Increase Parish); placed in west Brampton' },
		ttc: { near: [43.6490, -79.3950], fictional: true, note: 'Queen Street West streetcar stop' },
		// hm M: a large Islamic centre in Scarborough (100,000+ Muslims; its big centres are on Nugget Ave and Kennedy Rd), off their sites
		mosque: { near: [43.7580, -79.2850], fictional: true, note: 'fictional large Islamic centre (Al-Manara Islamic Centre); placed in central Scarborough' }
	},
	houston: {
		home: { near: [29.6990, -95.5880], fictional: true, note: 'fictional apartment complex; placed in Alief' },
		alief: { near: [29.7110, -95.5960], osm: '^Alief$', r: 5000, filter: '[place]', note: 'Alief' },
		katy: { near: [29.7858, -95.8245], osm: '^Katy$', r: 6000, filter: '[place]', note: 'Katy' },
		heb: { near: [29.7370, -95.5050], osm: '^H-?E-?B', r: 5000, filter: '[shop=supermarket]', note: 'an H-E-B supermarket in southwest Houston, the mapped one nearest the game\'s Westheimer spot' },
		medcenter: { near: [29.7075, -95.4010], osm: '^Texas Medical Center$', r: 2500, note: 'Texas Medical Center' },
		galleria: { near: [29.7390, -95.4635], osm: '^The Galleria|^Galleria', r: 2000, filter: '[shop=mall]', note: 'The Galleria, Uptown' },
		downtown: { near: [29.7590, -95.3660], osm: '^Downtown$|^Downtown Houston', r: 3000, filter: '[place]', note: 'Downtown Houston' },
		midtown: { near: [29.7420, -95.3780], osm: '^Midtown$', r: 3000, filter: '[place]', note: 'Midtown' },
		uscis: { near: [29.9480, -95.4150], osm: 'USCIS|Citizenship and Immigration', r: 8000, note: 'USCIS Houston field office, Greenspoint' },
		warehouse: { near: [29.9200, -95.3400], osm: '^Amazon', r: 15000, fictional: true, note: 'an Amazon warehouse on the north side' },
		dealer: { near: [29.6830, -95.2780], fictional: true, note: 'fictional dealership; placed on the Gulf Freeway (I-45)' },
		i10: { near: [29.7840, -95.5600], fictional: true, note: 'a billboard on the Katy Freeway (I-10)' },
		// hm M: a purpose-built masjid with a courtyard in south-west Houston, where its Nigerian and wider Muslim communities live
		// (the Alief and Bellaire Blvd side), off any real masjid's site
		mosque: { near: [29.7050, -95.5550], fictional: true, note: 'fictional purpose-built masjid with a courtyard (Masjid an-Nakhlah); placed on the Bellaire Blvd side of Alief' }
	}
};
