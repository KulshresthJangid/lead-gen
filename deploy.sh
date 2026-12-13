#!/usr/bin/env bash
# =============================================================================
# LeadGen Pro deploy, split into stages so Jenkins can show each one.
#
#   deploy.sh checkout   git pull (fast-forward only, refuses a dirty tree)
#   deploy.sh install    npm ci for server (prod deps) and client
#   deploy.sh build      vite build of the dashboard
#   deploy.sh release    write/keep server/.env, restart PM2 from ecosystem.config.cjs, pm2 save
#   deploy.sh verify     proves it is live: HTTP from the app, pm2 online and stable, database check
#   deploy.sh all        every stage above, in order (default; manual use)
#
# Jenkins runs each stage as: sudo /root/apps/lead-gen/deploy.sh <stage>
# Manual:                     cd /root/apps/lead-gen && bash deploy.sh
# Another branch:             DEPLOY_BRANCH=some-branch bash deploy.sh
#
# Never prompts, so it is safe under Jenkins. Override defaults with env vars:
#   PROD_DOMAIN, SERVER_PORT, VITE_API_URL, VITE_BASE
# An existing JWT_SECRET in server/.env is always kept (a redeploy must not log users out).
# =============================================================================
set -Eeuo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="${PROJECT_DIR}/server"
CLIENT_DIR="${PROJECT_DIR}/client"
PM2_APP_NAME="lead-gen-server"

PROD_DOMAIN="${PROD_DOMAIN:-https://buildwithkulshresth.com}"
SERVER_PORT="${SERVER_PORT:-3002}"
VITE_API_URL="${VITE_API_URL:-/drip-api}"
VITE_BASE="${VITE_BASE:-/drip/}"
VITE_SOCKET_PATH="${VITE_API_URL}/socket.io/"
PUBLIC_HOST="${PUBLIC_HOST:-buildwithkulshresth.com}"

log()  { echo "▶ $*"; }
warn() { echo "⚠ $*"; }
die()  { echo "✖ $*" >&2; exit 1; }
trap 'echo "✖ stage failed at line $LINENO: $BASH_COMMAND" >&2' ERR

pm2_field() { # a field from pm2 jlist, e.g. status / restart_time
  pm2 jlist | node -e '
    const l = JSON.parse(require("fs").readFileSync(0, "utf8")).find(p => p.name === process.argv[1]);
    if (!l) process.exit(2);
    console.log(l.pm2_env[process.argv[2]]);' "$PM2_APP_NAME" "$1"
}

stage_checkout() {
  cd "$PROJECT_DIR"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || {
    git status --short; die "server working tree has local changes; refusing to pull"; }
  local before after
  before=$(git rev-parse --short HEAD)
  git fetch --prune origin
  if [ -n "${DEPLOY_BRANCH:-}" ]; then
    git checkout "${DEPLOY_BRANCH}"
    git pull --ff-only origin "${DEPLOY_BRANCH}"
  else
    git pull --ff-only
  fi
  after=$(git rev-parse --short HEAD)
  log "branch $(git rev-parse --abbrev-ref HEAD), commit: $before -> $after  ($(git log -1 --format=%s))"
}

stage_install() {
  command -v node >/dev/null || die "node not found in PATH"
  log "node $(node --version), npm $(npm --version)"
  log "server deps (production only)"; (cd "$SERVER_DIR" && npm ci --omit=dev)
  log "client deps";                   (cd "$CLIENT_DIR" && npm ci)
}

stage_build() {
  log "building dashboard (base ${VITE_BASE}, api ${VITE_API_URL})"
  (cd "$CLIENT_DIR" && VITE_API_URL="$VITE_API_URL" VITE_SOCKET_URL="" VITE_SOCKET_PATH="$VITE_SOCKET_PATH" \
    npx vite build --base "$VITE_BASE")
  [ -d "$CLIENT_DIR/dist" ] || die "no client/dist after build"
  chmod -R a+rX "$CLIENT_DIR/dist"
  chcon -R -t httpd_sys_content_t "$CLIENT_DIR/dist" 2>/dev/null || true
  log "dashboard built → $CLIENT_DIR/dist"
}

write_env() {
  local env_file="${SERVER_DIR}/.env"
  update_env() { # set KEY=VAL, replacing an existing line
    if grep -q "^$1=" "$env_file"; then sed -i "s|^$1=.*|$1=$2|" "$env_file"; else echo "$1=$2" >> "$env_file"; fi
  }
  if [ ! -f "$env_file" ]; then
    log "creating $env_file"
    cat > "$env_file" <<ENV
NODE_ENV=production
PORT=${SERVER_PORT}
DB_TYPE=sqlite
LOG_LEVEL=info
ALLOWED_ORIGINS=${PROD_DOMAIN}
RABBITMQ_HOST=localhost
RABBITMQ_PORT=5672
RABBITMQ_USERNAME=root
RABBITMQ_PASSWORD=123@abc
ENV
  fi
  # JWT_SECRET: generated once, never rotated by a redeploy
  if ! grep -qE '^JWT_SECRET=.{32,}' "$env_file"; then
    update_env JWT_SECRET "$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")"
    log "JWT_SECRET generated (users will need to log in once)"
  else
    log "keeping existing JWT_SECRET"
  fi
}

stage_release() {
  command -v pm2 >/dev/null || die "pm2 not found in PATH"
  if grep -qE "^\s*(JWT_SECRET|AUTH_PASSWORD)\s*:" "${PROJECT_DIR}/ecosystem.config.cjs"; then
    die "ecosystem.config.cjs sets JWT_SECRET or AUTH_PASSWORD. PM2 env overrides .env, so remove them from that file."
  fi
  write_env
  # delete + start (not reload): PM2 keeps the env a process was first started with, so a
  # reload would keep an old placeholder JWT_SECRET alive. Downtime is a second or two.
  cd "$PROJECT_DIR"
  pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1 && pm2 delete "$PM2_APP_NAME"
  pm2 start "${PROJECT_DIR}/ecosystem.config.cjs" --env production
  pm2 save >/dev/null
  pm2 list
}

stage_verify() {
  local code="000"
  log "waiting for the backend on port ${SERVER_PORT} (up to 30s)"
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:${SERVER_PORT}/api/leads" || true)
    case "$code" in 200|401|403) break ;; esac
    sleep 1
  done
  case "$code" in 200|401|403) log "backend  HTTP ${code}" ;;
    *) die "backend did not answer (HTTP ${code}). See: pm2 logs ${PM2_APP_NAME} --lines 80" ;; esac

  local status r1 r2
  status=$(pm2_field status); [ "$status" = "online" ] || die "pm2 status is '$status', expected online"
  r1=$(pm2_field restart_time); sleep 5; r2=$(pm2_field restart_time)
  [ "$r1" = "$r2" ] || die "process is crash-looping (restarts $r1 -> $r2 in 5s)"
  log "pm2      online, stable (restarts: $r2)"

  code=$(curl -s -o /dev/null -m 8 -w '%{http_code}' -H "Host: ${PUBLIC_HOST}" "http://127.0.0.1${VITE_BASE}" || true)
  [ "$code" = "200" ] && log "nginx    HTTP 200 for ${VITE_BASE}" || warn "nginx returned HTTP ${code} for ${VITE_BASE} (not fatal; check the nginx route)"

  local db="${SERVER_DIR}/leads.db"; [ -f "$db" ] || db="${PROJECT_DIR}/leads.db"
  if [ -f "$db" ]; then
    DB_FILE="$db" node --input-type=module -e "
      import Database from '$SERVER_DIR/node_modules/better-sqlite3/lib/index.js';
      const d = new Database(process.env.DB_FILE, { readonly: true });
      const n = (q) => d.prepare(q).get().n;
      console.log('database: ' + n('SELECT COUNT(*) n FROM tenants') + ' tenant(s), ' + n('SELECT COUNT(*) n FROM campaigns') + ' campaign(s), ' + n('SELECT COUNT(*) n FROM leads') + ' lead(s)');
      if (n('SELECT COUNT(*) n FROM tenants') === 0) { console.error('no tenants: migration may not have run'); process.exit(1); }
    " || die "database check failed"
  else
    warn "no SQLite file found; skipping the database check"
  fi
  echo "✔ lead-gen is live at ${PROD_DOMAIN}${VITE_BASE}"
}

case "${1:-all}" in
  checkout) stage_checkout ;;
  install)  stage_install ;;
  build)    stage_build ;;
  release)  stage_release ;;
  verify)   stage_verify ;;
  all)      stage_checkout; stage_install; stage_build; stage_release; stage_verify ;;
  *) die "usage: deploy.sh {checkout|install|build|release|verify|all}" ;;
esac
