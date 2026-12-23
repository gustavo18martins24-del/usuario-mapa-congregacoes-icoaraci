-- =====================================================================
-- Fotos dos membros – Distrito Icoaraci
-- Execute no SQL Editor do Supabase DEPOIS de membros.sql. Idempotente (pode rodar de novo).
--
-- LGPD: foto é dado pessoal.
--   • O balde "fotos-membros" é PRIVADO: não existe link público; o site pede um link temporário (1 hora)
--     e só consegue para fichas que a pessoa logada pode ver (admin: todas; editor: as da sua área).
--   • Nada passa pelo GitHub. Os originais (do Selfmaster) ficam só no computador da secretaria;
--     aqui guardamos versões reduzidas: m/<codigo>.jpg (até 600 px, ficha) e p/<codigo>.jpg (112 px, lista).
-- =====================================================================

alter table public.membros add column if not exists foto_em timestamptz;   -- quando a foto atual foi gravada (vazio = sem foto)
alter table public.membros add column if not exists foto_origem text check (foto_origem in ('selfmaster', 'app'));

-- Balde privado, só JPEG, no máximo 1 MB por arquivo (as fotos reduzidas têm ~30–80 KB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-membros', 'fotos-membros', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Código do membro a partir do caminho do arquivo ("m/123.jpg" ou "p/123.jpg" → 123; qualquer outro nome → vazio).
create or replace function public.codigo_da_foto(caminho text) returns integer
  language sql immutable set search_path = public as
$$ select (regexp_match(caminho, '^[mp]/([0-9]{1,7})\.jpg$'))[1]::integer $$;

-- Quem pode ver a ficha pode ver a foto; quem pode editar a ficha (admin, ou editor da área) pode trocar/remover.
drop policy if exists fotos_membros_ver on storage.objects;
create policy fotos_membros_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos-membros' and public.pode_ver_codigo(public.codigo_da_foto(name)));
drop policy if exists fotos_membros_enviar on storage.objects;
create policy fotos_membros_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-membros' and public.meu_papel() in ('admin', 'editor') and public.pode_ver_codigo(public.codigo_da_foto(name)));
drop policy if exists fotos_membros_trocar on storage.objects;
create policy fotos_membros_trocar on storage.objects for update to authenticated
  using (bucket_id = 'fotos-membros' and public.meu_papel() in ('admin', 'editor') and public.pode_ver_codigo(public.codigo_da_foto(name)))
  with check (bucket_id = 'fotos-membros' and public.meu_papel() in ('admin', 'editor') and public.pode_ver_codigo(public.codigo_da_foto(name)));
drop policy if exists fotos_membros_apagar on storage.objects;
create policy fotos_membros_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos-membros' and public.meu_papel() in ('admin', 'editor') and public.pode_ver_codigo(public.codigo_da_foto(name)));

-- Envio em massa pela Triagem (só admin): marca as fichas cujas fotos acabaram de subir.
-- Não conta como edição da ficha (a reimportação do Selfmaster continua atualizando os dados dela).
create or replace function public.marcar_fotos(p_codigos integer[]) returns integer
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  if coalesce(public.meu_papel(), '') <> 'admin' then raise exception 'Somente o administrador envia as fotos em massa.'; end if;
  perform set_config('app.carga', '1', true);
  update public.membros set foto_em = now(), foto_origem = 'selfmaster' where codigo = any (p_codigos);
  get diagnostics n = row_count;
  perform set_config('app.carga', '', true);
  return n;
end
$$;

-- Foto trocada ou removida na ficha (admin, ou editor da área). Fica anotado na aba Alterações.
create or replace function public.definir_foto(p_codigo integer, p_tem boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare antes timestamptz; quem text;
begin
  if coalesce(public.meu_papel(), '') not in ('admin', 'editor') or not public.pode_ver_codigo(p_codigo) then
    raise exception 'Sem permissão para mudar a foto desta ficha.';
  end if;
  select foto_em into antes from public.membros where codigo = p_codigo;
  perform set_config('app.carga', '1', true);   -- o registro abaixo é mais claro que o automático
  update public.membros set foto_em = case when p_tem then now() end, foto_origem = case when p_tem then 'app' end where codigo = p_codigo;
  perform set_config('app.carga', '', true);
  select coalesce(nome, email) into quem from public.perfis where id = auth.uid();
  insert into public.membros_alteracoes (codigo, usuario, usuario_nome, campo, antes, depois)
  values (p_codigo, auth.uid(), quem, 'foto', case when antes is null then 'sem foto' else 'com foto' end,
          case when p_tem then (case when antes is null then 'foto adicionada' else 'foto trocada' end) else 'foto removida' end);
end
$$;

-- Números e listas para a Triagem (só admin): quais códigos existem e quais já têm foto (para pular no reenvio).
create or replace function public.situacao_fotos() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(public.meu_papel(), '') <> 'admin' then raise exception 'Somente o administrador.'; end if;
  return (select jsonb_build_object(
    'existentes', coalesce(jsonb_agg(codigo), '[]'),
    'com_foto', coalesce(jsonb_agg(codigo) filter (where foto_em is not null), '[]'),
    'ativos_com_foto', count(*) filter (where foto_em is not null and situacao = 'ATIVO'))
  from public.membros);
end
$$;

revoke all on function public.marcar_fotos(integer[]) from public, anon;
revoke all on function public.definir_foto(integer, boolean) from public, anon;
revoke all on function public.situacao_fotos() from public, anon;
grant execute on function public.marcar_fotos(integer[]) to authenticated;
grant execute on function public.definir_foto(integer, boolean) to authenticated;
grant execute on function public.situacao_fotos() to authenticated;
grant execute on function public.codigo_da_foto(text) to authenticated;
