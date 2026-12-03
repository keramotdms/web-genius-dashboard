#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# ec2-one-time-setup.sh — Ubuntu EC2 instance e EKBAR chalate hobe.
#
#   git clone https://github.com/keramotdms/web-genius-dashboard.git
#   cd web-genius-dashboard
#   bash scripts/ec2-one-time-setup.sh
#
# Kira kore:
#   1. swap file (chhoto instance er next build OOM na korar jonno)
#   2. apt packages + Node 20 (NodeSource) + pm2
#   3. app dirs (~/apps/web-genius-dashboard) + shared/.env template
#   4. bootstrap release: ei repo clone theke first install + build + pm2 start
#   5. nginx reverse proxy: port 80 → 127.0.0.1:3000 (IP diye access)
#   6. pm2 boot-persist (sudo pm2 startup + pm2 save)
#   7. GitHub self-hosted RUNNER install er exact command print kore dey
#
# ER POR GitHub runner install korlei CI/CD complete — docs/DEPLOY-EC2.md
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/keramotdms/web-genius-dashboard.git}"
APP_ROOT="${APP_ROOT:-$HOME/apps/web-genius-dashboard}"
SHARED="$APP_ROOT/shared"
RELEASES="$APP_ROOT/releases"
APP_PORT="${APP_PORT:-3000}"

log() { printf '\n\033[1;35m[setup]\033[0m %s\n' "$*"; }
fail() { printf '\n\033[1;31m[setup FAILED]\033[0m %s\n' "$*" >&2; exit 1; }

if ! command -v apt-get >/dev/null 2>&1; then
  fail "eta Ubuntu script (apt nai) — Amazon Linux hole doc er dnf note dekhen."
fi

# 1 ── swap (next build t2.micro/t3.micro e OOM kore) ─────────────────────────
if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 1900 ] && [ "$(swapon --noheadings 2>/dev/null | wc -l)" -eq 0 ]; then
  log "2GB swap banachhi (chhoto RAM instance)…"
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
else
  log "swap thik ache / dorkar nei — skip"
fi

# 2 ── packages + Node 20 + pm2 ───────────────────────────────────────────────
log "apt packages install…"
sudo apt-get update -y
sudo apt-get install -y git curl rsync nginx build-essential ca-certificates

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -lt 20 ]; then
  log "Node 20 install (NodeSource)…"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
log "node $(node -v) · npm $(npm -v)"

if ! command -v pm2 >/dev/null 2>&1; then
  log "pm2 install (global)…"
  sudo npm install -g pm2@latest
fi

# 3 ── app dirs + shared/.env ─────────────────────────────────────────────────
mkdir -p "$RELEASES" "$SHARED"
if [ ! -f "$SHARED/.env" ]; then
  log "shared/.env template banachhi — DATABASE_URL obossoi eitate boshaben!"
  cat > "$SHARED/.env" <<EOF
# EC2 runtime secrets — git e NEI. DATABASE_URL ta ekhane boshan
# (ekhon Neon/Vercel er Postgres je URL use hocche, same ta ekhaneo).
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
NODE_ENV=production
EOF
  chmod 600 "$SHARED/.env"
else
  log "shared/.env already ache — untouched rakhachhi"
fi

# 4 ── bootstrap release (first install + build + pm2 start) ──────────────────
if pm2 describe web-genius >/dev/null 2>&1; then
  log "pm2 te 'web-genius' already cholche — bootstrap skip"
else
  STAMP="$(date +%Y%m%d-%H%M%S)-bootstrap"
  REL="$RELEASES/$STAMP"
  log "bootstrap release: $REL"
  mkdir -p "$REL"
  if [ -f "$PWD/package.json" ] && [ -d "$PWD/.git" ]; then
    rsync -a --exclude node_modules --exclude .next --exclude .git "$PWD"/ "$REL"/
  else
    git clone --depth 1 "$REPO_URL" "$REL"
  fi
  ln -sfn "$SHARED/.env" "$REL/.env"
  ( cd "$REL"
    npm ci --no-audit --no-fund || npm install --no-audit --no-fund
    npx prisma generate
    NEXT_TELEMETRY_DISABLED=1 npm run build )
  ln -sfn "$REL" "$APP_ROOT/current"
  pm2 start node_modules/next/dist/bin/next \
    --name web-genius --cwd "$APP_ROOT/current" -- start -p "$APP_PORT"
  pm2 save
fi

# 5 ── nginx: port 80 → 127.0.0.1:3000 ────────────────────────────────────────
log "nginx reverse proxy (port 80 → $APP_PORT)…"
sudo tee /etc/nginx/sites-available/web-genius >/dev/null <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 120s;
    }
}
EOF
sudo ln -sf /etc/nginx/sites-available/web-genius /etc/nginx/sites-enabled/web-genius
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

# 6 ── pm2 boot persist ───────────────────────────────────────────────────────
log "pm2 boot-persist (restart holeo app auto-start)…"
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null
pm2 save

# 7 ── GitHub runner instructions ─────────────────────────────────────────────
cat <<EOF

════════════════════════════════════════════════════════════════════════════
 SETUP PERO BUJHE GECHE ✅

 Site ekhon ei instance ei cholche:   http://<EC2_PUBLIC_IP>/
 Logs:                                pm2 logs web-genius

 EKHON CI/CD ER LAST STEP — GitHub runner install (5 minute):

 1. Browser e: GitHub repo → Settings → Actions → Runners → "New self-hosted
    runner" → Linux x64 → oikhane dekha architecture/URL ar TOKEN ta copy korun.

 2. Ei instance ei (Ubuntu x64):
      mkdir -p ~/actions-runner && cd ~/actions-runner
      curl -o actions-runner-linux-x64-<VERSION>.tar.gz -L \\
        https://github.com/actions/runner/releases/download/v<VERSION>/actions-runner-linux-x64-<VERSION>.tar.gz
      tar xzf ./actions-runner-linux-x64-<VERSION>.tar.gz
      ./config.sh --url $REPO_URL --token <GH_UI_THEKE_TOKEN> --labels web-genius

 3. Persistent service hisebe chalan (boot ei auto-start):
      cd ~/actions-runner && sudo ./svc.sh install && sudo ./svc.sh start

 4. Test: repo te shudhu 'git push' dilei — Actions tab e "Deploy to EC2"
    job green hole http://<EC2_PUBLIC_IP>/ e notun code live.

 Full guide: docs/DEPLOY-EC2.md
════════════════════════════════════════════════════════════════════════════
EOF
