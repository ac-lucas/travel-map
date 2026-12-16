// Adds ?v=… to the site's own files, so browsers fetch them again after a
// change instead of using a saved copy. Run before committing: npm run stamp
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const files = ['index.html', 'app.js', 'store.js', 'detail.js', 'places.js', 'firebase-config.js', 'style.css', 'vendor/firebase.js'];
const LINK = /(["'](?:\.\/)?(?:app\.js|store\.js|detail\.js|places\.js|firebase-config\.js|style\.css|vendor\/firebase\.js))(?:\?v=\w+)?(?=["'])/g;
const plain = await Promise.all(files.map(async (f) => (await readFile(f, 'utf8')).replace(LINK, '$1')));
const v = createHash('sha256').update(plain.join('\n')).digest('hex').slice(0, 8);
for (const [i, f] of files.entries()) {
  if (f !== 'vendor/firebase.js') await writeFile(f, plain[i].replace(LINK, `$1?v=${v}`));
}
console.log(`Version ${v}`);
