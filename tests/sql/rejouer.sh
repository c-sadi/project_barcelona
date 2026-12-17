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
  case "$f" in *workspace_par_marque*) psql -q -d $BASE -c "insert into public.agencies (name) select 'Capt' where not exists (select 1 from public.agencies where lower(name)='capt')";; esac
  psql -q -v ON_ERROR_STOP=1 -d $BASE -f "$f" 2>&1 | grep -v NOTICE || true
  test "${PIPESTATUS[0]}" = 0
done
for f in tests/sql/test_*.sql; do
  [ -f "$f" ] || continue
  echo "▶ $f"
  psql -q -v ON_ERROR_STOP=1 -d $BASE -f "$f"
done
echo "Migrations et tests SQL : OK"
