#!/usr/bin/env bash
F="$(dirname "$0")/TIME.md"
[ -f "$F" ] || echo "START $(date -u +%s)" > "$F"
S=$(awk '$1=="START"{print $2}' "$F"); [ -z "$S" ] && S=$(head -1 "$F")
N=$(date -u +%s); E=$((N-S)); H=$((E/3600)); M=$(((E%3600)/60))
R=$((10*3600-E)); [ $R -lt 0 ] && R=0
printf "ELAPSED %dh%02dm | REMAINING %dh%02dm of 10h | %s\n" $H $M $((R/3600)) $(((R%3600)/60)) "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
