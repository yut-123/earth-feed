// Minimal Mapbox Vector Tile reader for the Open Waters vessel tiles.
// Only what we need: point features with their tags, in WGS84.
import zlib from 'node:zlib';

function readVarint(buf, pos) {
  let result = 0, shift = 0, byte;
  do { byte = buf[pos++]; result += (byte & 0x7f) * 2 ** shift; shift += 7; } while (byte & 0x80);
  return [result, pos];
}

function readMessage(buf, pos, end, handlers) {
  while (pos < end) {
    let key; [key, pos] = readVarint(buf, pos);
    const field = key >> 3, wire = key & 7;
    if (wire === 0) { let v; [v, pos] = readVarint(buf, pos); handlers[field]?.(v, null); }
    else if (wire === 2) {
      let len; [len, pos] = readVarint(buf, pos);
      handlers[field]?.(null, buf.subarray(pos, pos + len)); pos += len;
    } else if (wire === 5) { handlers[field]?.(null, buf.subarray(pos, pos + 4)); pos += 4; }
    else if (wire === 1) { handlers[field]?.(null, buf.subarray(pos, pos + 8)); pos += 8; }
    else throw new Error('wire ' + wire);
  }
}

function zigzag(n) { return (n >> 1) ^ -(n & 1); }

function valueOf(buf) {
  let out = null;
  readMessage(buf, 0, buf.length, {
    1: (v, b) => { out = b.toString('utf8'); },
    2: (v, b) => { out = b.readFloatLE(0); },
    3: (v, b) => { out = b.readDoubleLE(0); },
    4: (v) => { out = v | 0; },
    5: (v) => { out = v; },
    6: (v) => { out = zigzag(v); },
    7: (v) => { out = v ? 1 : 0; },
  });
  return out;
}


function pointsFrom(geom, extent) {
  const out = [];
  let i = 0, x = 0, y = 0;
  while (i < geom.length) {
    let cmd; [cmd, i] = readVarint(geom, i);
    const id = cmd & 7, count = cmd >> 3;
    if (id === 1 || id === 2) {
      for (let k = 0; k < count; k++) {
        let dx, dy;
        [dx, i] = readVarint(geom, i); [dy, i] = readVarint(geom, i);
        x += zigzag(dx); y += zigzag(dy);
        if (id === 1) out.push([x / extent, y / extent]);
      }
    } else if (id === 7) { continue; }
  }
  return out;
}

export function decodeTile(raw, z, x, y) {
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw;
  const out = [];
  readMessage(buf, 0, buf.length, {
    3: (v, layerBuf) => {
      let extent = 4096;
      const features = [], keys = [], values = [];
      readMessage(layerBuf, 0, layerBuf.length, {
        3: (v, b) => { keys.push(b.toString('utf8')); },
        4: (v, b) => { values.push(valueOf(b)); },
        5: (v) => { extent = v; },
        2: (v, featBuf) => {
          const f = { tags: [], geom: null };
          const tags = [];
          readMessage(featBuf, 0, featBuf.length, {
            2: (vv, b) => { let i2 = 0, t; while (i2 < b.length) { [t, i2] = readVarint(b, i2); tags.push(t); } },
            4: (vv, g) => { f.geom = g; },
          });
          f.tags = tags;
          features.push(f);
        },
        // field 2 is features, 1 keys, 3 values: order above keeps them apart by field number
      });
      for (const f of features) {
        const pairs = [];
        for (let i = 0; i + 1 < f.tags.length; i += 2) pairs.push([keys[f.tags[i]], values[f.tags[i + 1]]]);
        f.tags = pairs;
        if (!f.geom) continue;
        const pts = pointsFrom(f.geom, extent ?? 4096);
        if (!pts.length) continue;
        const [fx, fy] = pts[0];
        const lon = ((x + fx) / 2 ** z) * 360 - 180;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * ((y + fy) / 2 ** z)))) * 180) / Math.PI;
        out.push({ lon, lat, props: Object.fromEntries(f.tags) });
      }
    },
  });
  return out;
}
