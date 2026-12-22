#!/usr/bin/env bash

set -euo pipefail

cmd=(opencode pair --remote --yes)

set +e
output="$("${cmd[@]}" 2>&1)"
status=$?
set -e
if [[ $status -ne 0 ]]; then
  printf '%s\n' "$output" >&2
  exit "$status"
fi

chosen=$(printf '%s\n' "$output" | grep -oE 'https://[^[:space:]]+/auth/connect/[A-Za-z0-9_-]+' | grep -vE '://(localhost|127\.0\.0\.1|\[::1\])([:/]|$)' | head -1)
if [[ -z "$chosen" ]]; then
  echo "No remote pairing link in output:" >&2
  printf '%s\n' "$output" >&2
  exit 1
fi

OUT="/tmp/opencode/pair-qr.png"
mkdir -p /tmp/opencode
uv run -q --with qrcode --with pillow python - "$chosen" "$OUT" <<'PY'
import sys
import qrcode

qrcode.make(sys.argv[1]).save(sys.argv[2])
PY

echo "URL: $chosen"
echo "QR: $OUT"

if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
  nohup xdg-open "$OUT" >/dev/null 2>&1 &
fi
