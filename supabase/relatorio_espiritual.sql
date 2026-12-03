-- =====================================================================
-- Relatório Espiritual – conferência de entregas por área e mês
-- Execute no SQL Editor do Supabase DEPOIS do schema.sql. Pode ser executado de novo (idempotente).
-- Acesso: somente administradores (leitura e escrita).
-- =====================================================================

-- Uma linha por área + ano + mês. Sem linha = ainda não conferido / não lançado.
create table if not exists public.relatorios_espirituais (
  area           text not null references public.areas(nome) on update cascade on delete cascade,
  ano            smallint not null check (ano between 2000 and 2100),
  mes            smallint not null check (mes between 1 and 12),
  status         text not null check (status in ('entregue', 'lancamento_incompleto', 'nao_lancado')),
  lancadas       text[],                 -- congregações lançadas (quando incompleto)
  faltando       text[],                 -- congregações sem lançamento (quando incompleto)
  origem         text not null default 'manual' check (origem in ('selfmaster', 'manual')),
  conferido_em   timestamptz not null default now(),
  conferido_por  uuid references auth.users(id) on delete set null,
  primary key (area, ano, mes)
);

-- Registro de cada importação (data da conferência e nomes não reconhecidos no Selfmaster).
create table if not exists public.conferencias_relatorio (
  id                bigint generated always as identity primary key,
  ano               smallint not null,
  gerado_em         timestamptz,
  origem            text,
  meses             smallint[],
  registros         integer not null default 0,
  nao_reconhecidas  text[],
  importado_em      timestamptz not null default now(),
  importado_por     uuid references auth.users(id) on delete set null
);
create index if not exists conferencias_relatorio_ano on public.conferencias_relatorio (ano, importado_em desc);

-- Carimbo de quem conferiu e quando.
create or replace function public.carimbar_relatorio() returns trigger
  language plpgsql as
$$
begin
  new.conferido_em := now();
  new.conferido_por := auth.uid();
  return new;
end
$$;
drop trigger if exists carimbar_relatorio on public.relatorios_espirituais;
create trigger carimbar_relatorio before insert or update on public.relatorios_espirituais
  for each row execute function public.carimbar_relatorio();

create or replace function public.carimbar_conferencia() returns trigger
  language plpgsql as
$$
begin
  new.importado_em := now();
  new.importado_por := auth.uid();
  return new;
end
$$;
drop trigger if exists carimbar_conferencia on public.conferencias_relatorio;
create trigger carimbar_conferencia before insert on public.conferencias_relatorio
  for each row execute function public.carimbar_conferencia();

-- Segurança: só administradores.
alter table public.relatorios_espirituais enable row level security;
alter table public.conferencias_relatorio enable row level security;

drop policy if exists relatorios_admin on public.relatorios_espirituais;
create policy relatorios_admin on public.relatorios_espirituais for all to authenticated
  using (public.meu_papel() = 'admin') with check (public.meu_papel() = 'admin');
drop policy if exists conferencias_admin on public.conferencias_relatorio;
create policy conferencias_admin on public.conferencias_relatorio for all to authenticated
  using (public.meu_papel() = 'admin') with check (public.meu_papel() = 'admin');

grant select, insert, update, delete on public.relatorios_espirituais, public.conferencias_relatorio to authenticated;
revoke all on public.relatorios_espirituais, public.conferencias_relatorio from anon;
