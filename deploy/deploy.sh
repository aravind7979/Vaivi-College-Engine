#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "  CampusIQ / Vaivi College Engine - Deployment Update"
echo "=========================================================="

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(dirname "$SCRIPT_DIR")"
BACKEND_DIR="$REPO_DIR/backend"

echo "🔄 Pulling latest code from GitHub..."
cd "$REPO_DIR"
git pull origin main

echo "📦 Updating Python dependencies..."
cd "$BACKEND_DIR"
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "⚡ Restarting CampusIQ service..."
sudo systemctl restart campusiq

echo ""
echo "=========================================================="
echo "  ✅ Deployment complete! Service status:"
echo "=========================================================="
sudo systemctl status campusiq --no-pager -l
