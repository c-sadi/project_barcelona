#!/usr/bin/env bash
# Rejoue toutes les migrations sur une base locale neuve, puis les tests SQL.
# Usage : PGHOST=... PGPORT=... PGUSER=postgres tests/sql/rejouer.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=oncue_test
psql -q -d postgres -c "drop database if exists $BASE" -c "create database $BASE"
psql -q -v ON_ERROR_STOP=1 -d $BASE -f tests/sql/supabase_stub.sql
for f in supabase/migrations/*.sql; do
  echo "→ $f"
  # La migration « workspace par marque » suppose l'agence Capt déjà créée (comme en production).
  # Juste avant la bascule vers la structure du site : état de la base en ligne (sans données réelles).
  case "$f" in *archiver_ancien_schema*) psql -q -v ON_ERROR_STOP=1 -d $BASE -f tests/sql/etat_avant_bascule.sql;; esac
  case "$f" in *workspace_par_marque*) psql -q -d $BASE -c "insert into public.agencies (name) select 'Capt' where not exists (select 1 from public.agencies where lower(name)='capt')";; esac
  # pg_net et pg_cron sont imités par supabase_stub.sql : on saute leur « create extension ».
  if ! sed -E 's/^create extension if not exists (pg_net|pg_cron).*$/-- (extension imitée en local)/' "$f" \
       | psql -q -v ON_ERROR_STOP=1 -d $BASE >/tmp/rejouer.log 2>&1; then
    grep -v NOTICE /tmp/rejouer.log; exit 1
  fi
  grep -v "NOTICE\|^DETAIL\|^HINT\|^CONTEXT\|^PL/pgSQL\|^SQL statement" /tmp/rejouer.log || true
done
for f in tests/sql/test_*.sql; do
  [ -f "$f" ] || continue
  echo "▶ $f"
  psql -q -v ON_ERROR_STOP=1 -d $BASE -f "$f"
done
echo "Migrations et tests SQL : OK"
