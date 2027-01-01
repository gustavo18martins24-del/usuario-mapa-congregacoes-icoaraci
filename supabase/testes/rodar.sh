#!/usr/bin/env bash
# Roda os testes do banco num PostgreSQL local. Uso: PGHOST=... PGPORT=... PGUSER=postgres supabase/testes/rodar.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -q -X -v ON_ERROR_STOP=1"
novo() { $P -c 'drop database if exists teste_mapa' -c 'create database teste_mapa' 2>/dev/null
         $P -d teste_mapa -f supabase/testes/simula_supabase.sql
         $P -d teste_mapa -f supabase/schema.sql 2>/dev/null
         $P -d teste_mapa -f supabase/schema.sql 2>/dev/null; }   # 2x: precisa ser idempotente
novo; $P -d teste_mapa -f supabase/testes/testes_permissoes.sql | grep -E 'PASSARAM'
novo; PRIV=""; [ -f supabase/privado/seed_responsaveis.sql ] && PRIV="-f supabase/privado/seed_responsaveis.sql"
for i in 1 2; do $P -d teste_mapa -f supabase/seed.sql $PRIV >/dev/null; done
if [ -n "$PRIV" ]; then $P -d teste_mapa -f supabase/testes/testes_carga.sql | grep -E 'OK'; else echo 'CARGA INICIAL: pulada (supabase/privado/ ausente nesta máquina)'; fi
novo; $P -d teste_mapa -f supabase/seed.sql >/dev/null
$P -d teste_mapa -f supabase/relatorio_espiritual.sql 2>/dev/null; $P -d teste_mapa -f supabase/relatorio_espiritual.sql 2>/dev/null
$P -d teste_mapa -f supabase/testes/testes_relatorio.sql | grep -E 'OK'
novo; $P -d teste_mapa -f supabase/seed.sql >/dev/null; $P -d teste_mapa -f supabase/atualizacao_ficha.sql >/dev/null 2>&1
$P -d teste_mapa -f supabase/membros.sql 2>/dev/null; $P -d teste_mapa -f supabase/membros.sql 2>/dev/null
$P -d teste_mapa -f supabase/testes/testes_membros.sql 2>&1 | grep -E 'PASSARAM|ERROR'
$P -d teste_mapa -f supabase/testes/simula_storage.sql >/dev/null
$P -d teste_mapa -f supabase/fotos_membros.sql 2>/dev/null; $P -d teste_mapa -f supabase/fotos_membros.sql 2>/dev/null
$P -d teste_mapa -f supabase/testes/testes_fotos.sql 2>&1 | grep -E 'PASSARAM|ERROR'
novo; $P -d teste_mapa -f supabase/seed.sql >/dev/null
$P -d teste_mapa -f supabase/mapa_visitante.sql 2>/dev/null; $P -d teste_mapa -f supabase/mapa_visitante.sql 2>/dev/null
$P -d teste_mapa -f supabase/testes/testes_visitante.sql 2>&1 | grep -E 'PASSARAM|ERROR'
