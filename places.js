/* global d3 */
// Place search for the pin form. Runs on the bundled city list, so nothing
// you type is sent anywhere.

const SPECIAL = { ø: 'o', ł: 'l', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ß: 'ss', ı: 'i', đ: 'd', '’': "'", '-': ' ' };
export const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[øłðþæœßıđ’-]/g, (c) => SPECIAL[c]);

// `places` is [{ name, region, key, regionKey, ... }], best first.
export function findPlaces(places, query, limit = 7) {
  const [name, region] = plain(query).split(',').map((s) => s.trim());
  if (name.length < 2) return [];
  const exact = [], starts = [], inside = [];
  for (const p of places) {
    if (region && !p.regionKey.split(', ').some((part) => part.startsWith(region))) continue;
    if (p.key === name) exact.push(p);
    else if (p.key.startsWith(name)) { if (starts.length < limit) starts.push(p); }
    else if (inside.length < limit && p.key.includes(' ' + name)) inside.push(p);
  }
  return [...exact, ...starts, ...inside].slice(0, limit);
}

export function createSearch({ input, list, getCountries, onType, onPick }) {
  let places = null, loading = null, found = [], active = 0;

  async function load() {
    if (places) return;
    loading ||= fetch('vendor/cities.json').then((r) => r.json());
    let rows;
    try { rows = await loading; } catch { loading = null; return; }
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    const regions = new Map();
    const regionOf = (code) => regions.get(code) ?? regions.set(code, names.of(code)).get(code);
    const make = (name, region, lon, lat, zoom) => ({ name, region, lon, lat, zoom, key: plain(name), regionKey: plain(region) });
    places = [
      ...getCountries().map((c) => make(c.properties.name, 'country', ...d3.geoCentroid(c.main), 4)),
      ...rows.map(([name, code, lon, lat, state]) => make(name, (state ? state + ', ' : '') + regionOf(code), lon, lat, 8)),
    ];
    if (document.activeElement === input && input.value) show();
  }

  function show() {
    found = places ? findPlaces(places, input.value) : [];
    active = 0;
    draw();
  }
  function draw() {
    list.innerHTML = '';
    found.forEach((p, i) => {
      const li = document.createElement('li');
      li.id = `match-${i}`;
      li.role = 'option';
      li.ariaSelected = String(i === active);
      const region = document.createElement('span');
      region.textContent = `, ${p.region}`;
      li.append(p.name, region);
      li.onpointerdown = (e) => e.preventDefault(); // keep focus in the field
      li.onclick = () => pick(p);
      list.append(li);
    });
    list.hidden = !found.length;
    input.setAttribute('aria-expanded', String(found.length > 0));
    if (found.length) input.setAttribute('aria-activedescendant', `match-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }
  function close() { found = []; draw(); }
  function pick(place) { input.value = place.name; close(); onPick(place); }

  input.addEventListener('input', () => { onType(input.value); show(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (!found.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
      draw();
      list.children[active].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') pick(found[active]);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  });
  return { load };
}
