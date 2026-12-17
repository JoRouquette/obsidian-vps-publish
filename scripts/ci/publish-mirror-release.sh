#!/usr/bin/env bash
# Creates the GitHub release of the vps-publish mirror, or refreshes its assets when it exists.
#
# Run from the directory that holds plugin-assets/ (main.js, manifest.json, styles.css).
# Environment:
#   V         version to publish
#   GH_TOKEN  token with write access to JoRouquette/vps-publish
set -euo pipefail

[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "::error::invalid version: $V"; exit 1; }

# The tag MUST be exactly the version (no 'v' prefix) for the Obsidian marketplace.
# versions.json is NOT a release asset supported by the Obsidian directory: it stays versioned
# in the mirror repository, but is no longer attached to the release.
#
# The view is redone on each attempt: a create that failed after reaching GitHub
# becomes an upload on the next one.
publish_release() {
  local assets=(plugin-assets/main.js plugin-assets/manifest.json plugin-assets/styles.css)
  if gh release view "$V" --repo JoRouquette/vps-publish > /dev/null; then
    gh release upload "$V" "${assets[@]}" --repo JoRouquette/vps-publish --clobber
  else
    gh release create "$V" "${assets[@]}" --repo JoRouquette/vps-publish --target main \
      --title "Publish to VPS v$V" --notes "Automated release synced from monorepo (obsidian-vps-publish)."
  fi
}
export -f publish_release

bash "$(dirname "$0")/retry.sh" 3 10 -- bash -c publish_release