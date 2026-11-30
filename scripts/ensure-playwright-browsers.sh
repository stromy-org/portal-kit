#!/usr/bin/env bash
# ensure-playwright-browsers.sh <engine>... — install the named Playwright engines
# (chromium, firefox, webkit) and prove each one launches.
#
# System libraries are a LAST RESORT, never a precondition. `playwright install
# --with-deps` runs apt-get on every CI run, and when the runner's apt mirror is
# unreachable the step hangs until its timeout and main goes red with no test run.
# So: the browsers are installed WITHOUT deps (a plain download, no apt), a launch
# probe runs first, and only when a launch fails, on a CI runner with passwordless
# sudo, are the libraries installed (`playwright install-deps`), bounded by apt
# retries/timeouts (an apt.conf.d drop-in) and a hard `timeout`
# (ENSURE_PW_DEPS_TIMEOUT seconds, default 180), so a dead mirror fails here with a
# message naming the mirror. Never on a developer machine.
#
# Exit 0 only when every named engine launched.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: ensure-playwright-browsers.sh <chromium|firefox|webkit>..." >&2
  exit 2
fi
engines=("$@")

cd "$(dirname "$0")/.."

pw=node_modules/.bin/playwright
if [ ! -x "$pw" ]; then
  echo "ensure-playwright-browsers: $pw is not installed; run 'npm ci' first" >&2
  exit 1
fi

probe() {
  local engine
  for engine in "${engines[@]}"; do
    node -e "
const { ${engine} } = require('@playwright/test');
${engine}.launch()
  .then(async (b) => { console.log('ensure-playwright-browsers: ${engine} ' + b.version() + ' launched'); await b.close(); })
  .catch((e) => { console.error('ensure-playwright-browsers: ${engine} did not launch: ' + e.message); process.exit(1); });
" || return 1
  done
}

echo "ensure-playwright-browsers: playwright install ${engines[*]} (no system libraries)"
"$pw" install "${engines[@]}"

if probe; then
  exit 0
fi

if [ "${GITHUB_ACTIONS:-}" != "true" ] || ! sudo -n true >/dev/null 2>&1; then
  echo "ensure-playwright-browsers: launch failed and system libraries cannot be installed here (not a CI runner with passwordless sudo)" >&2
  exit 1
fi

mirrors_file="${APT_MIRRORS_FILE:-/etc/apt/apt-mirrors.txt}"
mirror="unknown"
if [ -r "$mirrors_file" ]; then
  mirror="$(head -n 1 "$mirrors_file" | awk '{print $1}')"
fi
dropin="${APT_CONF_DROPIN:-/etc/apt/apt.conf.d/99-ensure-playwright-browsers}"
deps_timeout="${ENSURE_PW_DEPS_TIMEOUT:-180}"

echo "ensure-playwright-browsers: launch failed; installing system libraries (apt mirror: ${mirror}, bound ${deps_timeout}s)"
printf 'Acquire::Retries "2";\nAcquire::http::Timeout "20";\nAcquire::https::Timeout "20";\n' | sudo -n tee "$dropin" >/dev/null

bound=()
if command -v timeout >/dev/null 2>&1; then
  bound=(timeout "$deps_timeout")
fi
if ! ${bound[@]+"${bound[@]}"} sudo -n env "PATH=$PATH" "$PWD/$pw" install-deps "${engines[@]}"; then
  echo "ensure-playwright-browsers: installing system libraries failed or exceeded ${deps_timeout}s; apt mirror ${mirror} is unreachable or slow. The browsers cannot launch without them." >&2
  exit 1
fi

probe
