// Copies the map libraries, country shapes, font and city list into public/vendor.
// Only needed after changing a dependency: npm install && npm run vendor
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import cities from 'all-the-cities';
import { build } from 'esbuild';

const out = 'public/vendor/';
await mkdir(out, { recursive: true });
await Promise.all([
  copyFile('node_modules/d3/dist/d3.min.js', out + 'd3.min.js'),
  copyFile('node_modules/topojson-client/dist/topojson-client.min.js', out + 'topojson-client.min.js'),
  copyFile('node_modules/world-atlas/countries-50m.json', out + 'countries-50m.json'),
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
