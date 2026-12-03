#!/usr/bin/env bash
# =============================================================================
# QuantMail (quantmail.in) - Sovereign Email Engine Production Deployment Script
# Supports Systemd Native Mode (--systemd) or Docker Mode (--docker)
# =============================================================================

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/quantmail}"
DATA_DIR="${QUANTMAIL_DATA_DIR:-/var/lib/quantmail}"
DOMAIN="${QUANTMAIL_DOMAIN:-quantmail.in}"
MODE="${1:---systemd}"

echo "========================================================================"
echo " Deploying QuantMail (${DOMAIN})"
echo " App Directory : ${APP_DIR}"
echo " Data Directory: ${DATA_DIR}"
echo " Mode          : ${MODE}"
echo "========================================================================"

mkdir -p "${DATA_DIR}/releases"
mkdir -p "${APP_DIR}"

if [[ "${MODE}" == "--docker" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "[QuantMail Deploy] Installing Docker Engine..."
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg
    curl -fsSL https://get.docker.com | sh
  fi

  cd "${APP_DIR}"
  echo "[QuantMail Deploy] Building and running QuantMail container..."
  docker build -t quant-mail:production .
  docker stop quant-mail 2>/dev/null || true
  docker rm quant-mail 2>/dev/null || true
  docker run -d \
    --name quant-mail \
    --restart always \
    -p 4200:4200 \
    -v "${DATA_DIR}:/var/lib/quantmail" \
    -e NODE_ENV=production \
    -e PORT=4200 \
    -e HOST=0.0.0.0 \
    -e QUANTMAIL_DB_PATH=/var/lib/quantmail/quantmail.sqlite \
    quant-mail:production

  echo "[QuantMail Deploy] Waiting for QuantMail health check on :4200..."
  for i in {1..20}; do
    if curl -fsS http://127.0.0.1:4200/health >/dev/null 2>&1; then
      echo "[QuantMail Deploy] QuantMail is LIVE and healthy:"
      curl -fsS http://127.0.0.1:4200/health
      echo ""
      exit 0
    fi
    sleep 2
  done

  echo "[QuantMail Deploy] ERROR: Health check did not pass within 40 seconds."
  docker logs --tail=50 quant-mail
  exit 1
fi

if [[ "${MODE}" == "--systemd" ]]; then
  if ! id -u quant >/dev/null 2>&1; then
    echo "[QuantMail Deploy] Creating dedicated non-root service user 'quant'..."
    useradd --system --create-home --home-dir /var/lib/quantmail --shell /usr/sbin/nologin quant
  fi

  chown -R quant:quant "${DATA_DIR}"
  chown -R quant:quant "${APP_DIR}"

  cd "${APP_DIR}"

  # If dist directory is missing and package.json is present, compile production build
  if [[ ! -f "${APP_DIR}/dist/src/server.js" && -f "${APP_DIR}/package.json" ]]; then
    echo "[QuantMail Deploy] Compiling production build..."
    corepack enable || true
    corepack prepare pnpm@10.28.1 --activate || true
    pnpm install --frozen-lockfile || pnpm install
    pnpm run build
    chown -R quant:quant "${APP_DIR}"
  fi

  # Deploy systemd unit
  if [[ -f "${APP_DIR}/deploy/systemd/quantmail.service" ]]; then
    cp "${APP_DIR}/deploy/systemd/quantmail.service" /etc/systemd/system/quantmail.service
    systemctl daemon-reload
    systemctl enable quantmail.service
    systemctl restart quantmail.service
  else
    echo "[QuantMail Deploy] Warning: deploy/systemd/quantmail.service not found."
  fi

  # Install the Caddy config only on a fresh host. An existing /etc/caddy/Caddyfile is
  # shared with other sites and managed on the host, so it is never overwritten here.
  if command -v caddy >/dev/null 2>&1 && [[ -f "${APP_DIR}/deploy/Caddyfile" ]] && [[ ! -s /etc/caddy/Caddyfile ]]; then
    mkdir -p /etc/caddy
    cp "${APP_DIR}/deploy/Caddyfile" /etc/caddy/Caddyfile
    systemctl restart caddy || true
  fi

  echo "[QuantMail Deploy] Waiting for QuantMail health check on :4200..."
  for i in {1..20}; do
    if curl -fsS http://127.0.0.1:4200/health >/dev/null 2>&1; then
      echo "[QuantMail Deploy] QuantMail is LIVE and healthy:"
      curl -fsS http://127.0.0.1:4200/health
      echo ""
      exit 0
    fi
    sleep 2
  done

  echo "[QuantMail Deploy] ERROR: Health check did not pass within 40 seconds."
  systemctl status quantmail.service --no-pager || true
  journalctl -u quantmail.service -n 50 --no-pager || true
  exit 1
fi

echo "Usage: $0 [--systemd | --docker]"
exit 1
