#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
SERVICE_NAME="iuh-drl-watcher"

if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  echo ">>> Đã tạo $APP_DIR/.env. Hãy sửa file .env (nano $APP_DIR/.env) rồi chạy lại bash install_ubuntu.sh!"
  exit 1
fi

chmod 600 "$APP_DIR/.env"
chmod +x "$APP_DIR/watcher.py"

sudo tee "/etc/systemd/system/${SERVICE_NAME}.service" >/dev/null <<EOF
[Unit]
Description=IUH DRL Watcher 24/7 (Vietnam VPS)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/python3 ${APP_DIR}/watcher.py
Restart=always
RestartSec=10
User=${USER}

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now "${SERVICE_NAME}"

# Mở cổng 8787 nếu UFW đang bật
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 8787/tcp
fi

echo ">>> Cài đặt xong! Xem log chạy trực tiếp bằng lệnh:"
echo "    journalctl -u ${SERVICE_NAME} -f"
