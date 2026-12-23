# AGENTS.md

Rules for coding agents working on top of this relay. Follow them so the upstream keeps answering.

## Talk to the relay, never to the upstream

- Base URL `http://127.0.0.1:8081` (or whatever `PORT` the relay runs on). Read `/v1/meta` first.
- Do **not** call `ais.openwaters.io` directly from app code, and never from a browser: the upstream forbids
  browser WebSocket connections and you would spend the anonymous slot a second time.
- Machine-readable contract: `openapi.yaml`. TileJSON for maps: `/v1/tiles.json`.

## Pull, do not poll

- Live: one `EventSource` to `/v1/stream?bbox=...`. One per UI, not one per widget.
- Snapshot: `/v1/world.geojson` every 30-60s is enough. Shorter adds nothing, the world pass itself is once a minute.
- History: read the archive (`data/YYYY-MM-DD/*.ndjson.gz`), do not page upstream for old positions.

## Keep the evidence with the data

- Show the `attribution` array somewhere permanent in the UI plus "Not for navigation".
- Keep `source` and `station` fields on stored records. They are the per-source credit.
- Any single-day figure gets a window next to it (`avg7d`, `avg30d`). A quiet day is not a collapse.
- `age_s` above 6h → render faint. Above 30h → drop.

## Do not break the quota

- Do not raise `WORLD_ZOOM` above 4 without dropping `WORLD_REFRESH_MS`; the tile limit is 600/min.
- PortWatch allows ~6000 request units/min; one chokepoint query of 30 rows is ~30 units. Never request a whole
  layer at once (a 1200-row call is ~6000 units and 429s immediately).
- Stream limits are per address: 2 sockets, 100 sq deg per box, 20 msg/s. If you need more, set
  `OPENWATERS_KEY` (free personal token: 400 sq deg, 50 msg/s) rather than opening more processes.
- On 429, back off 30-60s. Do not retry in a loop. Repeated refusals stack: three strikes earn a 30-minute
  address-wide block where *every* request 429s, restarts included. The relay gates on `penaltyUntil`, so one
  process is enough.
- Run exactly one relay process per machine. Two copies halve each other's quota and both look broken.

## Coverage honesty

- Terrestrial AIS: dense near coasts, blank mid-ocean. Never claim "no ships here" from a gap.
- AIS is switched off, spoofed or jammed near Hormuz and in the Gulf. Say "reported", not "confirmed".
- Ship type is the ITU code: 70-79 cargo, 80-89 tanker, 60-69 passenger, 30 fishing, 31-32 tug, 52 tug.
