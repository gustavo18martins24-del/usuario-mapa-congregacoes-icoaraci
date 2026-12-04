-- =====================================================================
-- Atualização: ficha da congregação (membros/congregados, foto do supervisor) e Manancial no Setor 5.
-- Execute no SQL Editor do Supabase. Pode ser executado de novo (idempotente).
-- =====================================================================
alter table public.congregacoes add column if not exists membros     integer check (membros is null or membros >= 0);
alter table public.congregacoes add column if not exists congregados integer check (congregados is null or congregados >= 0);
alter table public.congregacoes add column if not exists membros_ref text;   -- mês/ano de referência, ex.: "out/2026"
-- Foto do supervisor (imagem pequena, já reduzida pelo site; no máximo ~150 KB)
alter table public.areas add column if not exists foto text check (foto is null or length(foto) < 200000);
-- Manancial de Bênção: não pertence a nenhuma área, mas é do Setor 5
update public.areas set setor = 5 where nome = 'Manancial de Bênção';
