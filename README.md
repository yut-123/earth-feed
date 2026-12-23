# earth-feed

One normalised, attributed ship feed for the whole planet. Built so several devs and their AI agents can point at
the same well-behaved stream instead of each hammering a commercial site.

- Upstream: **Open Waters AIS** (openwaters.io), anonymous tier, no API key in this repo
- Second layer: **IMF PortWatch** chokepoint transit counts, free ArcGIS REST
- Output: GeoJSON snapshots, an SSE stream, a vector-tile proxy, and an NDJSON archive
- Every payload carries `attribution` and `license`; `/v1/meta` publishes the limits we self-enforce

Not sure what any of this means? Read `PLAIN-ENGLISH.md` first.

## Quick start

Needs Node 22 or newer (global `fetch` and `WebSocket`).

```
git clone https://github.com/yut-123/earth-feed && cd earth-feed
UA='your-app/1.0 (you@example.org)' node server.mjs
```

Then open `http://127.0.0.1:8081/earth.html`. On macOS `START-HERE.command` does the same with one double-click,
`./run.sh` works on macOS and Linux.

Set `UA` to your own app name and contact before sharing an instance: the upstream policy requires it, and it is
how the provider sees who is asking.

## Endpoints

| Method | Path | What |
|---|---|---|
| GET | `/health` | Upstream stream state, buffer size, last world pass |
| GET | `/v1/meta` | Attribution, license link, our limits, live boxes, counters |
| GET | `/v1/world.geojson` | Whole-planet snapshot, ships heard in the last 30 min |
| GET | `/v1/vessels?bbox=minLat,minLon,maxLat,maxLon&class=A&type=8&maxage=900&limit=5000` | Filtered GeoJSON |
| GET | `/v1/stream?bbox=...` | SSE, `event: position`, one JSON event per AIS report |
| GET | `/v1/chokepoints` | 28 chokepoint 7d/30d transit averages (PortWatch, cached 1h) |
| GET | `/v1/tiles.json`, `/v1/tiles/{z}/{x}/{y}` | MapLibre/Mapbox-ready vessel vector tiles, cached 25s |
| GET | `/earth.html` | Demo globe: world snapshot, chokepoints, hover cards |
| GET | `/openapi.yaml` | Machine-readable contract, for generated clients |

`/v1/stream` without `bbox` follows the configured live boxes. SSE keeps one upstream connection open, so n browser
tabs cost one upstream stream instead of n. Attach one `EventSource` per UI, not per widget.

## Configuration

| Env | Default | Meaning |
|---|---|---|
| `PORT` | 8081 | HTTP port |
| `UA` | earth-feed/0.1 | User-Agent sent upstream, put your contact in it |
| `WORLD_ZOOM` | 3 | Tile zoom for the world pass. 3 = 64 tiles, 4 = 256 tiles per pass |
| `WORLD_REFRESH_MS` | 60000 | World pass interval |
| `REGIONS` | `hormuz:24.6,54.4,27.2,58.0;singapore:1.0,103.4,1.6,104.3` | Live boxes, `name:minLat,minLon,maxLat,maxLon`, `;` separated. Empty string = no live streams |
| `OPENWATERS_KEY` | – | Personal token, lifts boxes to 400 sq deg and 50 msg/s |
| `ARCHIVE_DIR` | – | Write hourly `*.ndjson.gz` snapshots here (do this, history is yours) |

## What the free tier allows, and how the relay respects it

Anonymous Open Waters limits: 2 concurrent streams per address, 100 sq deg per subscription, 20 msg/s per stream,
10 connects/min, 600 tile requests/min, 120 HTTP requests/min.

- One process, two boxes, two sockets. Nothing opens a connection per client.
- World pass uses vector tiles (no area cap) instead of shuffling 20 sq-degree bbox queries.
- Tiles cached 25s, chokepoints cached 1h, both reused from memory.
- Reconnects are exponential (5s to 60s) and reuse the same region, so a refused connection does not storm.
- `kind=vessel` and `max_age=30m` on every tile call: no beacons, no week-old ghosts.

**One relay per machine.** Every extra copy spends the same per-address allowance. Running several copies at once
earns layered penalties: refusal, then a 30-minute block, then 6 hours, each address-wide and surviving a restart.
The relay keeps a global `penaltyUntil` gate: on 429 it parses `Retry-After` (or the body's "retry in N s") and
sends nothing until that expires, stream retries included. So: one process, and let the gate do its job.

Scaling path, in order: one RTL-SDR feeding AIS Commons or Open Waters (free contributor tier, commercial use
allowed within tier) -> their personal token (400 sq deg, 50 msg/s) -> their paid Region/World plan ($14+/mo) when
the product earns. Details and license text in `LICENSE-AND-ATTRIBUTION.md`.

## Archive format

`data/YYYY-MM-DD/YYYY-MM-DDTHH.ndjson.gz`, one JSON object per line:

```
{"mmsi":256123456,"kind":"vessel","name":"EXAMPLE","flag":"MT","type":80,"class":"A","length":183,
 "lat":35.9,"lon":14.5,"sog":12.4,"cog":98,"heading":97,"destination":"PIRAEUS",
 "age_s":0,"source":"aishub","station":"station:ed25519:...","seen":1798027000000,"via":"live"}
```

Keep the `source` and `station` fields. They are the per-source credit, and they tell you later where a record
came from.

## Notes for the agents building on this

- Hero numbers come with their window: `avg7d` next to `avg30d`, never a single day alone.
- `age_s` is seconds since the last report. Fade anything older than 6h to a faint grey, drop it at 30h.
- Ship type comes from the ITU code: 70-79 cargo, 80-89 tanker, 60-69 passenger, 30 fishing, 31-32 tug.
- Coverage is terrestrial: dense near coasts, empty mid-ocean. Do not present gaps as "no traffic".
- It is not for navigation, and AIS can be switched off, spoofed or jammed. Near Hormuz it often is.

House rules for coding agents live in `AGENTS.md`. Licenses and attribution: `LICENSE-AND-ATTRIBUTION.md`.
