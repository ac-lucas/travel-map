/* global d3, topojson */
// The parts of the map that appear as you zoom in: lakes, state and province
// lines, finer coastlines, and the names of states and cities. The bigger files
// are only fetched once you zoom far enough to need them.

const STATES_AT = 1.8; // state lines start to show
const NAMES_AT = 3.2; // state names replace the country's name
const COAST_AT = 5; // finer coastlines
const CITIES_AT = 6;
const SPLIT_COUNTRIES = new Set(['840', '124', '036', '076']); // US, Canada, Australia, Brazil

// Drops the straight segments along the date line and the pole, which are the
// edge of the data and not a coast.
export function splitAtEdge(line) {
  const parts = [[line[0]]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const edge = (Math.abs(a[0]) > 179.99 && Math.abs(b[0]) > 179.99) || (a[1] < -85 && b[1] < -85);
    if (edge) parts.push([b]); else parts.at(-1).push(b);
  }
  return parts.filter((part) => part.length > 1);
}

// A shape that knows where it is, so anything off screen can be skipped.
// Its path is only built the first time it comes into view.
function piece(rings, closed) {
  let w = 180, e = -180, s = 90, n = -90;
  for (const [x, y] of rings[0]) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  // Russia, Fiji and Antarctica cross the date line, which needs d3's help.
  const wraps = rings.some((ring) => ring.some((point, i) => i && Math.abs(point[0] - ring[i - 1][0]) > 180));
  if (wraps) { w = -180; e = 180; }
  return { rings, closed, wraps, bounds: [w, Math.max(s, -85), e, Math.min(n, 85)], box: null, path: null };
}

export function createDetail({ projection, redraw }) {
  let lakes = [], lines = [], regions = [], land = null, coast = null, cities = null;
  const files = {};

  // Fetches a file once. If it fails, the plain map stays and it tries again later.
  function load(name, use) {
    if (files[name]) return;
    files[name] = fetch(`vendor/${name}.json`)
      .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
      .then((data) => { use(data); redraw(); })
      .catch(() => { setTimeout(() => { delete files[name]; }, 10_000); });
  }
  const loadRegions = () => load('regions', (data) => {
    lakes = data.lakes.map((rings) => piece(rings, true));
    lines = data.lines.map((line) => piece([line], false));
    regions = data.regions.map(([name, short, lon, lat, degrees]) => ({ name, short, lon, lat, degrees }))
      .sort((a, b) => b.degrees - a.degrees); // bigger ones get first pick of the space
  });
  const loadCoast = () => load('countries-10m', (world) => {
    const { features } = topojson.feature(world, world.objects.countries);
    coast = topojson.mesh(world, world.objects.countries).coordinates.flatMap(splitAtEdge).map((line) => piece([line], false));
    land = features.flatMap(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)).map((rings) => piece(rings, true));
  });
  const loadCities = () => load('cities', (rows) => {
    cities = rows.map(([name, , lon, lat]) => ({ name, lon, lat }));
  });

  // Call when the map's size, and so its projection, has changed.
  function reset() {
    for (const p of [...lakes, ...lines, ...(land ?? []), ...(coast ?? [])]) { p.box = null; p.path = null; }
    for (const item of [...regions, ...(cities ?? [])]) item.at = null;
  }

  function each(pieces, view, draw) {
    for (const p of pieces) {
      p.box ??= [...projection([p.bounds[0], p.bounds[3]]), ...projection([p.bounds[2], p.bounds[1]])];
      const [x0, y0, x1, y1] = p.box;
      if (x1 < view[0] || x0 > view[2] || y1 < view[1] || y0 > view[3]) continue;
      if (!p.path) {
        p.path = new Path2D();
        if (p.wraps) d3.geoPath(projection, p.path)(p.closed ? { type: 'Polygon', coordinates: p.rings } : { type: 'LineString', coordinates: p.rings[0] });
        else for (const ring of p.rings) {
          ring.forEach((point, i) => { const [x, y] = projection(point); if (i) p.path.lineTo(x, y); else p.path.moveTo(x, y); });
          if (p.closed) p.path.closePath();
        }
      }
      draw(p.path);
    }
  }

  // Draws in the map's own units; `view` is the visible part of it.
  function drawShapes(ctx, view, k, shapes, colors) {
    const fine = land && k >= COAST_AT;
    ctx.fillStyle = colors.land;
    if (fine) each(land, view, (path) => ctx.fill(path, 'evenodd')); else ctx.fill(shapes.land);

    ctx.fillStyle = colors.sea;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 0.6 / k;
    each(lakes, view, (path) => { ctx.fill(path, 'evenodd'); ctx.stroke(path); });

    if (k > STATES_AT) {
      ctx.globalAlpha = Math.min(1, (k - STATES_AT) / 0.8);
      ctx.strokeStyle = colors.state;
      ctx.lineWidth = 0.9 / k;
      each(lines, view, (path) => ctx.stroke(path));
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = k > STATES_AT ? colors.country : colors.border;
    ctx.lineWidth = (k > STATES_AT ? 1.1 : 0.8) / k; // countries stay stronger than states
    if (fine) each(coast, view, (path) => ctx.stroke(path)); else ctx.stroke(shapes.borders);
  }

  // Names go in order of importance, wherever nothing else is in the way.
  // `taken` starts with the pins, so the map never writes over them.
  function drawNames(ctx, t, size, countries, taken) {
    const k = t.k;
    const hits = (r) => taken.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
    const measure = (item, key, text) => (item[key] ||= ctx.measureText(text).width);
    const visible = ([x, y]) => x > -60 && y > size.top && x < size.width + 60 && y < size.height + 20;
    const centred = (text, w, [x, y]) => {
      const r = [x - w / 2 - 3, y - 12, x + w / 2 + 3, y + 5];
      if (hits(r)) return false;
      taken.push(r);
      ctx.fillText(text, x, y);
      return true;
    };
    const named = regions.length > 0 && k >= NAMES_AT;

    ctx.textAlign = 'center';
    ctx.fillStyle = '#5f7c8c';
    ctx.font = '600 13px Overpass, system-ui, sans-serif';
    for (const c of countries) {
      if (named && SPLIT_COUNTRIES.has(c.id)) continue;
      const at = t.apply(c.at);
      if (visible(at) && c.span * k > measure(c, 'textWidth', c.properties.name) * 1.3) centred(c.properties.name, c.textWidth, at);
    }
    if (named) {
      const degree = (projection([1, 0])[0] - projection([0, 0])[0]) * k;
      for (const r of regions) {
        r.at ??= projection([r.lon, r.lat]);
        const at = t.apply(r.at);
        if (!visible(at)) continue;
        const room = r.degrees * degree;
        if (room > measure(r, 'textWidth', r.name) * 1.1 && centred(r.name, r.textWidth, at)) continue;
        if (room > measure(r, 'shortWidth', r.short) * 1.1) centred(r.short, r.shortWidth, at);
      }
    }
    if (!cities || k < CITIES_AT) return;
    ctx.textAlign = 'left';
    ctx.font = '500 12.5px Overpass, system-ui, sans-serif';
    ctx.fillStyle = '#3d5a69';
    const most = Math.min(cities.length, 50 * k * k); // biggest cities first, smaller ones further in
    const limit = Math.round((size.width * size.height) / 16_000);
    for (let i = 0, shown = 0; i < most && shown < limit; i++) {
      const c = cities[i];
      c.at ??= projection([c.lon, c.lat]);
      const x = c.at[0] * k + t.x, y = c.at[1] * k + t.y;
      if (x < 0 || x > size.width || y < size.top || y > size.height) continue;
      const r = [x - 4, y - 8, x + 9 + measure(c, 'textWidth', c.name), y + 7];
      if (hits(r)) continue;
      taken.push(r);
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, 7);
      ctx.fill();
      ctx.fillText(c.name, x + 6, y + 4);
      shown++;
    }
  }

  return {
    reset, drawShapes, drawNames,
    need(k) { loadRegions(); if (k >= COAST_AT - 1) loadCoast(); if (k >= CITIES_AT - 1) loadCities(); },
    remeasure() { for (const item of [...regions, ...(cities ?? [])]) { item.textWidth = 0; item.shortWidth = 0; } },
  };
}
