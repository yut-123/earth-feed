#!/bin/bash
# Double-click to stop every copy of the feed. Clears duplicate processes.
pkill -f "node server.mjs" && echo "Stopped. Start again with START-HERE.command." || echo "Nothing was running."
sleep 2
