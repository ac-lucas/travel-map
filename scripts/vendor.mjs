// Copies the map libraries, country shapes, font and city list into vendor.
// Only needed after changing a dependency: npm install && npm run vendor
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import cities from 'all-the-cities';
import { build } from 'esbuild';
import { geoBounds, geoCentroid, geoArea } from 'd3';
import { feature, mesh } from 'topojson-client';

const out = 'vendor/';
await mkdir(out, { recursive: true });
await Promise.all([
  copyFile('node_modules/d3/dist/d3.min.js', out + 'd3.min.js'),
  copyFile('node_modules/topojson-client/dist/topojson-client.min.js', out + 'topojson-client.min.js'),
  copyFile('node_modules/world-atlas/countries-50m.json', out + 'countries-50m.json'),
  copyFile('node_modules/world-atlas/countries-10m.json', out + 'countries-10m.json'),
  copyFile('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2', out + 'overpass.woff2'),
  copyFile('node_modules/@fontsource-variable/overpass/files/overpass-latin-ext-wght-normal.woff2', out + 'overpass-ext.woff2'),
]);

// [name, country code, lon, lat, US state], biggest first so search results rank by size.
const rows = cities
  .filter((c) => c.population >= 2000 && c.featureCode !== 'PPLX')
  .sort((a, b) => b.population - a.population)
  .map((c) => [c.name, c.country, +c.loc.coordinates[0].toFixed(3), +c.loc.coordinates[1].toFixed(3), ...(c.country === 'US' ? [c.adminCode] : [])]);
await writeFile(out + 'cities.json', JSON.stringify(rows));
console.log(`${rows.length} cities`);

// States and provinces (US, Canada, Australia, Brazil) and the world's lakes.
const json = async (path) => JSON.parse(await readFile(`node_modules/${path}`, 'utf8'));
const sane = (area) => json(`sane-topojson/dist/${area}_50m.json`);
const ABBR = Object.fromEntries('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY'
  .split(',').map((s) => [s.slice(0, -3), s.slice(-2)]));
const NAMES = {
  CAN: { AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon' },
  AUS: { WA: 'Western Australia', NT: 'Northern Territory', SA: 'South Australia', QL: 'Queensland', TS: 'Tasmania', VI: 'Victoria', CT: 'Australian Capital Territory', NS: 'New South Wales' },
  BRA: { AC: 'Acre', RO: 'Rondônia', RR: 'Roraima', AM: 'Amazonas', PA: 'Pará', MS: 'Mato Grosso do Sul', AP: 'Amapá', MT: 'Mato Grosso', PR: 'Paraná', DF: 'Distrito Federal', GO: 'Goiás', TO: 'Tocantins', SP: 'São Paulo', MA: 'Maranhão', RJ: 'Rio de Janeiro', PI: 'Piauí', MG: 'Minas Gerais', ES: 'Espírito Santo', BA: 'Bahia', CE: 'Ceará', SE: 'Sergipe', AL: 'Alagoas', RN: 'Rio Grande do Norte', PE: 'Pernambuco', PB: 'Paraíba', SC: 'Santa Catarina', RS: 'Rio Grande do Sul' },
};
const round = (line) => line.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
const polygons = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

const lines = [];
const regions = []; // [name, short name, lon, lat, width in degrees]
function addRegions(topology, geometries, nameOf, shortOf) {
  const inside = { type: 'GeometryCollection', geometries };
  lines.push(...mesh(topology, inside, (a, b) => a !== b).coordinates.map(round)); // only lines between regions: coasts come from the country map
  for (const f of feature(topology, inside).features) {
    const main = polygons(f.geometry).map((coordinates) => ({ type: 'Polygon', coordinates })).reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
    const name = nameOf(f);
    if (!name) continue;
    const [[w], [e]] = geoBounds(main);
    regions.push([name, shortOf(f), ...geoCentroid(main).map((n) => +n.toFixed(3)), +(e - w).toFixed(2)]);
  }
}
const us = await json('us-atlas/states-10m.json');
addRegions(us, us.objects.states.geometries.filter((g) => +g.id <= 56), (f) => f.properties.name, (f) => ABBR[f.properties.name]);
for (const [area, country] of [['north-america', 'CAN'], ['south-america', 'BRA'], ['world', 'AUS']]) {
  const topology = await sane(area);
  addRegions(topology, topology.objects.subunits.geometries.filter((g) => g.properties.gu === country), (f) => NAMES[country][f.id], (f) => f.id);
}

// The continent files are the finer ones, so each lake comes from the first that has it.
const lakes = [];
const seen = [];
for (const area of ['north-america', 'europe', 'africa', 'asia', 'south-america', 'world']) {
  const topology = await sane(area);
  const earlier = [...seen];
  for (const f of feature(topology, topology.objects.lakes).features) {
    for (const coordinates of polygons(f.geometry)) {
      const [x, y] = geoCentroid({ type: 'Polygon', coordinates });
      if (!Number.isFinite(x) || earlier.some(([a, b]) => Math.hypot(a - x, b - y) < 0.3)) continue;
      seen.push([x, y]);
      lakes.push(coordinates.map(round));
    }
  }
}
await writeFile(out + 'regions.json', JSON.stringify({ lines, regions, lakes }));
console.log(`${regions.length} states and provinces, ${lakes.length} lakes`);

// Just the parts of Firebase the map uses, in one file.
await build({
  stdin: {
    contents: `
      export { initializeApp } from 'firebase/app';
      export { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
      export { getDatabase, ref, child, get, set, update, onValue } from 'firebase/database';
    `,
    resolveDir: '.',
  },
  bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'safari16', legalComments: 'none',
  outfile: out + 'firebase.js',
});
