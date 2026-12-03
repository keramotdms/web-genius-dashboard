#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# deploy-ec2.sh — one release of the Web Genius Dashboard onto this EC2 box.
#
# Called by .github/workflows/deploy.yml (self-hosted runner) with the runner's
# checkout as $1; runnable by hand too:  bash scripts/deploy-ec2.sh [src-dir]
#
# Layout on the box (one-time setup created it):
#   ~/apps/web-genius-dashboard/
#     shared/.env                 ← DATABASE_URL etc. ( NEVER lives in git )
#     releases/<ts>-<sha>/        ← immutable builds
#     current -> releases/<...>   ← symlink pm2 serves from
#     deploy.log                  ← this script's log
#
# Steps: rsync source → install deps → prisma generate → next build → flip
# symlink → pm2 restart → health check → (failure: rollback) → prune old
# releases (keep 5).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SRC="${1:-$PWD}"                                   # runner checkout (or manual dir)
APP_ROOT="${APP_ROOT:-$HOME/apps/web-genius-dashboard}"
SHARED="$APP_ROOT/shared"
RELEASES="$APP_ROOT/releases"
CURRENT="$APP_ROOT/current"
LOG="$APP_ROOT/deploy.log"
APP_PORT="${APP_PORT:-3000}"
KEEP_RELEASES=5

# next build on a small instance: cap heap + rely on the swap created by the
# one-time setup script
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}"
export NEXT_TELEMETRY_DISABLED=1
export CI=1

mkdir -p "$RELEASES" "$SHARED"
exec > >(tee -a "$LOG") 2>&1

log() { printf '\n\033[1;36m[deploy]\033[0m %s\n' "$*"; }
fail() { printf '\n\033[1;31m[deploy FAILED]\033[0m %s\n' "$*" >&2; exit 1; }

[ -f "$SHARED/.env" ] || fail "$SHARED/.env nai — age 'scripts/ec2-one-time-setup.sh' chalan ar DATABASE_URL bosan."

SHA_SHORT="$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo manual)"
STAMP="$(date +%Y%m%d-%H%M%S)-${SHA_SHORT}"
REL="$RELEASES/$STAMP"
PREV_TARGET="$(readlink -f "$CURRENT" 2>/dev/null || true)"

log "release: $REL  (source: $SRC)"
mkdir -p "$REL"
rsync -a \
  --exclude .git --exclude node_modules --exclude .next --exclude .env \
  "$SRC"/ "$REL"/
ln -sfn "$SHARED/.env" "$REL/.env"

cd "$REL"

log "npm ci (ekhanei build hocche, koyek minute lagbe)…"
npm ci --no-audit --no-fund || npm install --no-audit --no-fund

log "prisma generate…"
npx prisma generate

log "next build…"
npm run build

# ── switch ───────────────────────────────────────────────────────────────────
log "current → $STAMP, pm2 restart…"
ln -sfn "$REL" "$CURRENT"

# pm2 serves from `current` (symlink resolves at start), so delete+start keeps
# the cwd correct on every release. Brief restart window — health check below
# waits for it.
pm2 delete web-genius 2>/dev/null || true
( cd "$CURRENT" && pm2 start node_modules/next/dist/bin/next \
    --name web-genius --cwd "$CURRENT" -- start -p "$APP_PORT" )
pm2 save

# ── health check ─────────────────────────────────────────────────────────────
log "health check: http://127.0.0.1:$APP_PORT/api/health"
ok=""
for _ in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:$APP_PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done

if [ -z "$ok" ]; then
  log "health check fail — ROLLBACK"
  if [ -n "$PREV_TARGET" ] && [ -d "$PREV_TARGET" ] && [ "$PREV_TARGET" != "$REL" ]; then
    ln -sfn "$PREV_TARGET" "$CURRENT"
    pm2 delete web-genius 2>/dev/null || true
    ( cd "$CURRENT" && pm2 start node_modules/next/dist/bin/next \
        --name web-genius --cwd "$CURRENT" -- start -p "$APP_PORT" )
    pm2 save
    log "age-er release-e ferot giyechhe: $PREV_TARGET"
  else
    log "rollback target nei (first release) — pm2 logs 'web-genius' dekhe bug fix korun"
  fi
  fail "notun release health check pass koreni"
fi

# ── prune ────────────────────────────────────────────────────────────────────
log "purano release prune (last $KEEP_RELEASES ta rakha hobe)…"
ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf

log "DONE ✅  http://<EC2_PUBLIC_IP>/ live (nginx → 127.0.0.1:$APP_PORT)"
