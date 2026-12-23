#!/bin/bash
# Double-click this file. It starts the ship feed and opens the map.
# Keep the black window open while you use it. Close it to stop.
cd "$(dirname "$0")" || exit 1
export UA='greenpoint-earth/0.1 (alex@greenpoint.dev)'
export ARCHIVE_DIR="$PWD/data"
export WORLD_ZOOM=3

if curl -s -m 2 http://127.0.0.1:8081/health >/dev/null; then
  echo "The feed is already running. Opening the map."
  open "http://127.0.0.1:8081/earth.html"
  exit 0
fi

echo "Starting the ship feed... the map opens in a few seconds."
echo "Keep this window open. Close it to stop the feed."
( sleep 4 && open "http://127.0.0.1:8081/earth.html" ) &
exec node server.mjs
