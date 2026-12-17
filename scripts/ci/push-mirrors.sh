#!/usr/bin/env bash
# Regenerates the three mirrors from the monorepo and pushes them in dependency order:
# core-domain -> core-application -> vps-publish.
#
# Run from the repository root, on the commit to publish.
# Environment:
#   GH_PAT      token with Contents:write on the three mirrors
#   SOURCE_SHA  commit being published, written in the mirror commit message
#   RUNNER_TEMP, GITHUB_WORKSPACE  set by the GitHub runner
set -euo pipefail

chmod +x tools/mirror/regenerate.sh

# logical name -> GitHub repository name of the mirror
mirror_repo() {
  case "$1" in
    vps-publish) echo "vps-publish" ;;
    *) echo "vps-publish-$1" ;;
  esac
}

push_mirror() {
  local repo="$1"
  local ghrepo
  ghrepo="$(mirror_repo "$repo")"
  local out="$RUNNER_TEMP/mirror-$repo"
  bash tools/mirror/regenerate.sh "$repo" "$out"
  (
    cd "$out"
    git init -q
    git config user.name "github-actions[bot]"
    git config user.email "github-actions[bot]@users.noreply.github.com"
    git add -A
    git commit -q -m "chore: sync from monorepo (${SOURCE_SHA})"
    bash "$GITHUB_WORKSPACE/scripts/ci/retry.sh" 3 10 --timeout 120 -- git push -q --force \
      "https://x-access-token:${GH_PAT}@github.com/JoRouquette/${ghrepo}.git" HEAD:main
  )
  echo "::notice::pushed $repo -> $ghrepo"
}

# Dependency order: core-domain -> core-application -> vps-publish
push_mirror core-domain
push_mirror core-application
push_mirror vps-publish