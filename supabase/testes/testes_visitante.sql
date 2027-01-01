-- Testes do link de visitantes (rodar depois de schema.sql + seed.sql + mapa_visitante.sql, com dados FICTÍCIOS).
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1', 'admin@ex.com', '{}'), ('00000000-0000-0000-0000-0000000000b1', 'leitor@ex.com', '{}');
update perfis set papel = 'admin' where email = 'admin@ex.com';
update perfis set papel = 'leitor' where email = 'leitor@ex.com';
update congregacoes set dirigente = 'Dirigente Secreto', endereco = 'Rua Secreta 1', observacoes = 'obs secreta', lat = -1.30, lng = -48.47
 where nome = 'Peniel';
update areas set responsavel = 'Supervisor Secreto' where nome = 'Área 13';

-- Admin cria e vê os links; leitor não.
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into mapa_links (nome) values ('Pastores'), ('Antigo');
do $$ begin
  assert (select count(*) from mapa_links) = 2, 'admin não vê os links';
  assert (select bool_and(length(chave) = 32 and criado_por = '00000000-0000-0000-0000-0000000000a1') from mapa_links), 'chave ou autor errados';
  update mapa_links set desativado_em = now() where nome = 'Antigo';
  raise notice 'OK admin cria e desativa links';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
do $$ begin
  assert (select count(*) from mapa_links) = 0, 'leitor vê links';
  begin insert into mapa_links (nome) values ('x'); raise exception 'leitor criou link';
  exception when insufficient_privilege then null; end;
  raise notice 'OK leitor não vê nem cria links';
end $$;
reset role;
select chave as chave_ok from mapa_links where nome = 'Pastores' \gset
select chave as chave_velha from mapa_links where nome = 'Antigo' \gset
select count(*) as total from congregacoes \gset

-- Visitante sem login: com a chave ativa vê só o mapa; sem chave, com chave falsa ou desativada, nada.
set role anon; select set_config('request.jwt.claim.sub', '', false);
select set_config('t.ok', :'chave_ok', false), set_config('t.velha', :'chave_velha', false), set_config('t.total', :'total', false);
do $$ declare r jsonb; t text; begin
  r := public.mapa_visitante(current_setting('t.ok'));
  assert jsonb_array_length(r -> 'congregacoes') = current_setting('t.total')::int, 'visitante não recebeu as congregações';
  assert jsonb_array_length(r -> 'areas') > 30, 'visitante não recebeu as áreas';
  t := r::text;
  assert t !~ 'obs secreta', 'vazou observação';
  assert (select bool_and(not (e ? 'observacoes') and not (e ? 'membros') and not (e ? 'congregados') and not (e ? 'membros_ref')) from jsonb_array_elements(r -> 'congregacoes') e), 'campo proibido';
  assert (select bool_and(not (e ? 'foto')) from jsonb_array_elements(r -> 'areas') e), 'foto do supervisor foi junto';
  assert exists (select 1 from jsonb_array_elements(r -> 'congregacoes') e where e ->> 'dirigente' = 'Dirigente Secreto' and e ->> 'endereco' = 'Rua Secreta 1'), 'dirigente e endereço não vieram';
  assert exists (select 1 from jsonb_array_elements(r -> 'areas') e where e ->> 'responsavel' = 'Supervisor Secreto'), 'supervisor não veio';
  assert exists (select 1 from jsonb_array_elements(r -> 'congregacoes') e where e ->> 'nome' = 'Peniel' and (e ->> 'lat')::float = -1.30), 'posição não veio';
  foreach t in array array[current_setting('t.velha'), 'chave-falsa', '', null] loop
    begin perform public.mapa_visitante(t); raise exception 'link inválido abriu: %', t;
    exception when raise_exception then if sqlerrm <> 'link_invalido' then raise; end if; end;
  end loop;
  begin perform count(*) from congregacoes; raise exception 'anon leu a tabela';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from mapa_links; raise exception 'anon leu os links';
  exception when insufficient_privilege then null; end;
  raise notice 'OK visitante vê só o mapa e só com link ativo';
end $$;
reset role;
do $$ begin
  assert (select acessos from mapa_links where nome = 'Pastores') = 1, 'acesso não contado';
  assert (select acessos from mapa_links where nome = 'Antigo') = 0, 'link desativado contou acesso';
end $$;
\echo VISITANTE: TODOS OS TESTES PASSARAM
