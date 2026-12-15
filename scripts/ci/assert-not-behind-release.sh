#!/usr/bin/env bash
# Fails when a stable release tag (X.Y.Z) exists that the given commit does not contain,
# so that a replayed run can never publish something older than the latest release.
#
# Usage: scripts/ci/assert-not-behind-release.sh <commit>
# Needs a full clone (fetch-depth: 0) of a repository with an `origin` remote.
set -euo pipefail

commit="${1:?commit required}"

git fetch --quiet --tags --force origin
latest="$(git tag --list | { grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' || true; } | sort -V | tail -n 1)"
[ -n "$latest" ] || exit 0

if ! git merge-base --is-ancestor "refs/tags/${latest}^{commit}" "$commit"; then
  echo "::error::refusing to publish ${commit}: release ${latest} is newer and not part of it."
  exit 1
fi
