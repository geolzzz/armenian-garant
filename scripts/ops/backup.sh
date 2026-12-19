#!/usr/bin/env bash
# Encrypted backup (step 15, stage 6): the database and the site's own files that are not in git.
#
#   BACKUP_AGE_RECIPIENT=age1... scripts/ops/backup.sh
#
# Settings (environment, or /etc/garant/worker.env through the timer):
#   DATABASE_URL           the database
#   BACKUP_AGE_RECIPIENT   age public key(s), space-separated; the private key is NOT on this server
#                          (keep it offline and at the second site). Without it nothing is written.
#   BACKUP_DIR             where copies go (default /var/backups/garant)
#   BACKUP_KEEP_DAYS       local copies kept (default 14)
#   BACKUP_REMOTE          optional rsync target at the second site, e.g. backup@host2:/srv/garant
# Writes {stamp}.db.age (pg_dump custom format), {stamp}.files.tar.age and {stamp}.json (sizes,
# sha256 and row counts, read by restore_check.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT is not set: backups are never written unencrypted}"
DIR="${BACKUP_DIR:-/var/backups/garant}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"
chmod 700 "$DIR"
umask 077

RECIPIENTS=()
for r in $BACKUP_AGE_RECIPIENT; do RECIPIENTS+=(-r "$r"); done

counts() {
  psql -XAt "$DATABASE_URL" -c "SELECT json_build_object(
    'acts', (SELECT count(*) FROM acts), 'units', (SELECT count(*) FROM units),
    'decisions', (SELECT count(*) FROM decisions), 'faq_answers', (SELECT count(*) FROM faq_answers),
    'users', (SELECT count(*) FROM users), 'user_store', (SELECT count(*) FROM user_store),
    'audit_log', (SELECT count(*) FROM audit_log))"
}

t0=$(date +%s)
COUNTS="$(counts)"
pg_dump --format=custom --compress=6 --no-owner "$DATABASE_URL" | age "${RECIPIENTS[@]}" -o "$DIR/$STAMP.db.age"

# files the site writes at run time (not in git): user reports, monitoring, editors' decisions kept in files
FILES=()
for f in data/feedback data/monitoring data/changes data/channel_drafts data/bot data/worker \
         faq/answers lib/compare/concordance_edits.json; do
  [ -e "$f" ] && FILES+=("$f")
done
tar -cf - "${FILES[@]}" 2>/dev/null | age "${RECIPIENTS[@]}" -o "$DIR/$STAMP.files.tar.age"

sha() { sha256sum "$1" | cut -d' ' -f1; }
size() { stat -c %s "$1"; }
cat > "$DIR/$STAMP.json" <<JSON
{"stamp": "$STAMP", "seconds": $(( $(date +%s) - t0 )),
 "db": {"file": "$STAMP.db.age", "bytes": $(size "$DIR/$STAMP.db.age"), "sha256": "$(sha "$DIR/$STAMP.db.age")"},
 "files": {"file": "$STAMP.files.tar.age", "bytes": $(size "$DIR/$STAMP.files.tar.age"), "sha256": "$(sha "$DIR/$STAMP.files.tar.age")"},
 "counts": $COUNTS}
JSON

find "$DIR" -maxdepth 1 -type f \( -name '*.age' -o -name '*.json' \) -mtime +"$KEEP" -delete

if [ -n "${BACKUP_REMOTE:-}" ]; then
  rsync -a --chmod=F600 "$DIR/$STAMP".* "$BACKUP_REMOTE/"
fi
echo "backup $STAMP: $(size "$DIR/$STAMP.db.age") bytes database, $(( $(date +%s) - t0 )) s"
