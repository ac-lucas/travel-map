/* global d3, topojson */
import { createSearch } from './places.js';
import * as store from './store.js';

const TYPES = {
  been: { name: 'Been', color: 'var(--been)', glyph: '<path d="M7.6 11.8l3 3 5.6-6.2" fill="none" stroke="#fff" stroke-width="2.4"/>' },
  passed: { name: 'Sorta been', color: 'var(--passed)', text: 'var(--ink)', glyph: '<path d="M7.5 11.5h9" stroke="#12303f" stroke-width="2.6"/>' },
  want: { name: 'Want to go', color: 'var(--want)', glyph: '<path d="M12 5.6l1.8 3.9 4.2.5-3.1 2.9.8 4.2-3.7-2.1-3.7 2.1.8-4.2L6 10l4.2-.5z" fill="#fff"/>' },
};
const VIEWS = { all: 'Everything', without: 'Without boyfriend', with: 'With boyfriend' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let pins = [];
let canEdit = false;
let view = 'all';
let month = 0; // 0 = all year
const typeOn = { been: true, passed: true, want: true };
let draft = null; // the pin being added or edited
let draftStart = '';

/* ------------------------------------------------------------------ map */

const mapEl = $('map');
const canvas = $('land');
const ctx = canvas.getContext('2d');
const projection = d3.geoMercator();
// The part of the world that always fits on first open (skips Antarctica).
const FRAME = { type: 'MultiPoint', coordinates: [[-169, 0], [180, 0], [0, 78], [0, -55]] };

let width = 0, height = 0, dpr = 1;
let t = d3.zoomIdentity;
let countries = [];
let shapes = null;

const zoom = d3.zoom()
  .scaleExtent([1, 120])
  .filter((e) => !e.button && !(e.ctrlKey && e.type !== 'wheel') && !(e.type === 'dblclick' && (draft || e.target.closest('.pin'))))
  .on('zoom', (e) => { t = e.transform; schedule(); });
const mapSel = d3.select(mapEl).call(zoom);

const yearHeight = () => $('year').offsetHeight;

function resize() {
  // Keep the same spot in the middle when the window changes size.
  const middle = shapes && projection.invert(t.invert([width / 2, height / 2]));
  width = mapEl.clientWidth;
  height = mapEl.clientHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  projection.fitExtent([[8, yearHeight() + 12], [width - 8, height - 44]], FRAME);

  if (countries.length) {
    const toPath = (geo) => { const p = new Path2D(); d3.geoPath(projection, p)(geo); return p; };
    const path = d3.geoPath(projection);
    shapes = {
      land: toPath({ type: 'FeatureCollection', features: countries }),
      borders: toPath(countries.mesh),
      grid: toPath(d3.geoGraticule().step([30, 30])()),
    };
    for (const c of countries) {
      const [[x0], [x1]] = path.bounds(c.main);
      c.at = path.centroid(c.main);
      c.span = x1 - x0;
    }
  }
  zoom.extent([[0, 0], [width, height]])
    .translateExtent([[-width * 0.2, -height * 0.2], [width * 1.2, height * 1.2]]);
  if (middle && t.k > 1) {
    const [x, y] = projection(middle);
    mapSel.call(zoom.transform, d3.zoomIdentity.translate(width / 2 - x * t.k, height / 2 - y * t.k).scale(t.k));
  } else {
    mapSel.call(zoom.transform, d3.zoomIdentity);
  }
  schedule();
}

let frame = 0;
function schedule() {
  frame ||= requestAnimationFrame(() => { frame = 0; drawLand(); placePins(); placeCard(); });
}

const css = getComputedStyle(document.documentElement);
const color = (name) => css.getPropertyValue(name).trim();

function drawLand() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!shapes) return;
  ctx.lineJoin = 'round';
  // Repeat the world to each side so it has no cut edge.
  const [west, south] = projection([-180, -85.05]);
  const span = projection([180, 0])[0] - west;
  for (const copy of [-1, 0, 1]) {
    const left = t.applyX(west + copy * span);
    if (left > width || left + span * t.k < 0) continue;
    ctx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * (t.x + copy * span * t.k), dpr * t.y);
    ctx.strokeStyle = '#ffffff66';
    ctx.lineWidth = 1 / t.k;
    ctx.stroke(shapes.grid);
    ctx.fillStyle = color('--land');
    ctx.fill(shapes.land);
    ctx.fillRect(west - 0.5 / t.k, south - 1, span + 1 / t.k, height); // Antarctica carries on down
    ctx.strokeStyle = color('--border');
    ctx.lineWidth = 0.8 / t.k;
    ctx.stroke(shapes.borders);
  }

  if (t.k < 2) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '500 13px Overpass, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6b8797';
  for (const c of countries) {
    const [x, y] = t.apply(c.at);
    if (x < -80 || y < 0 || x > width + 80 || y > height) continue;
    c.textWidth ||= ctx.measureText(c.properties.name).width;
    if (c.span * t.k > c.textWidth * 1.3) ctx.fillText(c.properties.name, x, y);
  }
}

// The free part of the map, next to (or above) the edit panel.
function openArea() {
  const area = { left: 0, right: width, top: yearHeight(), bottom: height };
  if (draft) {
    const r = $('panel').getBoundingClientRect();
    if (r.left > 0) area.right = r.left; else area.bottom = r.top;
  }
  return area;
}

function flyTo(lon, lat, k) {
  const [x, y] = projection([lon, lat]);
  const a = openArea();
  const next = d3.zoomIdentity.translate((a.left + a.right) / 2 - x * k, (a.top + a.bottom) / 2 - y * k).scale(k);
  mapSel.transition().duration(reducedMotion.matches ? 0 : 750).call(zoom.transform, next);
}

function goWorld() {
  mapSel.transition().duration(reducedMotion.matches ? 0 : 600).call(zoom.transform, d3.zoomIdentity);
}

/* ----------------------------------------------------------------- pins */

const pinEls = new Map();

const typesIn = (pin) => (view === 'all' ? [pin.without, pin.with] : [pin[view]]).filter(Boolean);
const timesNow = (pin) => pin.times.filter((time) => time.months.includes(month));

function pinSvg(types) {
  const [a, b = a] = types;
  const right = 'M12 31C16 23.5 22.5 18.5 22.5 11.5A10.5 10.5 0 0 0 12 1z';
  const left = 'M12 31C8 23.5 1.5 18.5 1.5 11.5A10.5 10.5 0 0 1 12 1z';
  const outline = 'M12 31C8 23.5 1.5 18.5 1.5 11.5a10.5 10.5 0 0 1 21 0C22.5 18.5 16 23.5 12 31z';
  const fill = (type) => (type ? TYPES[type].color : '#7d98a6');
  return `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="${outline}" fill="${fill(a)}" stroke="#fff" stroke-width="2.6"/>${
    a === b ? (a ? TYPES[a].glyph : '<circle cx="12" cy="11.5" r="4" fill="#fff"/>')
      : `<path d="${left}" fill="${fill(a)}"/><path d="${right}" fill="${fill(b)}"/><circle cx="12" cy="11.5" r="4" fill="#fff"/>`
  }</svg>`;
}

function renderPins() {
  const list = pins.filter((p) => p.id !== draft?.id);
  if (draft && draft.lon !== null) list.push(draft);
  const ids = new Set(list.map((p) => p.id));
  for (const [id, el] of pinEls) if (!ids.has(id)) { el.remove(); pinEls.delete(id); }

  for (const pin of list) {
    let el = pinEls.get(pin.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'pin off';
      el.dataset.id = pin.id;
      el.innerHTML = '<span class="shape"></span><span class="tag"></span>';
      $('pins').append(el);
      pinEls.set(pin.id, el);
      el.offsetWidth; // start from the hidden state so new pins pop in
    }
    const isDraft = pin === draft;
    const types = (isDraft ? [pin.without, pin.with].filter(Boolean) : typesIn(pin).filter((type) => typeOn[type]));
    const now = month ? timesNow(pin) : [];
    const off = !isDraft && (!types.length || (month && pin.times.length && !now.length));
    const season = !isDraft && now.length > 0;

    // A pin on its way out keeps its look until it has gone.
    if (!off) {
      const svg = pinSvg(types);
      if (el.look !== svg) { el.firstChild.innerHTML = svg; el.look = svg; }
      const label = now.map((time) => time.label).filter(Boolean).join(', ');
      const tag = season && label ? `${esc(label)}<small>${esc(pin.name)}</small>` : esc(pin.name);
      if (el.words !== tag) { el.lastChild.innerHTML = tag; el.words = tag; el.size = null; }
    }
    el.classList.toggle('off', Boolean(off));
    el.classList.toggle('quiet', !off && !isDraft && month > 0 && !season);
    el.classList.toggle('season', season);
    el.classList.toggle('draft', isDraft);
    el.tabIndex = off || draft ? -1 : 0;
    el.point = projection([pin.lon, pin.lat]);
    el.rank = isDraft ? 2 : season ? 1 : 0;
  }
  schedule();
}

const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

function placePins() {
  const shown = [];
  for (const el of pinEls.values()) {
    if (!el.point) continue;
    const [x, y] = t.apply(el.point);
    el.x = x; el.y = y;
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.style.zIndex = el.classList.contains('open') ? 9999 : Math.round(Math.max(0, y)) + el.rank * 3000;
    if (!el.classList.contains('off') && x > -60 && x < width + 60 && y > -20 && y < height + 60) shown.push(el);
  }
  // Show a name wherever there's room for it, seasonal pins first.
  const taken = shown.map((el) => {
    const s = el.classList.contains('quiet') ? 0.55 : el.rank ? 1.25 : 1;
    return [el.x - 12 * s, el.y - 33 * s, el.x + 12 * s, el.y];
  });
  shown.forEach((el) => { el.size ||= [el.lastChild.offsetWidth, el.lastChild.offsetHeight]; });
  const order = shown.map((el, i) => i).sort((a, b) => shown[b].rank - shown[a].rank || shown[a].y - shown[b].y);
  for (const i of order) {
    const el = shown[i];
    if (el.classList.contains('quiet')) continue;
    const [w, h] = el.size;
    const gap = el.rank ? 19 : 15;
    const top = el.y - (el.rank ? 34 : 30);
    const spots = [[el.x + gap, top, el.x + gap + w, top + h], [el.x - gap - w, top, el.x - gap, top + h]];
    const at = spots.findIndex((r) => r[2] < width && r[0] > 0 && !taken.some((other, j) => j !== i && overlaps(r, other)));
    el.classList.toggle('no-tag', at < 0);
    if (at >= 0) {
      taken.push(spots[at]);
      el.lastChild.style.left = `${spots[at][0] - el.x + 13}px`;
    }
  }
}

/* ----------------------------------------------------------- hover card */

const card = $('card');
let cardPin = null;
let cardStays = false; // opened with a click or tap
let cardTimer = 0;

const monthNames = (months) => {
  // [3,4] → "March to April", [12,1] style gaps → "January, December"
  const runs = [];
  for (const m of months) {
    const last = runs.at(-1);
    if (last && last[1] === m - 1) last[1] = m; else runs.push([m, m]);
  }
  return runs.map(([a, b]) => (a === b ? MONTHS[a - 1] : `${MONTHS[a - 1]} to ${MONTHS[b - 1]}`)).join(', ');
};

function showCard(pin, stays) {
  clearTimeout(cardTimer);
  if (cardPin && cardPin !== pin) pinEls.get(cardPin.id)?.classList.remove('open');
  cardStays = stays || (cardStays && cardPin === pin);
  if (cardPin !== pin || card.hidden) {
    const who = (key) => (pin[key] ? `<li><i style="--c:${TYPES[pin[key]].color}"></i>${VIEWS[key]}: ${TYPES[pin[key]].name.toLowerCase()}</li>` : '');
    card.innerHTML = `
      ${pin.images.length ? `<div class="shots">${pin.images.map((n, i) => `<a target="_blank"><img data-photo="${esc(n)}" alt="${esc(pin.name)}, image ${i + 1}"></a>`).join('')}</div>` : ''}
      <div class="body">
        <h2>${esc(pin.name)}</h2>
        <ul>${who('without')}${who('with')}</ul>
        ${pin.times.map((time) => `<p class="when">${time.label ? `<strong>${esc(time.label)}</strong>, ` : ''}${monthNames(time.months)}</p>`).join('')}
        ${pin.notes ? `<p class="notes">${esc(pin.notes)}</p>` : ''}
        ${canEdit ? '<button type="button" class="edit">Edit pin</button>' : ''}
      </div>`;
    card.scrollTop = 0;
    fillPhotos(card);
  }
  cardPin = pin;
  card.hidden = false;
  pinEls.get(pin.id)?.classList.add('open');
  placeCard();
  schedule();
}

// Photos load after the card or form is on screen.
function fillPhotos(box) {
  for (const img of box.querySelectorAll('img[data-photo]')) {
    store.photo(img.dataset.photo).then((photo) => {
      if (!photo) return;
      img.src = photo.url;
      if (img.parentElement.matches('a')) img.parentElement.href = photo.url;
    }, () => {});
  }
}

function hideCard() {
  clearTimeout(cardTimer);
  if (cardPin) pinEls.get(cardPin.id)?.classList.remove('open');
  cardPin = null;
  cardStays = false;
  card.hidden = true;
}

function placeCard() {
  if (!cardPin) return;
  const el = pinEls.get(cardPin.id);
  if (!el || el.classList.contains('off')) return hideCard();
  const w = card.offsetWidth, h = card.offsetHeight, gap = 24;
  let x = el.x + gap;
  if (x + w > width - 10) x = el.x - gap - w;
  let y = el.y - 60;
  if (x < 10) { // narrow screens: above or below the pin
    x = Math.min(Math.max(10, el.x - w / 2), width - w - 10);
    y = el.y - 54 - h > yearHeight() + 8 ? el.y - 54 - h : el.y + 10;
  }
  y = Math.max(yearHeight() + 8, Math.min(y, height - h - 10));
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
}

const pinFrom = (e) => pins.find((p) => p.id === e.target.closest?.('.pin')?.dataset.id);
const leaveSoon = () => { clearTimeout(cardTimer); if (!cardStays) cardTimer = setTimeout(hideCard, 180); };

$('pins').addEventListener('pointerover', (e) => {
  const pin = pinFrom(e);
  if (pin && e.pointerType === 'mouse' && !e.buttons && !(cardStays && cardPin !== pin)) showCard(pin, false);
});
$('pins').addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && !e.relatedTarget?.closest?.('.pin.open')) leaveSoon(); });
$('pins').addEventListener('focusin', (e) => { const pin = pinFrom(e); if (pin && e.target.matches(':focus-visible')) showCard(pin, true); });
card.addEventListener('pointerenter', () => clearTimeout(cardTimer));
card.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') leaveSoon(); });
card.addEventListener('click', (e) => { if (e.target.closest('.edit')) openPanel(cardPin); });

mapEl.addEventListener('click', (e) => {
  if (draft) {
    const spot = projection.invert(t.invert(d3.pointer(e, mapEl)));
    if (spot && Math.abs(spot[0]) <= 180 && Math.abs(spot[1]) <= 90) setSpot(spot[0], spot[1]);
    return;
  }
  const pin = pinFrom(e);
  if (pin) showCard(pin, true); else hideCard();
});

/* ------------------------------------------------- filters and scrubber */

function renderControls() {
  $('who').innerHTML = Object.entries(VIEWS).map(([key, name]) =>
    `<button type="button" role="radio" data-view="${key}" aria-checked="${key === view}" tabindex="${key === view ? 0 : -1}">${name}</button>`).join('');

  const split = view === 'all' && pins.some((p) => p.without && p.with && p.without !== p.with);
  $('legend').innerHTML = Object.entries(TYPES).map(([key, type]) =>
    `<button type="button" data-type="${key}" aria-pressed="${typeOn[key]}">${pinSvg([key])}<span class="name">${type.name}</span><span class="count">${
      pins.filter((p) => typesIn(p).includes(key)).length}</span></button>`).join('')
    + (split ? '<div class="split"><span>Two colors: left is without boyfriend, right is with</span></div>' : '');

  const stops = ['All year', ...MONTHS];
  $('scrubber').querySelectorAll('.stop').forEach((el) => el.remove());
  $('scrubber').insertAdjacentHTML('beforeend', stops.map((name, i) => {
    const marks = i ? pins.flatMap((p) => (p.times.some((time) => time.months.includes(i)) ? typesIn(p).filter((type) => typeOn[type]).slice(-1) : [])) : [];
    return `<div class="stop${i === month ? ' on' : ''}"><span class="long">${i ? name.slice(0, 3) : name}</span><span class="short">${i ? name[0] : 'All'}</span><span class="marks">${
      marks.slice(0, 5).map((type) => `<i data-type="${type}" style="--c:${TYPES[type].color}"></i>`).join('')}</span></div>`;
  }).join(''));
  $('thumb').style.setProperty('--at', month);
  $('scrubber').setAttribute('aria-valuenow', month);
  $('scrubber').setAttribute('aria-valuetext', stops[month]);
}

function render() { renderControls(); renderPins(); }

function setMonth(next) {
  next = Math.max(0, Math.min(12, next));
  if (next === month) return;
  month = next;
  render();
}

const scrubber = $('scrubber');
const monthAt = (e) => { const r = scrubber.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) / r.width) * 13); };
scrubber.addEventListener('pointerdown', (e) => { if (e.button) return; scrubber.setPointerCapture(e.pointerId); setMonth(monthAt(e)); });
scrubber.addEventListener('pointermove', (e) => { if (scrubber.hasPointerCapture(e.pointerId)) setMonth(monthAt(e)); });
scrubber.addEventListener('keydown', (e) => {
  const next = { ArrowRight: month + 1, ArrowUp: month + 1, ArrowLeft: month - 1, ArrowDown: month - 1, Home: 0, End: 12 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  setMonth(next);
});

function setView(next, focus) {
  view = next;
  hideCard();
  render();
  if (focus) $('who').querySelector('[aria-checked=true]').focus();
}
$('who').addEventListener('click', (e) => { const key = e.target.closest('button')?.dataset.view; if (key) setView(key, true); });
$('who').addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const keys = Object.keys(VIEWS);
  setView(keys[(keys.indexOf(view) + step + keys.length) % keys.length], true);
});
$('legend').addEventListener('click', (e) => {
  const key = e.target.closest('button')?.dataset.type;
  if (!key) return;
  typeOn[key] = !typeOn[key];
  render();
  $('legend').querySelector(`[data-type=${key}]`).focus();
});
$('zoom').addEventListener('click', (e) => {
  const how = e.target.dataset.zoom;
  if (how === 'world') goWorld();
  else if (how) mapSel.transition().duration(reducedMotion.matches ? 0 : 250).call(zoom.scaleBy, how === 'in' ? 2 : 0.5);
});

/* ------------------------------------------------------ add / edit panel */

const panel = $('panel');
const search = createSearch({
  input: $('place'), list: $('matches'), getCountries: () => countries,
  onType: (name) => { draft.name = name; renderPins(); },
  onPick: (place) => { draft.name = place.name; setSpot(place.lon, place.lat); flyTo(place.lon, place.lat, Math.max(t.k, place.zoom)); },
});

document.querySelectorAll('#form fieldset').forEach((set) => {
  const who = set.dataset.who;
  const options = [['', { name: 'None', color: '#4c6a79' }], ...Object.entries(TYPES)];
  set.querySelector('.types').innerHTML = options.map(([key, type]) =>
    `<label style="--c:${type.color};${type.text ? `--t:${type.text}` : ''}"><input type="radio" name="${who}" value="${key}"><span>${type.name}</span></label>`).join('');
  set.addEventListener('change', (e) => { draft[who] = e.target.value; $('error').textContent = ''; renderPins(); });
});

function openPanel(pin) {
  hideCard();
  draft = pin
    ? structuredClone(pin)
    : { id: crypto.randomUUID(), name: '', lon: null, lat: null, without: view === 'without' ? 'want' : '', with: view === 'with' ? 'want' : '', times: [], notes: '', images: [] };
  draftStart = JSON.stringify(draft);
  $('panel-title').textContent = pin ? 'Edit pin' : 'Add a pin';
  $('place').value = draft.name;
  $('notes').value = draft.notes;
  for (const who of ['without', 'with']) document.querySelector(`input[name=${who}][value="${draft[who]}"]`).checked = true;
  $('delete').hidden = !pin;
  $('error').textContent = '';
  document.body.classList.add('editing', 'placing');
  $('add').hidden = true;
  panel.hidden = false;
  $('form').scrollTop = panel.scrollTop = 0;
  search.load();
  renderSpot();
  renderTimes();
  renderImages();
  renderPins();
  if (pin) {
    // Bring the pin out from under the panel if it opened on top of it.
    const [x, y] = t.apply(projection([pin.lon, pin.lat]));
    const a = openArea();
    if (x < a.left + 20 || x > a.right - 20 || y < a.top + 40 || y > a.bottom - 10) flyTo(pin.lon, pin.lat, t.k);
  } else $('place').focus();
}

function closePanel(ask) {
  if (!draft) return true;
  if (ask && JSON.stringify(draft) !== draftStart && !confirm('Discard your changes to this pin?')) return false;
  draft = null;
  panel.hidden = true;
  document.body.classList.remove('editing', 'placing');
  $('add').hidden = !canEdit;
  renderPins();
  if (t.k < 1.05) goWorld(); // undo the nudge that made room for the panel
  return true;
}

function setSpot(lon, lat) {
  draft.lon = +lon.toFixed(4);
  draft.lat = +lat.toFixed(4);
  $('error').textContent = '';
  renderSpot();
  renderPins();
}
function renderSpot() {
  $('spot').textContent = draft.lon === null ? 'Pick a match, or click the map to place the pin.' : 'Click the map to move the pin.';
}

function renderTimes() {
  $('times').innerHTML = draft.times.map((time, i) => `
    <div class="time" data-i="${i}">
      <div class="time-top"><input type="text" maxlength="60" aria-label="What it's for" placeholder="What's it for?" value="${esc(time.label)}"><button type="button" class="text-button" data-remove>Remove</button></div>
      <div class="months" role="group" aria-label="Months">${MONTHS.map((m, j) => `<button type="button" data-month="${j + 1}" aria-label="${m}" aria-pressed="${time.months.includes(j + 1)}">${m.slice(0, 3)}</button>`).join('')}</div>
    </div>`).join('');
}
$('add-time').addEventListener('click', () => {
  draft.times.push({ label: '', months: month ? [month] : [] });
  renderTimes();
  $('times').lastElementChild.querySelector('input').focus();
});
$('times').addEventListener('input', (e) => { draft.times[e.target.closest('.time').dataset.i].label = e.target.value; });
$('times').addEventListener('click', (e) => {
  const i = e.target.closest('.time')?.dataset.i;
  if (e.target.matches('[data-remove]')) { draft.times.splice(i, 1); renderTimes(); $('add-time').focus(); return; }
  const m = Number(e.target.dataset.month);
  if (!m) return;
  const time = draft.times[i];
  const on = !time.months.includes(m);
  time.months = on ? [...time.months, m].sort((a, b) => a - b) : time.months.filter((x) => x !== m);
  e.target.setAttribute('aria-pressed', on);
});
$('notes').addEventListener('input', (e) => { draft.notes = e.target.value; });

function renderImages() {
  $('images').innerHTML = draft.images.map((n, i) => `<div><img data-photo="${esc(n)}" alt="Image ${i + 1}"><button type="button" data-i="${i}" aria-label="Remove image ${i + 1}">×</button></div>`).join('');
  fillPhotos($('images'));
}
$('images').addEventListener('click', (e) => { if (e.target.dataset.i) { draft.images.splice(e.target.dataset.i, 1); renderImages(); } });

// Shrinks to 1600px and re-saves as JPEG, which also drops the photo's GPS data.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    let data;
    for (const quality of [0.85, 0.7, 0.5]) {
      data = c.toDataURL('image/jpeg', quality);
      if (data.length < 1_900_000) break; // the database rules allow 2 million
    }
    return data;
  } catch {
    throw new Error(`This browser can't open ${file.name || 'that image'}. Try a JPG or PNG.`);
  } finally { URL.revokeObjectURL(url); }
}

let uploads = 0;
async function addImages(files) {
  const target = draft;
  const images = [...files].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  if (!target || !images.length) return;
  $('error').textContent = '';
  uploads++;
  $('save').disabled = true;
  $('save').textContent = 'Adding images…';
  try {
    for (const f of images) {
      target.images.push(store.addPhoto(await shrink(f)));
      if (draft === target) renderImages();
    }
  } catch (err) {
    if (draft === target) $('error').textContent = err.message;
  } finally {
    if (!--uploads) { $('save').disabled = false; $('save').textContent = 'Save pin'; }
  }
}
$('files').addEventListener('change', async (e) => { await addImages(e.target.files); e.target.value = ''; });
document.addEventListener('paste', (e) => { if (draft && e.clipboardData.files.length) { e.preventDefault(); addImages(e.clipboardData.files); } });
// Dropping a photo anywhere while the panel is open adds it (and never navigates away).
for (const type of ['dragover', 'dragleave', 'drop']) {
  document.addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover' && Boolean(draft));
    if (type === 'drop') addImages(e.dataTransfer.files);
  });
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const problem = !draft.name.trim() ? ['Give the place a name.', $('place')]
    : draft.lon === null ? ['Click the map to place the pin, or pick a match from the list.', $('place')]
    : !draft.without && !draft.with ? ['Choose a type: without boyfriend, with boyfriend, or both.', document.querySelector('input[name=without]')]
    : draft.times.some((time) => !time.months.length) ? ['Choose at least one month, or remove that time of year.', $('times').querySelector('.months button')]
    : null;
  if (problem) { $('error').textContent = problem[0]; problem[1].focus(); return; }
  const target = draft;
  $('save').disabled = true;
  $('save').textContent = 'Saving…';
  try {
    await store.savePin(target);
    if (draft === target) closePanel(false);
    render();
    if (pinEls.get(target.id)?.classList.contains('off')) toast(`Saved ${target.name}. It's hidden by your current filters.`, 'Show it', () => {
      month = 0; view = 'all'; Object.keys(typeOn).forEach((key) => { typeOn[key] = true; }); render();
    });
    else toast(`Saved ${target.name}.`);
  } catch (err) {
    if (draft === target) $('error').textContent = err.message; else toast(err.message);
  } finally { $('save').disabled = uploads > 0; $('save').textContent = 'Save pin'; }
});
$('cancel').addEventListener('click', () => closePanel(true));
$('add').addEventListener('click', () => openPanel(null));
$('delete').addEventListener('click', async () => {
  const pin = pins.find((p) => p.id === draft.id);
  let undo;
  $('delete').disabled = true;
  try { undo = await store.deletePin(pin); } catch (err) { $('error').textContent = err.message; return; } finally { $('delete').disabled = false; }
  closePanel(false);
  render();
  toast(`Deleted ${pin.name}.`, 'Undo', () => undo().catch((err) => toast(err.message)));
});

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (draft) closePanel(true); else hideCard();
});
addEventListener('beforeunload', (e) => { if (draft && JSON.stringify(draft) !== draftStart) e.preventDefault(); });

let toastTimer = 0;
function toast(message, action, run, stay) {
  const el = $('toast');
  el.textContent = message;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action;
    b.onclick = () => { el.hidden = true; run(); };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => { el.hidden = true; }, action ? 9000 : 3000);
}

/* ---------------------------------------------------------------- start */

// Signed out, not allowed, or still checking: show the gate over a plain map.
function showGate(state) {
  if (draft) closePanel(false);
  hideCard();
  $('toast').hidden = true;
  pins = [];
  canEdit = false;
  const words = {
    wait: 'Loading…',
    out: '',
    denied: `${state.email} isn't on the list for this map.`,
    error: "Couldn't load your pins. Check your connection, then reload the page.",
  };
  $('gate-text').textContent = words[state.status];
  $('sign-in').hidden = state.status === 'wait' || state.status === 'error';
  $('sign-in').textContent = state.status === 'denied' ? 'Use another account' : 'Sign in with Google';
  if (!document.body.classList.contains('locked')) { document.body.classList.add('locked'); resize(); }
  render();
}

let offered = false;
function onStore(state) {
  if (state.status !== 'ready') return showGate(state);
  const first = document.body.classList.contains('locked');
  pins = state.pins;
  canEdit = state.canEdit;
  $('account').title = state.email;
  $('add').hidden = !canEdit || Boolean(draft);
  if (first) { document.body.classList.remove('locked'); resize(); }
  render();
  if (cardPin) { // the open card may have changed on another device
    const now = pins.find((p) => p.id === cardPin.id);
    if (now) showCard(now, cardStays); else hideCard();
  }
  if (!pins.length && canEdit && !offered) { offered = true; offerLocalPins(); }
}

// First run on this computer: copy over what was saved here before Firebase.
async function offerLocalPins() {
  const res = await fetch('data/pins.json').catch(() => null);
  if (!res?.ok || !res.headers.get('content-type')?.includes('json')) return;
  const local = await res.json();
  if (!local.length) return;
  toast(`${local.length} pins are saved on this computer.`, 'Copy them here', async () => {
    try {
      for (const pin of local) {
        const images = [];
        for (const name of pin.images) {
          const blob = await (await fetch(`data/images/${name}`)).blob();
          images.push(store.addPhoto(await new Promise((done, no) => {
            const reader = new FileReader();
            reader.onload = () => done(reader.result);
            reader.onerror = no;
            reader.readAsDataURL(blob);
          })));
        }
        await store.savePin({ ...pin, images });
      }
      toast(`Copied ${local.length} pins.`);
    } catch (err) { toast(err.message); }
  }, true);
}

$('sign-in').addEventListener('click', () => {
  store.signIn().catch((err) => { $('gate-text').textContent = err.message; });
});
$('sign-out').addEventListener('click', () => { if (closePanel(true)) store.signOut(); });
$('backup').addEventListener('click', async () => {
  $('backup').disabled = true;
  try {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await store.backup());
    link.download = `travel-map-${new Date().toLocaleDateString('en-CA')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch { toast("Couldn't make the backup. Check your connection and try again."); } finally { $('backup').disabled = false; }
});

// Drops the straight segments along the date line and the pole, which are the
// edge of the data and not a coast.
function splitAtEdge(line) {
  const parts = [[line[0]]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const edge = (Math.abs(a[0]) > 179.99 && Math.abs(b[0]) > 179.99) || (a[1] < -85 && b[1] < -85);
    if (edge) parts.push([b]); else parts.at(-1).push(b);
  }
  return parts.filter((part) => part.length > 1);
}

async function loadWorld() {
  const world = await (await fetch('vendor/countries-50m.json')).json();
  const { features } = topojson.feature(world, world.objects.countries);
  for (const f of features) {
    // The biggest piece stands in for the country when naming or finding it.
    f.main = f.geometry.type === 'MultiPolygon'
      ? f.geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates })).reduce((a, b) => (d3.geoArea(b) > d3.geoArea(a) ? b : a))
      : f.geometry;
  }
  features.mesh = topojson.mesh(world, world.objects.countries);
  features.mesh.coordinates = features.mesh.coordinates.flatMap(splitAtEdge);
  countries = features;
}

resize();
new ResizeObserver(() => { resize(); renderPins(); }).observe(mapEl);
document.fonts.ready.then(() => { for (const el of pinEls.values()) el.size = null; for (const c of countries) c.textWidth = 0; schedule(); });
showGate({ status: 'wait' });
store.watch(onStore);
await loadWorld().catch(() => toast("Couldn't load the map. Reload the page to try again."));
resize();
render();
