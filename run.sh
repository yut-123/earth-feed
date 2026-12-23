#!/bin/bash
# Universal start (macOS, Linux). On macOS you can also double-click START-HERE.command.
cd "$(dirname "$0")" || exit 1
export UA="${UA:-earth-feed/0.1 (you@example.org)}"
export ARCHIVE_DIR="${ARCHIVE_DIR:-$PWD/data}"
node server.mjs
