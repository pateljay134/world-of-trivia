#!/bin/sh
# Pushes the current branch to GitHub as pateljay134. It uses a one-off credential helper built on that account's
# gh token, so gh's active account and the macOS keychain are never touched. It refuses to push commits with
# another author or committer email, or without the Copilot trailer.
#
#   tools/push.sh [extra git push options]

set -eu
cd "$(dirname "$0")/.."

EMAIL="pateljay134@gmail.com"
TRAILER="Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
branch=$(git rev-parse --abbrev-ref HEAD)

if git rev-parse --verify --quiet "refs/remotes/origin/$branch" >/dev/null; then
  range="origin/$branch..HEAD"
else
  range="HEAD"
fi

bad=$(git log --format='%h %ae %ce' "$range" | awk -v e="$EMAIL" '$2 != e || $3 != e {print $1}')
if [ -n "$bad" ]; then
  echo "push.sh: these commits are not authored and committed as $EMAIL: $bad" >&2
  exit 1
fi

for c in $(git rev-list "$range"); do
  if ! git log -1 --format=%B "$c" | grep -qxF "$TRAILER"; then
    echo "push.sh: commit $c has no Copilot trailer" >&2
    exit 1
  fi
done

exec git -c credential.helper= \
  -c 'credential.helper=!f() { test "$1" = get || exit 0; echo username=pateljay134; echo "password=$(gh auth token --user pateljay134)"; }; f' \
  push "$@" origin "$branch"
