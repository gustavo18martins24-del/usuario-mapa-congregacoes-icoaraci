-- Testes das fotos dos membros (rodar depois de testes_membros.sql, no mesmo banco, com dados FICTÍCIOS).
\set ON_ERROR_STOP on
reset role;
do $$ begin
  assert public.codigo_da_foto('m/123.jpg') = 123 and public.codigo_da_foto('p/7.jpg') = 7, 'caminho válido não reconhecido';
  assert public.codigo_da_foto('x/123.jpg') is null and public.codigo_da_foto('m/123.png') is null
     and public.codigo_da_foto('m/../123.jpg') is null, 'caminho estranho aceito';
  assert (select not public from storage.buckets where id = 'fotos-membros'), 'balde de fotos não é privado';
  raise notice 'OK balde privado e caminhos';
end $$;

-- Ninguém sem login vê ou envia foto.
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('fotos-membros', 'm/101.jpg'); raise exception 'anon enviou foto';
  exception when insufficient_privilege then null; end;
  raise notice 'OK anon não envia foto';
end $$;
reset role;

-- Admin: envia (Triagem), marca e vê.
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare antes int; s jsonb; por uuid; em timestamptz; begin
  select atualizado_por, atualizado_em into por, em from membros where codigo = 101;
  insert into storage.objects (bucket_id, name) values ('fotos-membros', 'm/101.jpg'), ('fotos-membros', 'p/101.jpg'),
                                                       ('fotos-membros', 'm/103.jpg'), ('fotos-membros', 'p/103.jpg');
  begin insert into storage.objects (bucket_id, name) values ('fotos-membros', 'm/999999.jpg'); raise exception 'foto de ficha inexistente aceita';
  exception when insufficient_privilege then null; end;
  antes := (select count(*) from membros_alteracoes);
  assert public.marcar_fotos(array[101, 103]) = 2, 'marcar_fotos não marcou 2';
  assert (select count(*) from membros_alteracoes) = antes, 'envio em massa poluiu as alterações';
  assert (select atualizado_por is not distinct from por and foto_origem = 'selfmaster' from membros where codigo = 101), 'envio em massa marcou a ficha como editada';
  s := public.situacao_fotos();
  assert jsonb_array_length(s -> 'com_foto') = 2 and jsonb_array_length(s -> 'existentes') = (select count(*) from membros), 'situacao_fotos errada: ' || s::text;
  assert (select count(*) from storage.objects where bucket_id = 'fotos-membros') = 4, 'admin não vê as fotos';
  raise notice 'OK admin envia, marca e vê';
end $$;

-- Editor da Área 6: vê só as fotos da área dele; troca só as da área; não usa o envio em massa.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
do $$ declare area6 int; begin
  area6 := (select count(*) from storage.objects o where public.area_da_congregacao((select congregacao_id from membros where codigo = public.codigo_da_foto(o.name))) = 'Área 6');
  assert (select count(*) from storage.objects) = area6, 'editor viu foto de fora da área';
  begin perform public.marcar_fotos(array[101]); raise exception 'editor usou envio em massa';
  exception when others then if sqlerrm = 'editor usou envio em massa' then raise; end if; end;
  -- ficha de outra área: nem envia, nem muda
  begin insert into storage.objects (bucket_id, name) values ('fotos-membros', 'm/102.jpg'); raise exception 'editor enviou foto de outra área';
  exception when insufficient_privilege then null; end;
  begin perform public.definir_foto(102, true); raise exception 'editor mudou foto de outra área';
  exception when others then if sqlerrm = 'editor mudou foto de outra área' then raise; end if; end;
  raise notice 'OK editor limitado à área';
end $$;
reset role;

-- Leitor não vê foto nenhuma.
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
do $$ begin
  assert (select count(*) from storage.objects) = 0, 'leitor viu fotos';
  raise notice 'OK leitor não vê fotos';
end $$;

-- Trocar e remover na ficha (admin) ficam nas Alterações.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  perform public.definir_foto(103, true);
  assert (select foto_origem = 'app' and foto_em is not null from membros where codigo = 103), 'troca não gravou';
  assert (select depois from membros_alteracoes where codigo = 103 and campo = 'foto' order by em desc, id desc limit 1) = 'foto trocada', 'troca não anotada';
  perform public.definir_foto(103, false);
  assert (select foto_em is null and foto_origem is null from membros where codigo = 103), 'remoção não gravou';
  assert (select depois from membros_alteracoes where codigo = 103 and campo = 'foto' order by em desc, id desc limit 1) = 'foto removida', 'remoção não anotada';
  raise notice 'OK trocar e remover anotados';
end $$;
reset role;
\echo FOTOS: TODOS OS TESTES PASSARAM
