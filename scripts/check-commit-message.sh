#!/bin/sh
# Usage: check-commit-message.sh "<subject line>"
# Accepts Conventional Commits, plus the messages Git writes itself.
if printf '%s\n' "$1" | grep -qE '^((feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: [^ ].*|(Merge|Revert|fixup!|squash!) .*)$'; then
  exit 0
fi
echo "Not a Conventional Commit: $1" >&2
echo "Use type(scope): description, for example 'fix(recorder): keep clicks when done has no captures'." >&2
echo "Types: feat fix docs style refactor perf test build ci chore revert" >&2
exit 1
