# Licenses, attribution and why this is not "illegal scraping"

Read this before shipping anything public. The feed re-serves data from sources with *different* terms; the relay
carries the per-record `source` field so each one keeps its credit.

## Rules the relay already follows

1. **Identifies itself.** Every upstream call sends `UA="<app>/<version> (<contact>)"`, which the Open Waters
   user-agent policy requires.
2. **One connection per purpose.** Two live boxes in one process, never a socket per browser tab.
3. **Caches.** Tiles 25s, chokepoints 1h, world pass 60s. No request loops.
4. **Backs off.** Stream reconnects go 5s -> 60s; HTTP 429 on PortWatch retries after 30s.
5. **Filters server-side.** `kind=vessel`, `max_age=30m`, so we pull less than offered.
6. **Keeps attribution in the payload.** `attribution` + `license` in every GeoJSON, `source` on every record.
7. **Never touches the commercial sites.** Nothing here scrapes MarineTraffic, VesselFinder or Kpler HTML.

## Source by source

| Source | Terms | What we may do | What we must do |
|---|---|---|---|
| Open Waters AIS, anonymous | Free for **non-commercial** use; per-source licenses, aggregate not relicensed | Read the stream and tiles, display, cache, derive | Credit Open Waters AIS, keep the source field |
| Open Waters AIS, personal token | Same, higher limits (400 sq deg, 50 msg/s) | Same | Same |
| Open Waters AIS, contributor (own receiver) | Commercial use allowed **within tier limits** | Build a commercial product | Attribute |
| Open Waters AIS, paid Region/World ($14+/mo) | Commercial license | Everything within plan | Attribute |
| Open Waters **relay restriction** | Relaying the feed as a feed is not allowed | Our own product on top | Do not resell the raw stream as a stream |
| AISHub (via Open Waters) | Community exchange, member terms | Display within terms | "AISHub (https://www.aishub.net)" |
| IMF PortWatch | Open data, cite the platform | Use counts, derive, publish | "IMF PortWatch", link portwatch.imf.org |
| MarineCadastre (US), Digitraffic (FI) | Public domain / CC BY 4.0 | Anything, incl. bulk | "Contains data from NOAA MarineCadastre" / "CC BY 4.0 Fintraffic" |
| AIS Commons (if you move there) | Any lawful use, commercial included, **relay not allowed** | Products, commercial | Name AIS Commons + link on the service's site |
| aisstream.io | No published terms, shuts down 31 Dec 2026 | Fine for internal use | Do not treat as a license |

Legal reality: AIS is a public VHF broadcast, receiving it is free, and none of the above needs a contract for a
hobby or prototype. The two things that get people flagged are (a) hammering an endpoint and (b) presenting
commercial-site data as if it were theirs. Both are handled above.

## Attribution block to render in any UI

```
Positions: Open Waters AIS (openwaters.io/ais) · AISHub. Chokepoints: IMF PortWatch.
Not for navigation.
```

Plain-text attribution must stay visible on the page or in an "about data" screen. Keep it, do not move it behind
a tooltip.

## When this stops being enough

- **Public commercial product.** Anonymous tier is non-commercial: get the paid Region/World plan or run a
  receiver to reach contributor tier.
- **Redistributing the stream itself** (customers point their own clients at your WS/SSE). Open Waters forbids
  relaying their feed as a feed. Keep the relay internal, or move to your own receiver network.
- **More than 2 live areas.** Same answer: receiver, or paid plan.
- **Mid-ocean coverage.** Terrestrial AIS cannot see it. Satellite AIS is paid; use Global Fishing Watch 4wings
  presence rasters (free token, CC BY-SA) for density, never for a live claim.

## History

`ARCHIVE_DIR` keeps hourly gzipped NDJSON. Positions you received and stored yourself are yours to keep under
the source's terms (all of the above allow storage). If a source is later removed from the aggregate, your
archive stays usable with its `source` column intact.
