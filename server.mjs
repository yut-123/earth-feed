// earth-feed relay: one normalised, attributed ship feed for the dev team.
// Upstream: Open Waters AIS (https://openwaters.io/ais/) - anonymous tier, no key.
// Nothing here holds a secret. Set UA to your own app/version/contact.
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import { decodeTile } from './mvt.mjs';

const PORT = +(process.env.PORT || 8081);
const UA = process.env.UA || 'greenpoint-earth/0.1 (dev@greenpoint)';
const UP = 'https://ais.openwaters.io';
const KEY = process.env.OPENWATERS_KEY || '';
const WORLD_ZOOM = +(process.env.WORLD_ZOOM || 3);
const WORLD_REFRESH_MS = +(process.env.WORLD_REFRESH_MS || 60_000);
const ARCHIVE = process.env.ARCHIVE_DIR || '';
const KEEP_MS = 30 * 60_000;
const ATTRIBUTION = {
  openwaters: 'Open Waters AIS (https://openwaters.io/ais/)',
  aishub: 'AISHub (https://www.aishub.net)',
  portwatch: 'IMF PortWatch (https://portwatch.imf.org)',
  terms: 'https://openwaters.io/ais/faq/license/',
};

if (!process.env.UA) console.warn('! set UA to "app/version (you@example.org)" before pointing others at this');

const vessels = new Map();          // mmsi -> record
const regions = [];                 // active live boxes
let penaltyUntil = 0;   // upstream 429 gate: no request is sent before this timestamp
let stats = { tileFetches: 0, tileErrors: 0, lastWorld: 0, worldCount: 0, liveEvents: 0, liveUp: false };

function authHeaders() {
  const h = { 'User-Agent': UA, Accept: 'application/vnd.mapbox-vector-tile, application/json' };
  if (KEY) h.Authorization = 'Bearer ' + KEY;
  return h;
}

function record(props, lon, lat, via) {
  const mmsi = Number(props.mmsi);
  if (!mmsi) return null;
  const prev = vessels.get(mmsi);
  const rec = {
    mmsi,
    kind: props.kind || 'vessel',
    name: props.name || prev?.name || null,
    callsign: props.callsign || prev?.callsign || null,
    imo: props.imo ?? prev?.imo ?? null,
    flag: props.flag || prev?.flag || null,
    type: props.type ?? prev?.type ?? null,
    class: props.class || prev?.class || null,
    length: props.length ?? prev?.length ?? null,
    beam: props.beam ?? prev?.beam ?? null,
    draught: props.draught ?? prev?.draught ?? null,
    destination: props.destination || prev?.destination || null,
    sog: props.sog ?? props.speed ?? null,
    cog: props.cog ?? null,
    heading: props.heading ?? null,
    lat, lon,
    age_s: props.age_s ?? 0,
    source: props.source || prev?.source || null,
    station: props.station || prev?.station || null,
    seen: Date.now(),
    via,
  };
  vessels.set(mmsi, rec);
  if (ARCHIVE) archive(rec);
  return rec;
}

// ---- world snapshot from vector tiles (whole planet, no area cap) ----
function markPenalty(res, body) {
  const ra = Number(res?.headers?.get('retry-after'));
  let ms = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000;
  const m = /retry in (\d+)\s*s/i.exec(body || '');
  if (m) ms = Math.max(ms, Number(m[1]) * 1000);
  penaltyUntil = Math.max(penaltyUntil, Date.now() + ms);
  console.log('upstream 429, pausing requests for', Math.round(ms / 1000), 's');
}

async function worldPass() {
  if (Date.now() < penaltyUntil) return;
  const n = 2 ** WORLD_ZOOM;
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      try {
        const r = await fetch(`${UP}/v1/vessels/tiles/${WORLD_ZOOM}/${x}/${y}?kind=vessel&max_age=30m`, { headers: authHeaders() });
        stats.tileFetches++;
        if (r.status === 429) { stats.tileErrors++; markPenalty(r, await r.text()); return; }
        if (r.status !== 200) { stats.tileErrors++; continue; }
        const raw = Buffer.from(await r.arrayBuffer());
        for (const f of decodeTile(raw, WORLD_ZOOM, x, y)) {
          const age = Number(f.props.age_s ?? 0);
          if (age > KEEP_MS / 1000) continue;
          record(f.props, f.lon, f.lat, 'world');
        }
      } catch { stats.tileErrors++; }
      await sleep(90);
    }
  }
  stats.lastWorld = Date.now();
  stats.worldCount = vessels.size;
}

// ---- live stream for a region (<=100 sq degrees per connection) ----
function openLive(box, label) {
  const region = { box, label, up: false, events: 0 };
  regions.push(region);
  setTimeout(() => connect(region), 1500 + Math.random() * 3000);
  return region;
}

function connect(region) {
  const ws = new WebSocket('wss://ais.openwaters.io/v1/stream');
  region.ws = ws;
  const box = region.box, label = region.label;
  ws.addEventListener('error', () => markPenalty(null, ''));
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'subscribe', bbox: [box] }));
    region.up = true; stats.liveUp = true; region.delay = 5000;
  });
  ws.addEventListener('message', (e) => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.type === 'error') { console.warn('stream error', label, ev.error); return; }
    if (ev.type !== 'event') return;
    const lat = ev.lat ?? ev.Message?.PositionReport?.Latitude;
    const lon = ev.lon ?? ev.Message?.PositionReport?.Longitude;
    if (lat == null || lon == null) return;
    const p = ev.Message?.PositionReport || {};
    record(
      {
        mmsi: ev.mmsi ?? ev.MetaData?.MMSI,
        name: ev.MetaData?.ShipName?.trim(),
        class: ev.class,
        type: p.ShipType ?? ev.ship_type,
        sog: p.Sog, cog: p.Cog, heading: p.TrueHeading,
        age_s: 0, source: ev.source, kind: 'vessel',
      },
      lon, lat, 'live'
    );
    region.events++; stats.liveEvents++;
    emit(region, ev);
  });
  region.delay ??= 5000;
  const retry = () => {
    const gate = Math.max(0, penaltyUntil - Date.now());
    if (region.ws && region.ws.readyState <= 1) return;
    region.up = false;
    setTimeout(() => { region.ws = null; connect(region); }, Math.max(gate, region.delay));
    region.delay = Math.min(60000, region.delay * 2);
  };
  ws.addEventListener('close', retry);
  ws.addEventListener('error', () => { try { ws.close(); } catch {} });
  return region;
}

// SSE subscribers
const subscribers = new Set();
function emit(region, ev) {
  for (const s of subscribers) {
    if (s.region !== region && s.bbox) {
      const [a, b, c, d] = s.bbox;
      if (!(ev.lat >= a && ev.lat <= c && ev.lon >= b && ev.lon <= d)) continue;
    }
    s.send(ev);
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ---- archive ----
let archBuf = [], archKey = null;
async function archive(rec) {
  if (!ARCHIVE) return;
  const key = new Date().toISOString().slice(0, 13);
  archBuf.push(JSON.stringify(rec));
  if (archKey && archKey !== key) await flushArchive();
  archKey = key;
}
async function flushArchive() {
  if (!ARCHIVE || !archBuf.length) return;
  const dir = path.join(ARCHIVE, archKey.slice(0, 10));
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(path.join(dir, archKey + '.ndjson.gz'), zlib.gzipSync(archBuf.join('\n') + '\n'));
  archBuf = [];
}

// ---- query helpers ----
function parseBox(q) {
  if (!q) return null;
  const p = q.split(',').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) return null;
  return p; // minLat,minLon,maxLat,maxLon
}
function select({ bbox, maxage = 1800, limit = 5000, kind = 'vessel', cls, type }) {
  const out = [];
  for (const v of vessels.values()) {
    if (kind && v.kind !== kind) continue;
    if (cls && v.class !== cls) continue;
    if (type && !String(v.type ?? '').startsWith(type)) continue;
    if (Date.now() - v.seen > maxage * 1000) continue;
    if (bbox && !(v.lat >= bbox[0] && v.lat <= bbox[2] && v.lon >= bbox[1] && v.lon <= bbox[3])) continue;
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}
function geoJson(list) {
  return {
    type: 'FeatureCollection',
    attribution: [ATTRIBUTION.openwaters, ATTRIBUTION.aishub],
    license: ATTRIBUTION.terms,
    generated: new Date().toISOString(),
    features: list.map((v) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
      properties: {
        mmsi: v.mmsi, name: v.name, flag: v.flag, type: v.type, class: v.class,
        length: v.length, beam: v.beam, sog: v.sog, cog: v.cog, heading: v.heading,
        destination: v.destination, age_s: Math.round((Date.now() - v.seen) / 1000) + (v.age_s || 0),
        source: v.source, station: v.station, kind: v.kind,
      },
    })),
  };
}

// IMF PortWatch chokepoints: 28 straits, free ArcGIS REST, cached 1h
const CHOKEPOINTS = {
  chokepoint6: 'Strait of Hormuz', chokepoint4: 'Bab el-Mandeb Strait', chokepoint1: 'Suez Canal',
  chokepoint2: 'Panama Canal', chokepoint5: 'Malacca Strait', chokepoint7: 'Cape of Good Hope',
  chokepoint11: 'Taiwan Strait', chokepoint12: 'Korea Strait', chokepoint3: 'Bosporus Strait',
  chokepoint8: 'Gibraltar Strait', chokepoint9: 'Dover Strait', chokepoint15: 'Lombok Strait',
  chokepoint19: 'Sunda Strait', chokepoint21: 'Magellan Strait', chokepoint22: 'Yucatan Channel',
  chokepoint23: 'Windward Passage', chokepoint24: 'Mona Passage', chokepoint26: 'Bering Strait',
};
let cpCache = { at: 0, data: null };
async function chokepoints() {
  // 30 rows per chokepoint is ~30 request units: a batched 1200-row call blows the 6000 units/min quota.
  const fresh = Date.now() - cpCache.at < (cpCache.good ? 3600_000 : 300_000);
  if (fresh && cpCache.data) return cpCache.data;
  const byId = new Map();
  const q = (id) => `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?where=portid%3D%27${id}%27&outFields=date,n_total,n_tanker&orderByFields=date%20DESC&resultRecordCount=30&f=json`;
  for (const id of Object.keys(CHOKEPOINTS)) {
    try {
      let r = await fetch(q(id), { headers: { 'User-Agent': UA } });
      if (r.status === 429) { await sleep(30000); r = await fetch(q(id), { headers: { 'User-Agent': UA } }); }
      const j = await r.json();
      const rows = (j?.features || []).map((f) => f.attributes).filter((a) => a && a.date);
      if (rows.length) byId.set(id, rows);
    } catch (e) { console.log('chokepoint fail', id, e.message); }
    await sleep(400);
  }
  const out = Object.entries(CHOKEPOINTS).map(([id, name]) => {
    const list = byId.get(id) || [];
    const mean = (arr, k) => (arr.length ? +(arr.reduce((s, x) => s + (x[k] || 0), 0) / arr.length).toFixed(2) : null);
    return { id, name, avg7d: mean(list.slice(0, 7), 'n_total'), avg30d: mean(list.slice(0, 30), 'n_total'), tankers7d: mean(list.slice(0, 7), 'n_tanker'), last: list[0]?.date || null, days: list.length };
  });
  cpCache = { at: Date.now(), good: out.filter((r) => r.days >= 5).length >= 10, data: { attribution: ATTRIBUTION.portwatch, generated: new Date().toISOString(), chokepoints: out } };
  return cpCache.data;
}

// ---- http ----
function json(res, code, body) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'x-feed-source': 'openwaters' });
  res.end(s);
}

const tileCache = new Map();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/earth.html') { const f = await fs.readFile(new URL('./earth.html', import.meta.url)); res.writeHead(200, {'content-type':'text/html; charset=utf-8'}); return res.end(f); }
    if (p === '/openapi.yaml') { const f = await fs.readFile(new URL('./openapi.yaml', import.meta.url)); res.writeHead(200, {'content-type':'application/yaml; charset=utf-8'}); return res.end(f); }
    if (p === '/') { res.writeHead(302, { location: '/earth.html' }); return res.end(); }
    if (p === '/health') return json(res, 200, { ok: true, live: stats.liveUp, world: { last: stats.lastWorld, vessels: vessels.size, zoom: WORLD_ZOOM }, regions: regions.map((r) => ({ label: r.label, up: r.up, events: r.events })) });
    if (p === '/v1/meta') return json(res, 200, {
      feed: 'greenpoint earth-feed',
      upstream: ATTRIBUTION,
      tiers: 'Open Waters AIS anonymous tier: 2 streams, 100 sq deg per box, 20 msg/s. Add OPENWATERS_KEY for 400 sq deg / 50 msg/s.',
      limits: { world_refresh_ms: WORLD_REFRESH_MS, world_zoom: WORLD_ZOOM, max_snapshot: 5000, sse: 'filters by bbox, no cap' },
      counts: { vessels_buffered: vessels.size, live_events: stats.liveEvents, tile_errors: stats.tileErrors },
      region_boxes: regions.map((r) => r.box),
    });
    if (p === '/v1/vessels') return json(res, 200, geoJson(select({
      bbox: parseBox(url.searchParams.get('bbox')),
      limit: Math.min(5000, +(url.searchParams.get('limit') || 2000)),
      maxage: +(url.searchParams.get('maxage') || 1800),
      cls: url.searchParams.get('class') || undefined,
      type: url.searchParams.get('type') || undefined,
    })));
    if (p === '/v1/world.geojson') return json(res, 200, geoJson(select({ limit: 20000, maxage: 1800 })));
    if (p === '/v1/chokepoints') return json(res, 200, await chokepoints());
    if (p === '/v1/stream') {
      const bbox = parseBox(url.searchParams.get('bbox'));
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'access-control-allow-origin': '*' });
      res.write(`event: hello\ndata: ${JSON.stringify({ attribution: ATTRIBUTION, bbox })}\n\n`);
      const sub = { send: (ev) => res.write(`event: position\ndata: ${JSON.stringify(ev)}\n\n`) };
      if (bbox) sub.bbox = bbox;
      else { sub.region = regions[regions.length - 1]; if (!sub.region) delete sub.region; }
      subscribers.add(sub);
      const ka = setInterval(() => res.write(': keepalive\n\n'), 15000);
      req.on('close', () => { clearInterval(ka); subscribers.delete(sub); });
      return;
    }
    if (p === '/v1/tiles.json') {
      const r = await fetch(`${UP}/v1/vessels/tiles.json`, { headers: authHeaders() });
      const t = await r.json();
      t.tiles = [`http://127.0.0.1:${PORT}/v1/tiles/{z}/{x}/{y}`];
      return json(res, 200, t);
    }
    const m = p.match(/^\/v1\/tiles\/(\d+)\/(\d+)\/(\d+)$/);
    if (m) {
      const key = m[0];
      const hit = tileCache.get(key);
      if (hit && Date.now() - hit.at < 25_000) { res.writeHead(200, hit.headers); return res.end(hit.body); }
      const r = await fetch(`${UP}${p}?${url.searchParams}`, { headers: authHeaders() });
      if (r.status === 429) markPenalty(r, '');
      const body = Buffer.from(await r.arrayBuffer());
      const headers = { 'content-type': r.headers.get('content-type') || 'application/vnd.mapbox-vector-tile', 'access-control-allow-origin': '*' };
      if (r.status === 200) tileCache.set(key, { at: Date.now(), body, headers });
      res.writeHead(r.status, headers);
      return res.end(body);
    }
    json(res, 404, { error: 'no such endpoint', see: '/v1/meta' });
  } catch (e) {
    json(res, 500, { error: String(e.message || e) });
  }
});

// ---- boot ----
const boxes = (process.env.REGIONS ?? 'hormuz:24.6,54.4,27.2,58.0;singapore:1.0,103.4,1.6,104.3')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
for (const b of boxes) {
  const [label, coords] = b.split(':');
  const [a, bb, c, d] = coords.split(',').map(Number);
  const area = (c - a) * (d - bb);
  const region = openLive([a, bb, c, d], label);
  if (area > 100) console.warn('! area over anonymous cap', label, area.toFixed(0));
  console.log('live region', label, area.toFixed(1), 'sq deg');
}

setInterval(worldPass, WORLD_REFRESH_MS);
worldPass();
setInterval(() => { const cut = Date.now() - KEEP_MS; for (const [k, v] of vessels) if (v.seen < cut) vessels.delete(k); }, 60_000);
setInterval(flushArchive, 60_000);

server.listen(PORT, () => console.log(`feed on http://127.0.0.1:${PORT}  (world zoom ${WORLD_ZOOM}, ${(WORLD_REFRESH_MS / 1000) | 0}s)`));

// keep the process honest on shutdown
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await flushArchive(); process.exit(0); });
