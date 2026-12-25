#!/usr/bin/env bash
# Menyalakan server pencarian cadangan MusikKu + terowongan publik Cloudflare (gratis, tanpa akun),
# lalu menyimpan alamat publiknya ke config/app.searchServer agar aplikasi bisa memakainya.
# Bila server atau terowongan berhenti, keduanya dinyalakan ulang dan alamat barunya disimpan lagi.
#
# Kebutuhan: node 18+, cloudflared, dan login Firebase CLI (firebase login) di mesin ini.
# Pemakaian: server/start.sh      (hentikan dengan Ctrl+C; alamat di Firestore ikut dihapus)

set -uo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
NODE=${NODE:-node}
CLOUDFLARED=${CLOUDFLARED:-cloudflared}
PORT=${PORT:-8787}
LOG=$(mktemp)
SRV=
CFP=

cleanup() {
  [ -n "$SRV" ] && kill "$SRV" 2>/dev/null
  [ -n "$CFP" ] && kill "$CFP" 2>/dev/null
  "$NODE" "$DIR/publish-url.js" "" || true
  rm -f "$LOG"
}
trap 'cleanup; exit 0' INT TERM

while true; do
  : > "$LOG"
  "$NODE" "$DIR/search-server.js" "$PORT" &
  SRV=$!
  "$CLOUDFLARED" tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" 2>"$LOG" &
  CFP=$!
  URL=
  for _ in $(seq 60); do
    URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOG" | head -1)
    [ -n "$URL" ] && break
    sleep 1
  done
  if [ -n "$URL" ]; then
    echo "$(date -Is) alamat publik: $URL"
    # Tunggu terowongan benar-benar bisa diakses sebelum alamatnya dipakai aplikasi
    for _ in $(seq 30); do curl -sf "$URL/health" >/dev/null && break; sleep 2; done
    "$NODE" "$DIR/publish-url.js" "$URL"
    wait -n "$SRV" "$CFP"
    echo "$(date -Is) server atau terowongan berhenti, menyalakan ulang…"
  else
    echo "$(date -Is) terowongan gagal dibuat:"
    cat "$LOG"
  fi
  kill "$SRV" "$CFP" 2>/dev/null
  wait "$SRV" "$CFP" 2>/dev/null
  SRV=
  CFP=
  sleep 5
done
