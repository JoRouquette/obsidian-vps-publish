#!/usr/bin/env bash
# Runs a command up to <attempts> times, waiting <delay> * <attempt number> seconds between two
# attempts. Exits with the exit code of the last attempt.
#
# Only for idempotent operations (installs, pushes of the same content). Never wrap a step that
# publishes a release or that a failing test must keep red. Every failure is retried, including
# a permanent one (expired token, broken lockfile): it then costs the waits and the attempts.
#
# Usage: scripts/ci/retry.sh <attempts> <delay-seconds> [--timeout <seconds>] -- <command> [args...]
#
# --timeout bounds each attempt, so that a command which hangs is stopped and retried instead of
# using the whole job timeout. A stopped attempt counts as a failure (exit code 124). The command
# gets SIGTERM at the limit and SIGKILL 10 seconds later; count these 10 seconds in the job budget.
#
# Only the command name is logged, never its arguments (they may carry a token). Diagnostics go to
# stderr, so the standard output stays the one of the command.
set -u

usage() {
  echo "::error::usage: retry.sh <attempts> <delay-seconds> [--timeout <seconds>] -- <command> [args...]" >&2
  exit 2
}

[ "$#" -ge 4 ] || usage
attempts="$1"
delay="$2"
shift 2
limit=0
if [ "$1" = "--timeout" ]; then
  [ "$#" -ge 4 ] || usage
  limit="$2"
  shift 2
fi
[ "$#" -ge 2 ] && [ "$1" = "--" ] || usage
shift

[[ "$attempts" =~ ^[1-9][0-9]*$ ]] || usage
[[ "$delay" =~ ^[0-9]+$ ]] || usage
[[ "$limit" =~ ^[0-9]+$ ]] || usage

attempt=1
while true; do
  if [ "$limit" -gt 0 ]; then
    timeout --kill-after=10 "$limit" "$@"
  else
    "$@"
  fi
  code=$?
  [ "$code" -eq 0 ] && exit 0

  if [ "$attempt" -ge "$attempts" ]; then
    echo "::error::'$1' failed after ${attempt} attempt(s) (exit ${code})" >&2
    exit "$code"
  fi

  wait_for=$((delay * attempt))
  echo "::warning::attempt ${attempt}/${attempts} of '$1' failed (exit ${code}), retrying in ${wait_for}s" >&2
  sleep "$wait_for"
  attempt=$((attempt + 1))
done