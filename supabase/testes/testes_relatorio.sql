-- Testes do Relatório Espiritual: só administradores leem e gravam.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'adm@ex.com'),
 ('00000000-0000-0000-0000-0000000000e1', 'edi@ex.com'),
 ('00000000-0000-0000-0000-0000000000f1', 'lei@ex.com');
update perfis set papel = 'admin' where email = 'adm@ex.com';
update perfis set papel = 'editor', area = 'Área 9' where email = 'edi@ex.com';
update perfis set papel = 'leitor' where email = 'lei@ex.com';

-- Admin grava e regrava (upsert por área+ano+mês)
set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into relatorios_espirituais (area, ano, mes, status, origem) values ('Área 9', 2026, 10, 'nao_lancado', 'selfmaster');
insert into relatorios_espirituais (area, ano, mes, status, origem) values ('Área 9', 2026, 10, 'entregue', 'selfmaster')
  on conflict (area, ano, mes) do update set status = excluded.status, origem = excluded.origem;
insert into relatorios_espirituais (area, ano, mes, status, lancadas, faltando) values ('Área 12', 2026, 10, 'lancamento_incompleto', '{Porta de Jerusalém}', '{Vale do Louvor,Castelo Forte}');
insert into conferencias_relatorio (ano, origem, meses, registros, nao_reconhecidas) values (2026, 'selfmaster', '{10}', 2, '{FULANO}');
do $$ begin
  assert (select status from relatorios_espirituais where area = 'Área 9' and mes = 10) = 'entregue', 'upsert falhou';
  assert (select conferido_por from relatorios_espirituais where area = 'Área 9') = '00000000-0000-0000-0000-0000000000a1', 'carimbo';
  assert (select count(*) from conferencias_relatorio) = 1, 'conferência';
end $$;
-- Dados inválidos
do $$ begin
  begin insert into relatorios_espirituais (area, ano, mes, status) values ('Área 99', 2026, 1, 'entregue'); raise exception 'aceitou área inexistente';
  exception when foreign_key_violation then null; end;
  begin insert into relatorios_espirituais (area, ano, mes, status) values ('Área 1', 2026, 13, 'entregue'); raise exception 'aceitou mês 13';
  exception when check_violation then null; end;
  begin insert into relatorios_espirituais (area, ano, mes, status) values ('Área 1', 2026, 1, 'incompleto'); raise exception 'aceitou status inválido';
  exception when check_violation then null; end;
end $$;

-- Editor e leitor: não veem nem gravam
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
do $$ begin assert (select count(*) from relatorios_espirituais) = 0, 'editor vê relatórios'; end $$;
do $$ begin
  begin insert into relatorios_espirituais (area, ano, mes, status) values ('Área 9', 2026, 11, 'entregue'); raise exception 'editor gravou';
  exception when insufficient_privilege then null; end;
end $$;
update relatorios_espirituais set status = 'nao_lancado';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
do $$ begin assert (select count(*) from relatorios_espirituais) = 0 and (select count(*) from conferencias_relatorio) = 0, 'leitor vê'; end $$;
reset role; set role anon;
do $$ begin
  begin perform count(*) from relatorios_espirituais; raise exception 'anônimo leu';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select status from relatorios_espirituais where area = 'Área 9' and mes = 10) = 'entregue', 'editor alterou'; end $$;
\echo RELATÓRIO ESPIRITUAL: PERMISSÕES OK
