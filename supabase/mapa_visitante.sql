-- =====================================================================
-- Mapa para visitantes: link de compartilhamento que abre SÓ o mapa, sem login.
-- Rode no SQL Editor do Supabase depois do schema.sql. Pode rodar de novo (idempotente).
--
-- Como funciona:
--   • O admin cria um link (ex.: "Pastores do distrito") e manda para quem quiser.
--   • Quem abre o link vê só o mapa: nome, área, setor, sede, bairro, endereço, dirigente, supervisor da área
--     e posição de cada congregação. Não vê observações, números de membros, foto, nem nenhuma outra tela.
--   • O link pode ser desativado a qualquer momento; daí em diante ele para de abrir.
-- =====================================================================

create table if not exists public.mapa_links (
  chave         text primary key default replace(gen_random_uuid()::text, '-', ''),   -- 128 bits aleatórios
  nome          text not null check (length(trim(nome)) between 1 and 80),
  criado_por    uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em     timestamptz not null default now(),
  desativado_em timestamptz,
  acessos       integer not null default 0,
  ultimo_acesso timestamptz
);

alter table public.mapa_links enable row level security;
drop policy if exists mapa_links_admin on public.mapa_links;
create policy mapa_links_admin on public.mapa_links for all to authenticated
  using (public.meu_papel() = 'admin') with check (public.meu_papel() = 'admin');
revoke all on public.mapa_links from anon, authenticated;
grant select, insert, update on public.mapa_links to authenticated;

-- O visitante (sem login) só chega aos dados por aqui, e só com uma chave ativa.
create or replace function public.mapa_visitante(p_chave text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.mapa_links set acessos = acessos + 1, ultimo_acesso = now()
   where chave = p_chave and desativado_em is null;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'setor', setor, 'ordem', ordem, 'responsavel', responsavel) order by ordem, nome), '[]'::jsonb)
              from public.areas),
    'congregacoes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'area', area, 'sede_area', sede_area,
                       'bairro', bairro, 'localidade', localidade, 'endereco', endereco, 'dirigente', dirigente, 'lat', lat, 'lng', lng) order by nome), '[]'::jsonb)
                     from public.congregacoes));
end $$;
revoke all on function public.mapa_visitante(text) from public;
grant execute on function public.mapa_visitante(text) to anon, authenticated;
