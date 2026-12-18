-- Testes do cadastro de membros (rodar depois de schema.sql + seed.sql + membros.sql, com dados FICTÍCIOS).
\set ON_ERROR_STOP on
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'admin@ex.com',  '{"nome":"Secretaria"}'),
 ('00000000-0000-0000-0000-00000000000e', 'editor@ex.com', '{"nome":"Líder Área 6"}'),
 ('00000000-0000-0000-0000-00000000000f', 'leitor@ex.com', '{}');
update perfis set papel = 'admin' where email = 'admin@ex.com';
update perfis set papel = 'editor', area = 'Área 6' where email = 'editor@ex.com';
update perfis set papel = 'leitor' where email = 'leitor@ex.com';

-- Carga fictícia: uma ficha na Área 6, uma na Área 1, uma de congregação não reconhecida.
select public.carga_membros($j${
 "membros": [
  {"codigo": 101, "nome": "Maria Exemplo da Silva", "data_nascimento": "1970-03-02", "sexo": "FEMININO", "tipo": "MEMBRO",
   "situacao": "ATIVO", "congregacao_nome": "Betânia", "congregacao_origem": "BETÂNIA", "cpf": "12345678909", "dizimista": true, "revisar": []},
  {"codigo": 102, "nome": "João Teste", "data_nascimento": "1980-01-01", "sexo": "MASCULINO", "tipo": "CONGREGADO",
   "situacao": "ATIVO", "congregacao_nome": "Templo Central", "congregacao_origem": "TEMPLO CENTRAL", "revisar": []},
  {"codigo": 103, "nome": "Pessoa Sem Templo", "data_nascimento": "1990-01-01", "sexo": "FEMININO", "tipo": "MEMBRO",
   "situacao": "DESCONHECIDO", "congregacao_nome": null, "congregacao_origem": "SEM TEMPLO",
   "revisar": ["congregacao_nao_reconhecida", "situacao_desconhecida"]}],
 "funcoes": [{"codigo": 101, "funcao": "AUXILIAR", "inicio": "1998-08-10"}, {"codigo": 101, "funcao": "DIÁCONO", "inicio": "2002-01-28"}],
 "historico": [{"codigo": 101, "data": "1985-05-01", "tipo": "BATISMO NAS ÁGUAS", "local": "Templo Central"}]
}$j$::jsonb);

do $$ begin
  assert (select count(*) from membros) = 3, 'carga não gravou as 3 fichas';
  assert (select congregacao_id is not null from membros where codigo = 101), 'congregação reconhecida não foi ligada';
  assert (select congregacao_id is null and congregacao_origem = 'SEM TEMPLO' from membros where codigo = 103), 'texto original da congregação perdido';
  assert (select count(*) from membros_funcoes where codigo = 101) = 2, 'funções não carregadas';
  assert (select count(*) from membros_alteracoes) = 0, 'carga não deve gerar histórico de mudanças';
  raise notice 'OK carga';
end $$;

-- 1) Ninguém de fora vê membros.
set role anon;
do $$ begin
  begin perform count(*) from membros; raise exception 'anon leu membros'; exception when insufficient_privilege then null; end;
  raise notice 'OK anon sem acesso';
end $$;
reset role;

-- 2) Leitor não vê nenhum membro.
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
do $$ begin assert (select count(*) from membros) = 0, 'leitor viu membros'; raise notice 'OK leitor não vê membros'; end $$;

-- 3) Editor da Área 6 vê e edita só os da área dele.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
do $$ begin
  assert (select array_agg(codigo) from membros) = array[101], 'editor viu membros de outra área';
  update membros set whatsapp = '91 99999-0000' where codigo = 102;  -- de outra área: não deve mudar nada
  update membros set whatsapp = '91 98888-0000' where codigo = 101;
  raise notice 'OK editor restrito à área';
end $$;

-- 4) Admin vê todos, muda congregação/situação e tudo vira histórico. Código nunca muda.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  assert (select count(*) from membros) = 3, 'admin não vê todos';
  assert (select whatsapp from membros where codigo = 102) is null, 'editor alterou membro de outra área';
  update membros set congregacao_id = (select id from congregacoes where nome = 'Templo Central'), situacao = 'ATIVO' where codigo = 103;
  assert (select count(*) from membros_historico where codigo = 103 and tipo = 'TRANSFERÊNCIA' and descricao = 'SEM TEMPLO → Templo Central') = 1, 'transferência não registrada';
  assert (select count(*) from membros_historico where codigo = 103 and tipo = 'SITUAÇÃO') = 1, 'mudança de situação não registrada';
  assert (select count(*) from membros_alteracoes where codigo = 101 and campo = 'whatsapp' and usuario_nome = 'Líder Área 6') = 1, 'alteração do editor não registrada';
  assert (select count(*) from membros_alteracoes where codigo = 103 and campo in ('congregacao_id', 'situacao')) = 2, 'alterações do admin não registradas';
  begin update membros set codigo = 999 where codigo = 101; raise exception 'código mudou'; exception when raise_exception then
    if sqlerrm not like 'O código do membro não pode ser alterado%' then raise; end if; end;
  insert into membros (nome, tipo, situacao, congregacao_id) values ('Ficha Nova', 'MEMBRO', 'ATIVO', (select id from congregacoes where nome = 'Betânia'));
  assert (select max(codigo) from membros) = 23357, 'ficha nova reaproveitou código do Selfmaster';
  insert into membros_funcoes (codigo, funcao, inicio) values (101, 'PRESBÍTERO', '2009-09-28');
  assert (select count(*) from membros_alteracoes where codigo = 101 and campo = 'função presbítero') = 1, 'função nova não registrada';
  begin delete from membros where codigo = 102; exception when others then null; end;
  assert (select count(*) from membros where codigo = 102) = 1, 'ficha foi apagada';
  begin perform public.carga_membros('{}'); raise exception 'admin chamou a carga pelo app'; exception when insufficient_privilege then null; end;
  raise notice 'OK admin, histórico, código fixo, sem apagar';
end $$;
reset role;

-- 5) Recarga não sobrescreve ficha editada no app e não duplica.
select public.carga_membros($j${"membros": [
  {"codigo": 101, "nome": "NOME ANTIGO DO SELFMASTER", "tipo": "MEMBRO", "situacao": "ATIVO", "revisar": []},
  {"codigo": 104, "nome": "Novo do Selfmaster", "tipo": "MEMBRO", "situacao": "ATIVO", "revisar": []}],
  "funcoes": [], "historico": []}$j$::jsonb);
do $$ begin
  assert (select nome from membros where codigo = 101) = 'Maria Exemplo da Silva', 'recarga sobrescreveu ficha editada no app';
  assert (select count(*) from membros_funcoes where codigo = 101) = 3, 'recarga mexeu nas funções de ficha editada';
  assert (select count(*) from membros) = 5, 'recarga duplicou ou não inseriu';
  raise notice 'OK recarga protege edições';
end $$;
\echo MEMBROS: TODOS OS TESTES PASSARAM
