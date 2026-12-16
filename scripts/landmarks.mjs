// Builds vendor/landmarks.json: national parks and famous landmarks, from Wikidata.
// Only needed to refresh the list: npm run landmarks
import { readFile, writeFile } from 'node:fs/promises';
import cities from 'all-the-cities';
import { geoContains } from 'd3';
import { feature } from 'topojson-client';

// [Wikidata types, how many Wikipedias must cover a place for it to count]
// With no subtypes the search stays small enough for Wikidata to answer.
const TYPES = {
  'national park': ['Q46169', 12, true],
  canyon: ['Q150784', 20, true],
  waterfall: ['Q34038', 25, true],
  mountain: ['Q8502 Q8072 Q169358', 45],
  'tourist attraction': ['Q570116', 35],
  monument: ['Q4989906', 45],
  'archaeological site': ['Q839954', 45],
  landmark: ['Q2319498', 35],
};

// Famous places the types above miss, by English Wikipedia title. Add more here.
const EXTRAS = `
Redwood National and State Parks|New River Gorge National Park and Preserve|Niagara Falls|Statue of Liberty|Golden Gate Bridge
Monument Valley|Horseshoe Bend (Arizona)|Hoover Dam|Lake Tahoe|Big Sur|Old Faithful|Central Park|Times Square|Empire State Building
Space Needle|Walt Disney World|Disneyland|Alcatraz Island|Brooklyn Bridge|Hollywood Sign|Las Vegas Strip|French Quarter|Outer Banks
Florida Keys|Lake Powell|Great Salt Lake|Mount St. Helens|Cape Cod|Martha's Vineyard|Nantucket|Finger Lakes
Napa Valley|Garden of the Gods|Multnomah Falls|Nā Pali Coast State Park|Waikīkī|Lake Louise (Alberta)|Moraine Lake|CN Tower|Whistler Blackcomb
Taj Mahal|Big Ben|Great Wall of China|Uluru|Great Barrier Reef|Petra|Acropolis of Athens|Parthenon|Santorini|Mykonos|Cinque Terre
Sagrada Família|Alhambra|Park Güell|Louvre|Palace of Versailles|Notre-Dame de Paris|Mont-Saint-Michel|Neuschwanstein Castle
Leaning Tower of Pisa|Trevi Fountain|Amalfi Coast|Lake Como|Dolomites|Cliffs of Moher|Giant's Causeway|Loch Ness|Isle of Skye|Edinburgh Castle
Blue Lagoon (geothermal spa)|Gullfoss|Geysir|Jökulsárlón|Reynisfjara|Geirangerfjord|Preikestolen|Trolltunga|Lofoten|Charles Bridge|Hagia Sophia|Cappadocia
Dead Sea|Great Sphinx of Giza|Mount Kilimanjaro|Zanzibar|Okavango Delta|Hạ Long Bay|Forbidden City|Fushimi Inari-taisha|Tokyo Tower|Arashiyama
Phi Phi Islands|Bali|Bora Bora|Galápagos Islands|Easter Island|Milford Sound|Salar de Uyuni|Atacama Desert|Copacabana, Rio de Janeiro|Sugarloaf Mountain|Patagonia
`.trim().split(/[|\n]/);

async function ask([types, min, subtypes]) {
  return run(`VALUES ?t { ${types.split(' ').map((t) => 'wd:' + t).join(' ')} } ?i wdt:P31${subtypes ? '/wdt:P279*' : ''} ?t; wikibase:sitelinks ?links. FILTER(?links >= ${min})`);
}
const extras = () => run(`VALUES ?title { ${EXTRAS.map((n) => JSON.stringify(n) + '@en').join(' ')} }
  ?page schema:name ?title; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?i. ?i wikibase:sitelinks ?links.`);

async function run(where) {
  const query = `SELECT ?i ?title ?en ?mul ?links ?p ?c ?cc WHERE { ${where}
    ?i wdt:P625 ?p.
    OPTIONAL { ?i rdfs:label ?en. FILTER(LANG(?en) = "en") }
    OPTIONAL { ?i rdfs:label ?mul. FILTER(LANG(?mul) = "mul") }
    OPTIONAL { ?i wdt:P17 ?c. OPTIONAL { ?c wdt:P297 ?cc } } }`;
  const res = await fetch('https://query.wikidata.org/sparql?' + new URLSearchParams({ query, format: 'json' }),
    { headers: { 'User-Agent': 'place-list-builder/1.0' } });
  if (!res.ok) throw new Error(`Wikidata: ${res.status}`);
  return (await res.json()).results.bindings;
}

const states = JSON.parse(await readFile('node_modules/us-atlas/states-10m.json', 'utf8'));
const stateShapes = feature(states, states.objects.states).features;
const CODES = Object.fromEntries('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY'
  .split(',').map((s) => [s.slice(0, -3), s.slice(-2)]));
const stateOf = (point) => CODES[stateShapes.find((s) => geoContains(s, point))?.properties.name] ?? '';

const found = new Map();
for (const type of [...Object.keys(TYPES), 'extra']) {
  const rows = await (type === 'extra' ? extras() : ask(TYPES[type]));
  for (const r of rows) {
    const code = r.cc?.value ?? (/\/(Q55|Q29999)$/.test(r.c?.value) ? 'NL' : ''); // Wikidata gives the Netherlands no plain code
    const name = r.title?.value.replace(/ \(.*|,.*/, '') ?? r.en?.value ?? r.mul?.value;
    if (!name) continue;
    const known = found.get(r.i.value);
    if (known) { if (code) known.codes.add(code); if (r.title) Object.assign(known, { name, type }); continue; } // some places sit in two countries
    const [lon, lat] = r.p.value.match(/-?[\d.]+(?:E-?\d+)?/g).map(Number);
    found.set(r.i.value, { type, name, codes: new Set(code ? [code] : []), links: +r.links.value, lon, lat });
  }
  console.log(type, rows.length);
  if (type === 'extra') {
    const got = new Set(rows.map((r) => r.title.value));
    for (const name of EXTRAS) if (!got.has(name)) console.log('  not found:', name);
  }
}

// Towns with the same name in the same spot are already in the city list.
const same = (a, b) => a.name === b.name && Math.hypot(a.lon - b.loc.coordinates[0], a.lat - b.loc.coordinates[1]) < 0.2;
const towns = new Map();
for (const c of cities) if (c.population >= 2000) towns.set(c.name, [...(towns.get(c.name) ?? []), c]);

// Where each one goes among the cities in search, so Zion the park beats Zion, Illinois.
const populations = cities.filter((c) => c.population >= 2000 && c.featureCode !== 'PPLX').map((c) => c.population).sort((a, b) => b - a);
const rankOf = (links) => { const i = populations.findIndex((n) => n < links * links * 50); return i < 0 ? populations.length : i; };

// [name, country codes, lon, lat, rank, US state], best known first.
const rows = [...found.values()]
  .filter((p) => p.type === 'extra' || !towns.get(p.name)?.some((c) => same(p, c)))
  .sort((a, b) => b.links - a.links);
await writeFile('vendor/landmarks.json', JSON.stringify(rows.map((p) => {
  const state = p.codes.has('US') && p.codes.size === 1 ? stateOf([p.lon, p.lat]) : '';
  return [p.name, [...p.codes].sort().join(' '), +p.lon.toFixed(3), +p.lat.toFixed(3), rankOf(p.links), ...(state ? [state] : [])];
})));
console.log(`${rows.length} parks and landmarks`);
if (process.argv.includes('--list')) for (const p of rows) console.log(p.links, p.type, '|', p.name, ...p.codes);
