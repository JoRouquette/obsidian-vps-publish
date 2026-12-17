#!/usr/bin/env bash
# Tells whether the version about to be published is still the newest one on the vps-publish
# mirror. Another run may have pushed a newer release while this one was building: nothing older
# is then published, and the run ends without error (the newer run publishes its own release).
#
# Environment:
#   V             version read from the repository manifest
#   GH_TOKEN      token able to read JoRouquette/vps-publish
#   GITHUB_OUTPUT written with current=true|false (set by the GitHub runner)
set -euo pipefail

fetch_mirror_version() {
  gh api 'repos/JoRouquette/vps-publish/contents/manifest.json?ref=main' --jq .content \
    | base64 -d | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).version))"
}
export -f fetch_mirror_version

# 3 attempts, 10 s then 20 s apart. Warnings go to stderr: stdout is captured below.
mirror="$(bash "$(dirname "$0")/retry.sh" 3 10 -- bash -c 'set -o pipefail; fetch_mirror_version' | tail -n 1)"
newest="$(printf '%s\n%s\n' "$V" "$mirror" | sort -V | tail -n 1)"
if [ "$mirror" != "$V" ] && [ "$newest" = "$mirror" ]; then
  echo "::warning::the mirror already holds $mirror, newer than $V: nothing to publish for $V"
  echo "current=false" >> "$GITHUB_OUTPUT"
else
  echo "current=true" >> "$GITHUB_OUTPUT"
fi