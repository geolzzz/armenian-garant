#!/usr/bin/env bash
# Restore drill (step 15, stage 6), once a month and at the second site: the newest backup is
# decrypted, restored into a scratch database and compared with the row counts written at backup
# time. Nothing touches the working database.
#
#   BACKUP_AGE_IDENTITY=/secure/key.txt scripts/ops/restore_check.sh [BACKUP_DIR]
#
# Needs a PostgreSQL where the current user may create databases (RESTORE_URL, default the local
# server as postgres) and the age private key. Exit code 0 when the copy restores and matches.
set -euo pipefail
: "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY (the age private key file) is not set}"
DIR="${1:-${BACKUP_DIR:-/var/backups/garant}}"
ADMIN_URL="${RESTORE_URL:-postgresql:///postgres}"
DB="garant_restore_check"

META="$(ls -1 "$DIR"/*.json | sort | tail -1)"
[ -n "$META" ] || { echo "no backups in $DIR"; exit 1; }
STAMP="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["stamp"])' "$META")"
echo "checking backup $STAMP"

for part in db files; do
  want="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["sha256"])' "$META" "$part")"
  have="$(sha256sum "$DIR/$STAMP.$([ $part = db ] && echo db || echo files.tar).age" | cut -d' ' -f1)"
  [ "$want" = "$have" ] || { echo "FAIL: $part copy is damaged (sha256 differs)"; exit 1; }
done

psql -Xq "$ADMIN_URL" -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
TARGET="${ADMIN_URL%/*}/$DB"
cleanup() { psql -Xq "$ADMIN_URL" -c "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT

t0=$(date +%s)
age -d -i "$BACKUP_AGE_IDENTITY" "$DIR/$STAMP.db.age" | pg_restore --no-owner --exit-on-error -j 1 -d "$TARGET"
age -d -i "$BACKUP_AGE_IDENTITY" "$DIR/$STAMP.files.tar.age" | tar -tf - > /dev/null

GOT="$(psql -XAt "$TARGET" -c "SELECT json_build_object(
  'acts', (SELECT count(*) FROM acts), 'units', (SELECT count(*) FROM units),
  'decisions', (SELECT count(*) FROM decisions), 'faq_answers', (SELECT count(*) FROM faq_answers),
  'users', (SELECT count(*) FROM users), 'user_store', (SELECT count(*) FROM user_store),
  'audit_log', (SELECT count(*) FROM audit_log))")"
python3 - "$META" "$GOT" <<'PY'
import json, sys
want = json.load(open(sys.argv[1]))["counts"]
got = json.loads(sys.argv[2])
bad = {k: (want[k], got.get(k)) for k in want if want[k] != got.get(k)}
for k in want:
    print(f"  {k:<12} {want[k]:>10} {got.get(k):>10}")
if bad:
    print("FAIL: counts differ", bad)
    sys.exit(1)
PY
echo "OK: backup $STAMP restores; $(( $(date +%s) - t0 )) s"
