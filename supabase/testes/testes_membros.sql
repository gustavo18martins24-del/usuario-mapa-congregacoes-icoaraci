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
  assert (select data from membros_historico where codigo = 103 and tipo = 'TRANSFERÊNCIA') = (now() at time zone 'America/Belem')::date, 'transferência com a data de Belém';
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
-- 6) Editor não importa; admin importa pelo app sem "sujar" o histórico nem marcar a ficha como editada.
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
do $$ begin
  begin perform public.carga_membros('{"membros":[],"funcoes":[],"historico":[]}'); raise exception 'editor importou';
  exception when raise_exception then if sqlerrm not like 'Somente o administrador%' then raise; end if; end;
  begin perform public.ligar_congregacao('SEM TEMPLO', (select id from congregacoes where nome = 'Betânia')); raise exception 'editor fez triagem';
  exception when raise_exception then if sqlerrm not like 'Somente o administrador%' then raise; end if; end;
  assert (public.resumo_membros() ->> 'total')::int = 2, 'resumo do editor deveria contar só a área dele';
  raise notice 'OK editor não importa nem faz triagem';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare antes int; begin
  antes := (select count(*) from membros_alteracoes);
  perform public.carga_membros($j${"membros": [
    {"codigo": 105, "nome": "Importada Pelo Admin", "tipo": "MEMBRO", "situacao": "ATIVO", "congregacao_origem": "NOME ANTIGO", "revisar": ["congregacao_nao_reconhecida"]},
    {"codigo": 106, "nome": "Outra Do Nome Antigo", "tipo": "MEMBRO", "situacao": "ATIVO", "congregacao_origem": "NOME ANTIGO", "revisar": ["congregacao_nao_reconhecida"]}],
    "funcoes": [{"codigo": 105, "funcao": "AUXILIAR", "inicio": "2001-01-01"}], "historico": []}$j$::jsonb);
  assert (select count(*) from membros_alteracoes) = antes, 'carga do admin gerou histórico de mudanças';
  assert (select atualizado_por is null from membros where codigo = 105), 'carga do admin marcou a ficha como editada';
  assert (select count(*) from membros_funcoes where codigo = 105) = 1, 'carga do admin não gravou a função';
  -- triagem: liga o nome antigo à Betânia
  assert public.ligar_congregacao('NOME ANTIGO', (select id from congregacoes where nome = 'Betânia')) = 2, 'triagem não ligou as 2 fichas';
  assert (select count(*) from membros where codigo in (105, 106) and congregacao_id is not null and revisar = '{}') = 2, 'triagem não limpou a pendência';
  assert (select count(*) from membros_historico where codigo = 105 and tipo = 'TRANSFERÊNCIA') = 0, 'triagem virou transferência';
  -- recarga mantém a ligação feita na triagem
  perform public.carga_membros($j${"membros": [
    {"codigo": 106, "nome": "Outra Do Nome Antigo", "tipo": "MEMBRO", "situacao": "ATIVO", "congregacao_origem": "NOME ANTIGO", "revisar": ["congregacao_nao_reconhecida"]}],
    "funcoes": [], "historico": []}$j$::jsonb);
  assert (select congregacao_id is not null and revisar = '{}' from membros where codigo = 106), 'recarga desfez a triagem';
  assert (public.resumo_membros() ->> 'total')::int = 7, 'resumo do admin errado';
  assert (public.resumo_membros() -> 'pendencias' ->> 'situacao_desconhecida') is null, 'pendência resolvida ainda contada';
  raise notice 'OK importação pelo admin e triagem';
end $$;
-- Desfazer ligação: ficha editada no app fica; a outra volta para "não reconhecida"; sem transferência; carga deixa de ligar.
do $$ declare r jsonb; lig jsonb; begin
  update membros set telefone = '91999990000' where codigo = 105;   -- edição feita no app pelo admin
  lig := (select x from jsonb_array_elements(public.resumo_membros() -> 'ligacoes') x where x ->> 'origem' = 'NOME ANTIGO');
  assert (lig ->> 'voltam')::int = 1 and (lig ->> 'ficam')::int = 1, 'prévia do desfazer contou errado: ' || lig::text;
  r := public.desfazer_ligacao('NOME ANTIGO');
  assert (r ->> 'voltaram')::int = 1 and (r ->> 'ficaram')::int = 1, 'desfazer contou errado: ' || r::text;
  assert (select congregacao_id is null and 'congregacao_nao_reconhecida' = any (revisar) from membros where codigo = 106), 'ficha não voltou para a triagem';
  assert (select congregacao_id is not null from membros where codigo = 105), 'ficha editada no app foi desligada';
  assert (select count(*) from membros_historico where codigo = 106 and tipo = 'TRANSFERÊNCIA') = 0, 'desfazer virou transferência';
  assert (select count(*) from membros_alteracoes where codigo = 106 and campo = 'congregacao_id') >= 1, 'desfazer não ficou nas alterações';
  assert not exists (select 1 from membros_congregacao_mapa where origem = 'NOME ANTIGO'), 'ligação continua guardada';
  perform public.carga_membros($j${"membros": [
    {"codigo": 106, "nome": "Outra Do Nome Antigo", "tipo": "MEMBRO", "situacao": "ATIVO", "congregacao_origem": "NOME ANTIGO", "revisar": ["congregacao_nao_reconhecida"]}],
    "funcoes": [], "historico": []}$j$::jsonb);
  assert (select congregacao_id is null from membros where codigo = 106), 'recarga religou nome desfeito';
  begin perform public.desfazer_ligacao('NOME ANTIGO'); raise exception 'desfez duas vezes';
  exception when others then if sqlerrm = 'desfez duas vezes' then raise; end if; end;
  raise notice 'OK desfazer ligação';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
do $$ begin
  begin perform public.desfazer_ligacao('X'); raise exception 'editor desfez';
  exception when others then if sqlerrm = 'editor desfez' then raise; end if; end;
  assert jsonb_array_length(public.resumo_membros() -> 'ligacoes') = 0, 'editor viu ligações';
  raise notice 'OK editor não desfaz ligação';
end $$;
reset role;
-- Excluir congregação: as fichas dela vão para a Triagem em vez de sumir
insert into congregacoes (id, nome, area) values ('11111111-1111-1111-1111-111111111111', 'Congregação Temporária', 'Área 6');
insert into membros (codigo, nome, tipo, situacao, congregacao_id) values (990001, 'Ficha da Temporária', 'MEMBRO', 'ATIVO', '11111111-1111-1111-1111-111111111111');
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
delete from congregacoes where id = '11111111-1111-1111-1111-111111111111';
reset role;
do $$ begin
  assert (select congregacao_id is null and 'congregacao_nao_reconhecida' = any (revisar) and congregacao_origem = 'CONGREGAÇÃO TEMPORÁRIA'
          from membros where codigo = 990001), 'ficha da congregação excluída não foi para a triagem';
  assert not exists (select 1 from membros_historico where codigo = 990001 and tipo = 'TRANSFERÊNCIA'), 'exclusão virou transferência';
  raise notice 'OK congregação excluída manda as fichas para a triagem';
end $$;
delete from membros where codigo = 990001;
\echo MEMBROS: TODOS OS TESTES PASSARAM
