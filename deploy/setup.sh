#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "  CampusIQ / Vaivi College Engine - EC2 Auto Setup Script"
echo "=========================================================="

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(dirname "$SCRIPT_DIR")"
BACKEND_DIR="$REPO_DIR/backend"
CURRENT_USER="$(whoami)"

echo "📍 Repository directory: $REPO_DIR"
echo "📍 Backend directory:    $BACKEND_DIR"
echo "👤 Service user:        $CURRENT_USER"

# 1. Update system and install required system packages
echo ""
echo "📦 [1/5] Installing system dependencies (Python, Tesseract OCR, Nginx)..."
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
    python3 \
    python3-pip \
    python3-venv \
    tesseract-ocr \
    nginx \
    git \
    curl \
    tar

# 2. Set up Python virtual environment and install backend requirements
echo ""
echo "🐍 [2/5] Creating Python virtual environment..."
cd "$BACKEND_DIR"
if [ ! -d "venv" ]; then
    python3 -m venv venv
fi

echo "📦 [3/5] Installing Python requirements..."
"$BACKEND_DIR/venv/bin/pip" install --upgrade pip
"$BACKEND_DIR/venv/bin/pip" install -r "$BACKEND_DIR/requirements.txt"

# 3. Create and enable the systemd service
echo ""
echo "⚙️ [4/5] Configuring systemd background service..."
SERVICE_FILE="/etc/systemd/system/campusiq.service"

sudo bash -c "cat > $SERVICE_FILE" <<EOF
[Unit]
Description=CampusIQ Vaivi College Engine FastAPI Backend
After=network.target

[Service]
User=$CURRENT_USER
Group=$CURRENT_USER
WorkingDirectory=$BACKEND_DIR
Environment="PATH=$BACKEND_DIR/venv/bin:/usr/local/bin:/usr/bin:/bin"
Environment="ENVIRONMENT=production"
ExecStart=$BACKEND_DIR/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable campusiq
sudo systemctl restart campusiq

# 4. Configure Nginx reverse proxy
echo ""
echo "🌐 [5/5] Configuring Nginx reverse proxy..."
sudo cp "$SCRIPT_DIR/nginx_campusiq.conf" /etc/nginx/sites-available/campusiq
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/campusiq /etc/nginx/sites-enabled/campusiq

sudo nginx -t
sudo systemctl restart nginx

echo ""
echo "=========================================================="
echo "  ✅ Setup Complete! CampusIQ backend is running on Port 80"
echo "=========================================================="
echo ""
sudo systemctl status campusiq --no-pager -l
