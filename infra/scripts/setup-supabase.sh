#!/usr/bin/env zsh
# One-time Supabase setup (infra/README.md), macOS. Reads the `postgres` password from the clipboard,
# then, without printing any secret:
#   1. creates the app roles circle_identity / circle_content (if missing) with new random
#      passwords, sent as SCRAM hashes so no plaintext reaches the database's statement logs;
#   2. stores the three connection URLs in SSM (overwriting, so it is safe to re-run);
#   3. checks both roles can sign in through the transaction pooler.
# The first deploy's migration then finds the roles and skips creating them.
#
# Usage: infra/scripts/setup-supabase.sh <project-ref> <pooler-host>
#   e.g. infra/scripts/setup-supabase.sh nqpvfkagkdgxkccnutdh aws-1-ap-south-1.pooler.supabase.com
set -euo pipefail
if (( $# != 2 )); then print -u2 "Usage: $0 <project-ref> <pooler-host>"; exit 2; fi
ref=$1 host=$2 region=ap-south-1

# Read from the clipboard (pasting into a hidden prompt doesn't work in every terminal), then clear it.
read -rs "?Copy the Supabase database password (user postgres), then press Enter: " _; echo
owner_pw=$(pbpaste); owner_pw=${owner_pw//[[:space:]]/}; pbcopy < /dev/null
if [[ -z $owner_pw ]]; then print -u2 "The clipboard is empty. Copy the password and run this again."; exit 1; fi
id_pw=$(openssl rand -hex 24)
ct_pw=$(openssl rand -hex 24)

# SCRAM-SHA-256 verifier, the format Postgres stores (hex passwords need no SASLprep).
scram() {
  PW=$1 node -e '
    const c = require("node:crypto"), pw = process.env.PW, salt = c.randomBytes(16), it = 4096;
    const salted = c.pbkdf2Sync(pw, salt, it, 32, "sha256");
    const hmac = (k, s) => c.createHmac("sha256", k).update(s).digest();
    const stored = c.createHash("sha256").update(hmac(salted, "Client Key")).digest();
    process.stdout.write(`SCRAM-SHA-256$${it}:${salt.toString("base64")}$${stored.toString("base64")}:${hmac(salted, "Server Key").toString("base64")}`);'
}
id_scram=$(scram "$id_pw")
ct_scram=$(scram "$ct_pw")

print "Creating the app roles…"
PGPASSWORD=$owner_pw psql -X -q -v ON_ERROR_STOP=1 \
  "host=$host port=5432 dbname=postgres user=postgres.$ref sslmode=require" <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circle_identity') THEN CREATE ROLE circle_identity LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'circle_content') THEN CREATE ROLE circle_content LOGIN; END IF;
END \$\$;
ALTER ROLE circle_identity PASSWORD '$id_scram';
ALTER ROLE circle_content PASSWORD '$ct_scram';
SQL

# node-postgres: sslmode=no-verify encrypts but skips CA checks (Supabase's CA isn't public).
enc_owner=$(PW=$owner_pw node -e 'process.stdout.write(encodeURIComponent(process.env.PW))')
put() { aws ssm put-parameter --region $region --overwrite --type SecureString --name "$1" --value "$2" > /dev/null; print "  saved $1"; }
print "Saving the connection URLs in SSM…"
put /circle/prod/deploy/DATABASE_URL "postgresql://postgres.$ref:$enc_owner@$host:5432/postgres?sslmode=no-verify"
put /circle/prod/api/IDENTITY_DATABASE_URL "postgresql://circle_identity.$ref:$id_pw@$host:6543/postgres?sslmode=no-verify"
put /circle/prod/api/CONTENT_DATABASE_URL "postgresql://circle_content.$ref:$ct_pw@$host:6543/postgres?sslmode=no-verify"

print "Checking both roles can sign in (transaction pooler)…"
for role in circle_identity circle_content; do
  pw=$id_pw; [[ $role == circle_content ]] && pw=$ct_pw
  for try in 1 2 3 4 5 6; do
    if PGPASSWORD=$pw psql -X -q -t -A "host=$host port=6543 dbname=postgres user=$role.$ref sslmode=require" \
         -c 'SELECT current_user' >/dev/null 2>&1; then print "  $role: ok"; continue 2; fi
    sleep 5
  done
  print -u2 "  $role: could not sign in yet. Re-run this script in a minute."; exit 1
done
unset owner_pw id_pw ct_pw enc_owner
print "Done."
