#!/bin/sh
# Recria um banco local de teste com stubs do Supabase + migration + seed
export PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres
dropdb --if-exists t; createdb t
psql -q -d t -f tests/supabase_stub.sql >/dev/null 2>&1
psql -q -d t -f supabase/migrations/0001_schema.sql >/dev/null 2>&1
psql -q -d t -f supabase/seed.sql >/dev/null 2>&1
