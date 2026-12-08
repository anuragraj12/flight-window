// Ride share: the airports it works at, their terminals and meeting spots, rough cab fares,
// and the areas people pick as "where are you headed". Coordinates are area centres, never addresses.

// fare: rough app-cab fare model in ₹ (base + per road km + airport fee). Used only for estimates.
export const CITIES = {
  BLR: {
    city: 'Bengaluru', ap: [77.7066, 13.1986],
    fare: { base: 100, km: 24, fee: 120 },
    terminals: {
      T1: 'T1 arrivals, outside the exit doors, by the app-cab pickup signs',
      T2: 'T2 arrivals, outside the exit doors, by the app-cab pickup signs',
    },
    areas: {
      Whitefield: [77.7500, 12.9698], Marathahalli: [77.7011, 12.9569], Indiranagar: [77.6408, 12.9784],
      Koramangala: [77.6245, 12.9352], 'HSR Layout': [77.6474, 12.9116], 'Electronic City': [77.6602, 12.8452],
      'BTM Layout': [77.6101, 12.9166], Jayanagar: [77.5938, 12.9250], 'JP Nagar': [77.5857, 12.9063],
      Banashankari: [77.5468, 12.9255], Bellandur: [77.6784, 12.9304], 'Sarjapur Road': [77.6870, 12.9100],
      Hebbal: [77.5970, 13.0358], Yelahanka: [77.5963, 13.1007], 'MG Road': [77.6066, 12.9756],
      Malleshwaram: [77.5643, 13.0031], Rajajinagar: [77.5520, 12.9910], Yeshwanthpur: [77.5409, 13.0285],
      Hennur: [77.6420, 13.0400], 'Kalyan Nagar': [77.6400, 13.0280], Banaswadi: [77.6518, 13.0141],
      'KR Puram': [77.6950, 13.0075], Mahadevapura: [77.6880, 12.9910], Brookefield: [77.7180, 12.9660],
      'Bannerghatta Road': [77.5970, 12.8880], Kengeri: [77.4850, 12.9080], Vijayanagar: [77.5300, 12.9719],
      'RT Nagar': [77.5960, 13.0210], 'Sahakar Nagar': [77.5870, 13.0620], Thanisandra: [77.6340, 13.0560],
      'Manyata Tech Park': [77.6200, 13.0450], Devanahalli: [77.7120, 13.2470], Ulsoor: [77.6200, 12.9820],
      Domlur: [77.6387, 12.9610], Basavanagudi: [77.5750, 12.9420], 'Frazer Town': [77.6150, 12.9980],
      'CV Raman Nagar': [77.6630, 12.9850], Kadugodi: [77.7610, 12.9970], Varthur: [77.7470, 12.9400], Hoodi: [77.7150, 12.9920],
    },
  },
  DEL: {
    city: 'Delhi NCR', ap: [77.1000, 28.5562],
    fare: { base: 100, km: 20, fee: 80 },
    terminals: {
      T1: 'T1 arrivals, outside the exit, by the app-cab pickup area',
      T2: 'T2 arrivals, outside the exit, by the app-cab pickup area',
      T3: 'T3 arrivals, outside the exit, by the app-cab pickup area',
    },
    areas: {
      'Connaught Place': [77.2167, 28.6315], 'Karol Bagh': [77.1909, 28.6519], 'Lajpat Nagar': [77.2433, 28.5677],
      'South Extension': [77.2205, 28.5687], Saket: [77.2066, 28.5245], 'Hauz Khas': [77.2001, 28.5494],
      'Vasant Kunj': [77.1590, 28.5200], Dwarka: [77.0460, 28.5921], Janakpuri: [77.0878, 28.6219],
      'Rajouri Garden': [77.1220, 28.6492], 'Punjabi Bagh': [77.1320, 28.6683], Pitampura: [77.1318, 28.7034],
      Rohini: [77.0822, 28.7383], 'Mayur Vihar': [77.2930, 28.6085], 'Laxmi Nagar': [77.2777, 28.6304],
      'Greater Kailash': [77.2349, 28.5482], 'Defence Colony': [77.2320, 28.5714], Chanakyapuri: [77.1870, 28.5960],
      Okhla: [77.2690, 28.5355], 'Nehru Place': [77.2533, 28.5491], 'Civil Lines': [77.2240, 28.6800],
      'Gurugram Cyber City': [77.0890, 28.4950], 'Golf Course Road': [77.0980, 28.4520], 'Sohna Road': [77.0420, 28.4100],
      'Udyog Vihar': [77.0830, 28.5040], Manesar: [76.9400, 28.3540], 'Noida Sector 18': [77.3210, 28.5700],
      'Noida Sector 62': [77.3640, 28.6270], 'Noida Sector 137': [77.4040, 28.5110], 'Greater Noida West': [77.4350, 28.5960],
      Indirapuram: [77.3690, 28.6460], Ghaziabad: [77.4540, 28.6690], Faridabad: [77.3178, 28.4089],
    },
  },
  BOM: {
    city: 'Mumbai', ap: [72.8656, 19.0896],
    fare: { base: 80, km: 22, fee: 60 },
    terminals: {
      T1: 'T1 arrivals, outside the exit, by the app-cab pickup area',
      T2: 'T2 arrivals, outside the exit, by the app-cab pickup area',
    },
    areas: {
      'Andheri East': [72.8697, 19.1136], 'Andheri West': [72.8296, 19.1364], 'Bandra West': [72.8295, 19.0596],
      'Bandra Kurla Complex': [72.8650, 19.0660], Powai: [72.9060, 19.1176], Juhu: [72.8263, 19.1075],
      Goregaon: [72.8526, 19.1663], Malad: [72.8484, 19.1874], Borivali: [72.8567, 19.2307], Kandivali: [72.8526, 19.2047],
      Dadar: [72.8478, 19.0178], Worli: [72.8150, 19.0176], 'Lower Parel': [72.8300, 18.9950], Colaba: [72.8147, 18.9067],
      Churchgate: [72.8264, 18.9322], Chembur: [72.9005, 19.0522], Ghatkopar: [72.9080, 19.0790], Mulund: [72.9425, 19.1726],
      Thane: [72.9781, 19.2183], Vashi: [72.9986, 19.0771], Kharghar: [73.0699, 19.0473], Belapur: [73.0400, 19.0230],
      Santacruz: [72.8410, 19.0800], 'Vile Parle': [72.8490, 19.0990], Kurla: [72.8845, 19.0726], Vikhroli: [72.9280, 19.1110],
      'Mira Road': [72.8710, 19.2810], Panvel: [73.1175, 18.9894],
    },
  },
  HYD: {
    city: 'Hyderabad', ap: [78.4294, 17.2403],
    fare: { base: 90, km: 20, fee: 100 },
    terminals: { Main: 'Arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      'HITEC City': [78.3762, 17.4474], Gachibowli: [78.3489, 17.4401], Madhapur: [78.3915, 17.4483], Kondapur: [78.3640, 17.4600],
      'Banjara Hills': [78.4347, 17.4156], 'Jubilee Hills': [78.4070, 17.4310], Ameerpet: [78.4482, 17.4375], Begumpet: [78.4660, 17.4440],
      Secunderabad: [78.4983, 17.4399], Kukatpally: [78.4138, 17.4849], Miyapur: [78.3570, 17.4960], 'Financial District': [78.3420, 17.4140],
      Manikonda: [78.3870, 17.4040], Mehdipatnam: [78.4380, 17.3950], Charminar: [78.4747, 17.3616], Dilsukhnagar: [78.5247, 17.3688],
      'LB Nagar': [78.5520, 17.3470], Uppal: [78.5591, 17.4058], Kompally: [78.4870, 17.5360], Shamshabad: [78.3960, 17.2600],
      Tolichowki: [78.4130, 17.4000], Himayatnagar: [78.4870, 17.4010], Kokapet: [78.3300, 17.3950], Nanakramguda: [78.3500, 17.4180],
    },
  },
  MAA: {
    city: 'Chennai', ap: [80.1709, 12.9941],
    fare: { base: 80, km: 20, fee: 60 },
    terminals: {
      Domestic: 'Domestic arrivals, outside the exit, by the app-cab pickup area',
      International: 'International arrivals, outside the exit, by the app-cab pickup area',
    },
    areas: {
      'T Nagar': [80.2341, 13.0418], Adyar: [80.2565, 13.0012], 'Anna Nagar': [80.2101, 13.0850], Velachery: [80.2180, 12.9815],
      Thoraipakkam: [80.2362, 12.9416], Sholinganallur: [80.2279, 12.9010], Guindy: [80.2206, 13.0067], Mylapore: [80.2676, 13.0368],
      Nungambakkam: [80.2425, 13.0569], Egmore: [80.2609, 13.0732], Porur: [80.1565, 13.0382], Tambaram: [80.1000, 12.9249],
      Chromepet: [80.1462, 12.9516], Perungudi: [80.2461, 12.9654], Siruseri: [80.2230, 12.8250], 'Besant Nagar': [80.2670, 12.9990],
      'Ashok Nagar': [80.2120, 13.0370], Vadapalani: [80.2120, 13.0500], Kilpauk: [80.2410, 13.0850], Mogappair: [80.1750, 13.0830],
      Ambattur: [80.1548, 13.1143], Pallavaram: [80.1491, 12.9675], Medavakkam: [80.1920, 12.9200], Navalur: [80.2260, 12.8460],
    },
  },
  CCU: {
    city: 'Kolkata', ap: [88.4467, 22.6547],
    fare: { base: 80, km: 18, fee: 60 },
    terminals: { Main: 'Arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      'Salt Lake Sector V': [88.4320, 22.5726], 'Salt Lake': [88.4170, 22.5867], 'New Town': [88.4600, 22.5800], Rajarhat: [88.4500, 22.6200],
      'Park Street': [88.3520, 22.5530], Ballygunge: [88.3650, 22.5270], Gariahat: [88.3660, 22.5180], Esplanade: [88.3510, 22.5650],
      Howrah: [88.2636, 22.5958], 'Dum Dum': [88.4200, 22.6230], Behala: [88.3100, 22.4980], Tollygunge: [88.3460, 22.4980],
      Jadavpur: [88.3710, 22.4990], Kasba: [88.3900, 22.5150], 'Lake Town': [88.4040, 22.6040], Baguiati: [88.4300, 22.6150],
      Shyambazar: [88.3720, 22.6010], Alipore: [88.3300, 22.5300], Garia: [88.3950, 22.4630],
    },
  },
  PNQ: {
    city: 'Pune', ap: [73.9197, 18.5822],
    fare: { base: 80, km: 20, fee: 50 },
    terminals: { Main: 'Arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      'Viman Nagar': [73.9143, 18.5679], 'Kalyani Nagar': [73.9033, 18.5463], 'Koregaon Park': [73.8930, 18.5362], Kharadi: [73.9348, 18.5515],
      Hadapsar: [73.9260, 18.5089], Magarpatta: [73.9270, 18.5150], Hinjewadi: [73.7389, 18.5912], Wakad: [73.7650, 18.5990],
      Baner: [73.7868, 18.5590], Aundh: [73.8070, 18.5580], Shivajinagar: [73.8475, 18.5308], Kothrud: [73.8077, 18.5074],
      Deccan: [73.8410, 18.5160], Camp: [73.8780, 18.5150], Wagholi: [73.9850, 18.5800], Pimpri: [73.7997, 18.6298],
      Chinchwad: [73.7920, 18.6440], Swargate: [73.8630, 18.5010], Kondhwa: [73.8920, 18.4710], Yerawada: [73.8890, 18.5520], Balewadi: [73.7790, 18.5760],
    },
  },
  AMD: {
    city: 'Ahmedabad', ap: [72.6266, 23.0734],
    fare: { base: 70, km: 18, fee: 50 },
    terminals: { T1: 'T1 arrivals, outside the exit, by the app-cab pickup area', T2: 'T2 arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      'SG Highway': [72.5070, 23.0300], 'Prahlad Nagar': [72.5110, 23.0120], Satellite: [72.5170, 23.0300], Navrangpura: [72.5560, 23.0370],
      'CG Road': [72.5600, 23.0280], Bodakdev: [72.5100, 23.0400], Thaltej: [72.5000, 23.0500], Vastrapur: [72.5290, 23.0390],
      Maninagar: [72.6020, 22.9960], Chandkheda: [72.5850, 23.1100], Motera: [72.5960, 23.0950], Gota: [72.5400, 23.1000],
      Bopal: [72.4650, 23.0300], Gandhinagar: [72.6369, 23.2156], 'GIFT City': [72.6840, 23.1600], Naroda: [72.6600, 23.0700], Paldi: [72.5600, 23.0110],
    },
  },
  COK: {
    city: 'Kochi', ap: [76.4019, 10.1520],
    fare: { base: 100, km: 22, fee: 80 },
    terminals: { T1: 'T1 arrivals, outside the exit, by the taxi and app-cab area', T3: 'T3 arrivals, outside the exit, by the taxi and app-cab area' },
    areas: {
      Kakkanad: [76.3419, 10.0159], Edappally: [76.3080, 10.0261], Kaloor: [76.2990, 9.9970], 'MG Road Kochi': [76.2850, 9.9700],
      'Marine Drive': [76.2760, 9.9790], 'Fort Kochi': [76.2420, 9.9650], Vyttila: [76.3180, 9.9680], Palarivattom: [76.3090, 10.0030],
      Kalamassery: [76.3150, 10.0510], Aluva: [76.3516, 10.1076], Angamaly: [76.3860, 10.1960], Tripunithura: [76.3480, 9.9450],
      'Panampilly Nagar': [76.2970, 9.9580], Thrissur: [76.2144, 10.5276],
    },
  },
  GOI: {
    city: 'Goa (Dabolim)', ap: [73.8314, 15.3808],
    fare: { base: 150, km: 28, fee: 100 },
    terminals: { Main: 'Arrivals, outside the exit, by the taxi and app-cab counters' },
    areas: {
      Panaji: [73.8278, 15.4909], Calangute: [73.7550, 15.5440], Baga: [73.7520, 15.5560], Anjuna: [73.7400, 15.5800],
      Candolim: [73.7620, 15.5180], Mapusa: [73.8086, 15.5916], Margao: [73.9862, 15.2832], 'Vasco da Gama': [73.8113, 15.3982],
      Colva: [73.9220, 15.2790], Palolem: [74.0230, 15.0100], Porvorim: [73.8240, 15.5320], 'Old Goa': [73.9116, 15.5009],
      Arambol: [73.7040, 15.6850], Vagator: [73.7340, 15.6030], Benaulim: [73.9300, 15.2580],
    },
  },
  GOX: {
    city: 'Goa (Mopa)', ap: [73.8600, 15.7440],
    fare: { base: 150, km: 28, fee: 100 },
    terminals: { Main: 'Arrivals, outside the exit, by the taxi and app-cab counters' },
    areas: {
      Panaji: [73.8278, 15.4909], Calangute: [73.7550, 15.5440], Baga: [73.7520, 15.5560], Anjuna: [73.7400, 15.5800],
      Candolim: [73.7620, 15.5180], Mapusa: [73.8086, 15.5916], Porvorim: [73.8240, 15.5320], Arambol: [73.7040, 15.6850],
      Vagator: [73.7340, 15.6030], Morjim: [73.7300, 15.6300], Margao: [73.9862, 15.2832],
    },
  },
  JAI: {
    city: 'Jaipur', ap: [75.8122, 26.8242],
    fare: { base: 70, km: 18, fee: 50 },
    terminals: { T1: 'T1 arrivals, outside the exit, by the app-cab pickup area', T2: 'T2 arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      'Malviya Nagar': [75.8150, 26.8530], 'C Scheme': [75.8040, 26.9070], 'MI Road': [75.8080, 26.9150], 'Vaishali Nagar': [75.7430, 26.9110],
      Mansarovar: [75.7620, 26.8580], 'Raja Park': [75.8300, 26.8990], Jagatpura: [75.8640, 26.8270], 'Tonk Road': [75.8000, 26.8600],
      'Old City': [75.8267, 26.9239], 'Bani Park': [75.7920, 26.9300], Sitapura: [75.8460, 26.7780], Amer: [75.8513, 26.9855], 'Vidhyadhar Nagar': [75.7770, 26.9600],
    },
  },
  LKO: {
    city: 'Lucknow', ap: [80.8893, 26.7606],
    fare: { base: 70, km: 18, fee: 50 },
    terminals: { T3: 'Arrivals, outside the exit, by the app-cab pickup area' },
    areas: {
      Hazratganj: [80.9460, 26.8500], 'Gomti Nagar': [81.0010, 26.8560], Aliganj: [80.9410, 26.8900], 'Indira Nagar': [80.9970, 26.8790],
      Alambagh: [80.9020, 26.8130], Charbagh: [80.9230, 26.8320], Aminabad: [80.9310, 26.8460], Mahanagar: [80.9600, 26.8700],
      Jankipuram: [80.9420, 26.9260], 'Vikas Nagar': [80.9590, 26.8950], Ashiyana: [80.9150, 26.7900], Chinhat: [81.0400, 26.8800], 'Sushant Golf City': [80.9900, 26.7800],
    },
  },
};

export const rideCity = (code) => CITIES[code] || null;

// Coarsen a point so nobody's exact address is ever sent: ~1 km grid.
export const coarse = ([lon, lat]) => [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100];

export function searchAreas(code, q) {
  const c = CITIES[code]; if (!c) return [];
  const s = q.trim().toLowerCase();
  const all = Object.entries(c.areas).map(([name, p]) => ({ name, p }));
  if (!s) return all.slice(0, 8);
  return all.filter((a) => a.name.toLowerCase().includes(s))
    .sort((a, b) => a.name.toLowerCase().indexOf(s) - b.name.toLowerCase().indexOf(s)).slice(0, 8);
}

// Fallback for places not in the list: OpenStreetMap search limited to the city. Called on an
// explicit tap only (Nominatim allows at most one request a second).
export async function searchOSM(code, q) {
  const c = CITIES[code]; if (!c || !q.trim()) return [];
  const [lon, lat] = c.ap;
  const box = [lon - 0.6, lat + 0.5, lon + 0.6, lat - 0.5].join(',');
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=in&bounded=1&viewbox=${box}&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Search is busy, try again in a moment');
  return (await res.json()).map((r) => ({ name: r.name || r.display_name.split(',')[0], sub: r.display_name.split(',').slice(1, 3).join(',').trim(), p: [+r.lon, +r.lat] }));
}
