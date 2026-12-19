#!/usr/bin/env bash
# TubeRadar test runner: JS syntax checks + dependency-free unit tests (extension + Worker).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

NODE_BIN="${NODE_BIN:-}"
if [ -z "$NODE_BIN" ]; then
  if command -v node >/dev/null 2>&1; then NODE_BIN="$(command -v node)"
  elif [ -x /workspace/.toolchain/node-v22.11.0-linux-x64/bin/node ]; then NODE_BIN=/workspace/.toolchain/node-v22.11.0-linux-x64/bin/node
  elif [ -x /workspace/nodejs/node-v26.15.0-linux-x64/bin/node ]; then NODE_BIN=/workspace/nodejs/node-v26.15.0-linux-x64/bin/node
  else echo "node not found" >&2; exit 1; fi
fi
echo "node: $($NODE_BIN --version)"

for f in background.js content.js popup.js studio.js lib/*.js tests/run-tests.js web/src/core.js web/src/index.js web/public/app.js web/public/lib/*.js; do
  "$NODE_BIN" --check "$f"
done
echo "syntax: OK"

"$NODE_BIN" tests/run-tests.js
"$NODE_BIN" tests/worker-tests.mjs
python3 - <<'PY'
import json
m = json.load(open('manifest.json'))
assert m['manifest_version'] == 3
assert m['default_locale'] == 'en'
for loc in ('en', 'ko'):
    json.load(open(f'_locales/{loc}/messages.json'))
print('manifest + locales: OK', m['version'])
PY
