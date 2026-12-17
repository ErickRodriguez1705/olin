#!/usr/bin/env bash
# Respaldo diario de la base de Olin (formato custom de pg_dump, comprimido).
# Uso:   ./scripts/backup.sh            (guarda en ./backups y conserva 14 días)
# Cron:  0 2 * * * cd /ruta/a/olin && ./scripts/backup.sh >> backups/backup.log 2>&1
# Restaurar en una base vacía:
#   docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T postgres \
#     pg_restore -U postgres -d inventario --clean --if-exists < backups/olin-AAAA-MM-DD_HHMM.dump
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=${BACKUP_DIR:-backups}
KEEP_DAYS=${KEEP_DAYS:-14}
ENV_FILE=${ENV_FILE:-.env.prod}
dc() { docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" "$@"; }
mkdir -p "$DIR"
FILE="$DIR/olin-$(date +%F_%H%M).dump"
dc exec -T postgres pg_dump -U postgres -d inventario -Fc > "$FILE.tmp"
mv "$FILE.tmp" "$FILE"
# Un respaldo vacío o corrupto no cuenta: pg_restore debe poder listarlo.
dc exec -T postgres pg_restore --list < "$FILE" > /dev/null
find "$DIR" -name 'olin-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "$(date '+%F %T') respaldo listo: $FILE ($(du -h "$FILE" | cut -f1))"
