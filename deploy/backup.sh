#!/bin/sh
# Writes a custom-format dump. Reads DATABASE_URL from the environment and does not print it.
set -eu
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is required." >&2
  exit 1
fi
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
out="backups/chameleon-${stamp}.dump"
pg_dump --dbname="$DATABASE_URL" --format=custom --file="$out"
echo "Wrote ${out}"
