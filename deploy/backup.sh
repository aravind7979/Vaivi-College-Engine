#!/usr/bin/env bash
set -e

# Disaster recovery backup: archives SQLite database and uploaded notice files
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(dirname "$SCRIPT_DIR")"
BACKUP_DIR="$HOME/campusiq_backups"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")

mkdir -p "$BACKUP_DIR"

echo "💾 Creating backup of SQLite database and uploaded documents..."
tar -czf "$BACKUP_DIR/campusiq_backup_$TIMESTAMP.tar.gz" -C "$REPO_DIR/backend" campusiq.db app/data/raw 2>/dev/null || \
tar -czf "$BACKUP_DIR/campusiq_backup_$TIMESTAMP.tar.gz" -C "$REPO_DIR/backend" campusiq.db

echo "✅ Backup successfully created at:"
echo "   $BACKUP_DIR/campusiq_backup_$TIMESTAMP.tar.gz"
