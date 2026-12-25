-- =====================================================================
-- Cadastro de Membros – Distrito Icoaraci (sistema reserva do Selfmaster)
-- Execute no SQL Editor do Supabase DEPOIS de schema.sql. Idempotente.
--
-- LGPD: esta tabela guarda CPF, RG, endereço, telefone e filiação.
--   • Nada é visível para quem não está logado (anon).
--   • Admin vê e edita todos; editor vê e edita só os membros das congregações da SUA área;
--     leitor e pendente não veem membros.
--   • Os dados vêm de um script local (dados_privados/, fora do GitHub); o repositório só tem o código.
--
-- Regras para não confundir pessoas:
--   • codigo = o código do Selfmaster, preservado. Nunca muda e nunca é reaproveitado.
--   • Fichas novas criadas aqui recebem códigos a partir de 23357 (depois do maior do Selfmaster).
--   • Ninguém apaga ficha: quem sai muda de situação (MUDANÇA, OBITO, DESLIGADO…).
-- =====================================================================

create extension if not exists pg_trgm;

create sequence if not exists public.membros_codigo_seq start 23357;

create table if not exists public.membros (
  codigo              integer primary key default nextval('public.membros_codigo_seq'),
  nome                text not null check (length(trim(nome)) > 1),
  -- nome sem acento e em minúsculas, para a busca ("joao" acha "João")
  nome_busca          text generated always as (
                        translate(lower(nome), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')) stored,
  data_nascimento     date,
  sexo                text check (sexo in ('MASCULINO', 'FEMININO')),
  estado_civil        text,
  tipo_sanguineo      text,
  naturalidade        text,
  uf                  text,
  grau_instrucao      text,
  formacao            text,
  profissao           text,
  -- documentos
  rg                  text,
  cpf                 text check (cpf ~ '^\d{11}$'),       -- só os 11 dígitos
  titulo_eleitoral    text,
  zona                text,
  secao               text,
  -- endereço e contato
  endereco            text,
  numero              text,
  bairro              text,
  cidade              text,
  cep                 text,
  telefone            text,
  whatsapp            text,
  email               text,
  -- família
  mae                 text,
  pai                 text,
  conjuge             text,
  qtd_filhos          smallint check (qtd_filhos between 0 and 40),
  -- igreja
  tipo                text not null default 'MEMBRO' check (tipo in ('MEMBRO', 'CONGREGADO')),
  situacao            text not null default 'ATIVO' check (situacao in
                        ('ATIVO', 'AFASTADO', 'DISCIPLINADO', 'MUDANÇA', 'DECLARAÇÃO DE MUDANÇA',
                         'DESLIGADO', 'OBITO', 'DESCONHECIDO')),
  congregacao_id      uuid references public.congregacoes(id) on delete set null,
  congregacao_origem  text,              -- nome como veio do Selfmaster (para conferir o casamento)
  registro            text,
  livro               text,
  pagina              text,
  cargo               text,              -- cargo atual (auxiliar, diácono, presbítero…)
  departamento        text,
  dizimista           boolean not null default false,
  missoes             boolean not null default false,
  aluno_ebd           boolean not null default false,
  celulas             boolean not null default false,
  ajuda_social        boolean not null default false,
  -- entrada e batismos
  data_conversao      date,
  local_conversao     text,
  data_recebimento    date,
  tipo_recebimento    text check (tipo_recebimento in ('BATISMO', 'ACLAMAÇÃO', 'CARTA DE MUDANÇA')),
  local_origem        text,
  data_batismo        date,
  local_batismo       text,
  data_batismo_es     date,
  local_batismo_es    text,
  -- convenção
  teologia            boolean not null default false,
  local_teologia      text,
  probatorio          boolean not null default false,
  probatorio_inicio   date,
  probatorio_fim      date,
  numero_comieadepa   text,
  numero_cgadb        text,
  -- foto (o arquivo vai para o Storage depois; aqui fica o nome)
  foto_arquivo        text,
  -- carimbos
  revisar             text[] not null default '{}',   -- pendências de triagem (ver comentário abaixo)
  selfmaster_usuario  text,
  selfmaster_inclusao date,
  selfmaster_atualizacao date,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  atualizado_por      uuid references auth.users(id) on delete set null
);
comment on column public.membros.revisar is
  'Pendências para triagem manual: congregacao_nao_reconhecida, situacao_desconhecida, nascimento_suspeito, '
  'batismo_antes_do_nascimento, cpf_repetido, cpf_invalido, possivel_duplicado. Nunca apaga a ficha.';

create index if not exists membros_busca_nome on public.membros using gin (nome_busca gin_trgm_ops);
create index if not exists membros_cpf on public.membros (cpf);
create index if not exists membros_congregacao on public.membros (congregacao_id);
create index if not exists membros_situacao on public.membros (situacao, tipo);

-- Histórico na igreja: conversão, batismos, recebimento, transferências, mudanças de situação…
create table if not exists public.membros_historico (
  id          bigint generated always as identity primary key,
  codigo      integer not null references public.membros(codigo) on delete restrict,
  data        date,
  tipo        text not null check (tipo in ('CONVERSÃO', 'BATISMO NAS ÁGUAS', 'BATISMO NO ESPÍRITO SANTO',
                'RECEBIMENTO', 'TRANSFERÊNCIA', 'SITUAÇÃO', 'DISCIPLINA', 'OUTRO')),
  descricao   text,
  local       text,
  origem      text not null default 'app' check (origem in ('selfmaster', 'app')),
  criado_em   timestamptz not null default now(),
  criado_por  uuid default auth.uid() references auth.users(id) on delete set null
);
create index if not exists membros_historico_codigo on public.membros_historico (codigo, data);

-- Histórico de funções: auxiliar, diácono, presbítero… com início e fim.
create table if not exists public.membros_funcoes (
  id          bigint generated always as identity primary key,
  codigo      integer not null references public.membros(codigo) on delete restrict,
  funcao      text not null check (funcao in ('AUXILIAR', 'DIÁCONO', 'PRESBÍTERO', 'EVANGELISTA LOCAL',
                'EVANGELISTA', 'PASTOR', 'DIRIGENTE', 'MISSIONÁRIO(A)')),
  inicio      date,
  fim         date check (fim is null or inicio is null or fim >= inicio),
  observacao  text,
  origem      text not null default 'app' check (origem in ('selfmaster', 'app')),
  criado_em   timestamptz not null default now(),
  criado_por  uuid default auth.uid() references auth.users(id) on delete set null
);
create index if not exists membros_funcoes_codigo on public.membros_funcoes (codigo, inicio);
create unique index if not exists membros_funcoes_unica on public.membros_funcoes (codigo, funcao, coalesce(inicio, '0001-01-01'));

-- Histórico de mudanças na ficha: quem mudou, quando, qual campo, de quê para quê. Só o banco escreve aqui.
create table if not exists public.membros_alteracoes (
  id             bigint generated always as identity primary key,
  codigo         integer not null,
  em             timestamptz not null default now(),
  usuario        uuid,
  usuario_nome   text,
  campo          text not null,
  antes          text,
  depois         text
);
create index if not exists membros_alteracoes_codigo on public.membros_alteracoes (codigo, em desc);

-- Correspondências decididas na triagem: nome do Selfmaster → congregação. A carga também usa esta tabela.
create table if not exists public.membros_congregacao_mapa (
  origem          text primary key,
  congregacao_id  uuid not null references public.congregacoes(id) on delete cascade,
  definido_em     timestamptz not null default now(),
  definido_por    uuid default auth.uid() references auth.users(id) on delete set null
);
alter table public.membros_congregacao_mapa enable row level security;
revoke all on public.membros_congregacao_mapa from anon;
grant select on public.membros_congregacao_mapa to authenticated;
drop policy if exists mapa_ver on public.membros_congregacao_mapa;
create policy mapa_ver on public.membros_congregacao_mapa for select to authenticated using (public.meu_papel() = 'admin');

-- ---------- Funções auxiliares ----------
-- Área da congregação de um membro (para a regra do editor).
create or replace function public.area_da_congregacao(cid uuid) returns text
  language sql stable security definer set search_path = public as
$$ select area from public.congregacoes where id = cid $$;

create or replace function public.pode_ver_membro(cid uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select public.meu_papel() = 'admin'
       or (public.meu_papel() = 'editor' and cid is not null and public.area_da_congregacao(cid) = public.minha_area()) $$;

create or replace function public.pode_ver_codigo(cod integer) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.membros m where m.codigo = cod and public.pode_ver_membro(m.congregacao_id)) $$;

-- ---------- Gatilhos ----------
-- O código nunca muda; carimbo de quem alterou; CPF guardado só com dígitos.
create or replace function public.membros_antes() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'UPDATE' and new.codigo <> old.codigo then
    raise exception 'O código do membro não pode ser alterado (%).', old.codigo;
  end if;
  new.cpf := nullif(regexp_replace(coalesce(new.cpf, ''), '\D', '', 'g'), '');
  -- pendência resolvida some sozinha
  if new.situacao <> 'DESCONHECIDO' then new.revisar := array_remove(new.revisar, 'situacao_desconhecida'); end if;
  if new.congregacao_id is not null then new.revisar := array_remove(new.revisar, 'congregacao_nao_reconhecida'); end if;
  new.atualizado_em := now();
  if current_user in ('authenticated', 'anon') then new.atualizado_por := auth.uid(); end if;
  return new;
end
$$;
drop trigger if exists membros_antes on public.membros;
create trigger membros_antes before insert or update on public.membros
  for each row execute function public.membros_antes();

-- Registra cada campo alterado e gera eventos automáticos no histórico (transferência e situação).
create or replace function public.membros_depois() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  k text; a jsonb; d jsonb; quem text;
  ignorar text[] := array['nome_busca', 'atualizado_em', 'atualizado_por', 'criado_em'];
begin
  -- a carga do Selfmaster (postgres/service_role) não polui o histórico de mudanças.
  -- (função security definer: current_user seria o dono, por isso olhamos o papel da requisição)
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon')
     or current_setting('app.carga', true) = '1' then return new; end if;
  select coalesce(nome, email) into quem from public.perfis where id = auth.uid();
  if tg_op = 'INSERT' then
    insert into public.membros_alteracoes (codigo, usuario, usuario_nome, campo, depois)
    values (new.codigo, auth.uid(), quem, 'ficha criada', new.nome);
    return new;
  end if;
  a := to_jsonb(old); d := to_jsonb(new);
  for k in select jsonb_object_keys(d) loop
    if k <> all (ignorar) and (a -> k) is distinct from (d -> k) then
      insert into public.membros_alteracoes (codigo, usuario, usuario_nome, campo, antes, depois)
      values (new.codigo, auth.uid(), quem, k, a ->> k, d ->> k);
    end if;
  end loop;
  if new.congregacao_id is distinct from old.congregacao_id and coalesce(current_setting('app.triagem', true), '') <> '1' then
    insert into public.membros_historico (codigo, data, tipo, descricao, criado_por)
    values (new.codigo, (now() at time zone 'America/Belem')::date, 'TRANSFERÊNCIA',
      coalesce((select nome from public.congregacoes where id = old.congregacao_id), old.congregacao_origem, '—') || ' → ' ||
      coalesce((select nome from public.congregacoes where id = new.congregacao_id), '—'), auth.uid());
  end if;
  if new.situacao is distinct from old.situacao then
    insert into public.membros_historico (codigo, data, tipo, descricao, criado_por)
    values (new.codigo, (now() at time zone 'America/Belem')::date, 'SITUAÇÃO', old.situacao || ' → ' || new.situacao, auth.uid());
  end if;
  return new;
end
$$;
drop trigger if exists membros_depois on public.membros;
create trigger membros_depois after insert or update on public.membros
  for each row execute function public.membros_depois();

-- Mudanças nas funções também entram no histórico de mudanças da ficha.
create or replace function public.membros_funcoes_log() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare quem text; r record;
begin
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon')
     or current_setting('app.carga', true) = '1' then return coalesce(new, old); end if;
  select coalesce(nome, email) into quem from public.perfis where id = auth.uid();
  r := coalesce(new, old);
  insert into public.membros_alteracoes (codigo, usuario, usuario_nome, campo, antes, depois)
  values (r.codigo, auth.uid(), quem, 'função ' || lower(r.funcao),
    case when tg_op <> 'INSERT' then concat_ws(' – ', to_char(old.inicio, 'DD/MM/YYYY'), to_char(old.fim, 'DD/MM/YYYY')) end,
    case when tg_op <> 'DELETE' then concat_ws(' – ', to_char(new.inicio, 'DD/MM/YYYY'), to_char(new.fim, 'DD/MM/YYYY')) end);
  return coalesce(new, old);
end
$$;
drop trigger if exists membros_funcoes_log on public.membros_funcoes;
create trigger membros_funcoes_log after insert or update or delete on public.membros_funcoes
  for each row execute function public.membros_funcoes_log();

-- Congregação excluída: as fichas dela não podem sumir em silêncio. Ficam sem congregação (a chave estrangeira faz isso)
-- e marcadas como "congregação não reconhecida", para aparecerem na Triagem e serem ligadas a outra congregação.
create or replace function public.congregacao_excluida() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  perform set_config('app.triagem', '1', true);   -- não é transferência
  update public.membros
     set congregacao_id = null,
         revisar = array_append(array_remove(revisar, 'congregacao_nao_reconhecida'), 'congregacao_nao_reconhecida'),
         congregacao_origem = coalesce(congregacao_origem, upper(old.nome))
   where congregacao_id = old.id;
  perform set_config('app.triagem', '', true);
  return old;
end
$$;
drop trigger if exists congregacao_excluida on public.congregacoes;
create trigger congregacao_excluida before delete on public.congregacoes
  for each row execute function public.congregacao_excluida();

-- ---------- Segurança (RLS) ----------
alter table public.membros            enable row level security;
alter table public.membros_historico  enable row level security;
alter table public.membros_funcoes    enable row level security;
alter table public.membros_alteracoes enable row level security;

revoke all on public.membros, public.membros_historico, public.membros_funcoes, public.membros_alteracoes from anon;
grant select, insert, update on public.membros to authenticated;
grant select, insert, update, delete on public.membros_historico, public.membros_funcoes to authenticated;
grant select on public.membros_alteracoes to authenticated;
grant usage on sequence public.membros_codigo_seq to authenticated;

drop policy if exists membros_ver on public.membros;
create policy membros_ver on public.membros for select to authenticated using (public.pode_ver_membro(congregacao_id));
drop policy if exists membros_criar on public.membros;
create policy membros_criar on public.membros for insert to authenticated with check (public.pode_ver_membro(congregacao_id));
drop policy if exists membros_editar on public.membros;
create policy membros_editar on public.membros for update to authenticated
  using (public.pode_ver_membro(congregacao_id)) with check (public.pode_ver_membro(congregacao_id));
-- sem política de DELETE: ninguém apaga ficha pelo app

drop policy if exists hist_ver on public.membros_historico;
create policy hist_ver on public.membros_historico for all to authenticated
  using (public.pode_ver_codigo(codigo)) with check (public.pode_ver_codigo(codigo) and origem = 'app');
drop policy if exists func_ver on public.membros_funcoes;
create policy func_ver on public.membros_funcoes for all to authenticated
  using (public.pode_ver_codigo(codigo)) with check (public.pode_ver_codigo(codigo) and origem = 'app');
drop policy if exists alt_ver on public.membros_alteracoes;
create policy alt_ver on public.membros_alteracoes for select to authenticated using (public.pode_ver_codigo(codigo));

-- ---------- Carga do Selfmaster ----------
-- Recebe um lote {membros:[…], funcoes:[…], historico:[…]} já normalizado por scripts/importar_membros.py.
-- Upsert por código: rodar de novo não duplica. Fichas que alguém já editou no app (atualizado_por preenchido)
-- não são sobrescritas. Só o papel de serviço (script local) ou o postgres pode chamar.
create or replace function public.carga_membros(lote jsonb) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare n_m int; n_f int; n_h int; codigos int[];
begin
  if coalesce(current_setting('role', true), '') in ('authenticated', 'anon') and coalesce(public.meu_papel(), '') <> 'admin' then
    raise exception 'Somente o administrador pode importar a base de membros.';
  end if;
  perform set_config('app.carga', '1', true);   -- a carga não conta como edição feita no app
  with dados as (
    select x.*, coalesce((select c.id from public.congregacoes c where c.nome = x.congregacao_nome limit 1),
                         (select mp.congregacao_id from public.membros_congregacao_mapa mp
                           where mp.origem = coalesce(x.congregacao_origem, '(vazio)'))) as cid
    from jsonb_to_recordset(lote -> 'membros') as x(
      codigo int, nome text, data_nascimento date, sexo text, estado_civil text, tipo_sanguineo text, naturalidade text, uf text,
      grau_instrucao text, formacao text, profissao text, rg text, cpf text, titulo_eleitoral text, zona text, secao text,
      endereco text, numero text, bairro text, cidade text, cep text, telefone text, whatsapp text, email text,
      mae text, pai text, conjuge text, qtd_filhos smallint, tipo text, situacao text, congregacao_nome text, congregacao_origem text,
      registro text, livro text, pagina text, cargo text, departamento text, dizimista boolean, missoes boolean, aluno_ebd boolean,
      ajuda_social boolean, data_conversao date, local_conversao text, data_recebimento date, tipo_recebimento text, local_origem text,
      data_batismo date, local_batismo text, data_batismo_es date, local_batismo_es text, teologia boolean, local_teologia text,
      probatorio boolean, probatorio_inicio date, probatorio_fim date, numero_comieadepa text, numero_cgadb text, foto_arquivo text,
      revisar text[], selfmaster_usuario text, selfmaster_inclusao date, selfmaster_atualizacao date)
  ), dados2 as (
    select d.*, case when d.cid is not null then array_remove(d.revisar, 'congregacao_nao_reconhecida') else d.revisar end as revisar2
    from dados d
  ), gravados as (
    insert into public.membros as m (codigo, nome, data_nascimento, sexo, estado_civil, tipo_sanguineo, naturalidade, uf, grau_instrucao,
      formacao, profissao, rg, cpf, titulo_eleitoral, zona, secao, endereco, numero, bairro, cidade, cep, telefone, whatsapp, email,
      mae, pai, conjuge, qtd_filhos, tipo, situacao, congregacao_id, congregacao_origem, registro, livro, pagina, cargo, departamento,
      dizimista, missoes, aluno_ebd, ajuda_social, data_conversao, local_conversao, data_recebimento, tipo_recebimento, local_origem,
      data_batismo, local_batismo, data_batismo_es, local_batismo_es, teologia, local_teologia, probatorio, probatorio_inicio,
      probatorio_fim, numero_comieadepa, numero_cgadb, foto_arquivo, revisar, selfmaster_usuario, selfmaster_inclusao, selfmaster_atualizacao)
    select codigo, nome, data_nascimento, sexo, estado_civil, tipo_sanguineo, naturalidade, uf, grau_instrucao,
      formacao, profissao, rg, cpf, titulo_eleitoral, zona, secao, endereco, numero, bairro, cidade, cep, telefone, whatsapp, email,
      mae, pai, conjuge, qtd_filhos, coalesce(tipo, 'MEMBRO'), coalesce(situacao, 'DESCONHECIDO'), cid, congregacao_origem, registro, livro, pagina, cargo, departamento,
      coalesce(dizimista, false), coalesce(missoes, false), coalesce(aluno_ebd, false), coalesce(ajuda_social, false), data_conversao, local_conversao, data_recebimento, tipo_recebimento, local_origem,
      data_batismo, local_batismo, data_batismo_es, local_batismo_es, coalesce(teologia, false), local_teologia, coalesce(probatorio, false), probatorio_inicio,
      probatorio_fim, numero_comieadepa, numero_cgadb, foto_arquivo, coalesce(revisar2, '{}'), selfmaster_usuario, selfmaster_inclusao,
      selfmaster_atualizacao
    from dados2
    on conflict (codigo) do update set
      nome = excluded.nome, data_nascimento = excluded.data_nascimento, sexo = excluded.sexo, estado_civil = excluded.estado_civil,
      tipo_sanguineo = excluded.tipo_sanguineo, naturalidade = excluded.naturalidade, uf = excluded.uf,
      grau_instrucao = excluded.grau_instrucao, formacao = excluded.formacao, profissao = excluded.profissao, rg = excluded.rg,
      cpf = excluded.cpf, titulo_eleitoral = excluded.titulo_eleitoral, zona = excluded.zona, secao = excluded.secao,
      endereco = excluded.endereco, numero = excluded.numero, bairro = excluded.bairro, cidade = excluded.cidade, cep = excluded.cep,
      telefone = excluded.telefone, whatsapp = excluded.whatsapp, email = excluded.email, mae = excluded.mae, pai = excluded.pai,
      conjuge = excluded.conjuge, qtd_filhos = excluded.qtd_filhos, tipo = excluded.tipo, situacao = excluded.situacao,
      congregacao_id = excluded.congregacao_id, congregacao_origem = excluded.congregacao_origem, registro = excluded.registro,
      livro = excluded.livro, pagina = excluded.pagina, cargo = excluded.cargo, departamento = excluded.departamento,
      dizimista = excluded.dizimista, missoes = excluded.missoes, aluno_ebd = excluded.aluno_ebd, ajuda_social = excluded.ajuda_social,
      data_conversao = excluded.data_conversao, local_conversao = excluded.local_conversao, data_recebimento = excluded.data_recebimento,
      tipo_recebimento = excluded.tipo_recebimento, local_origem = excluded.local_origem, data_batismo = excluded.data_batismo,
      local_batismo = excluded.local_batismo, data_batismo_es = excluded.data_batismo_es, local_batismo_es = excluded.local_batismo_es,
      teologia = excluded.teologia, local_teologia = excluded.local_teologia, probatorio = excluded.probatorio,
      probatorio_inicio = excluded.probatorio_inicio, probatorio_fim = excluded.probatorio_fim,
      numero_comieadepa = excluded.numero_comieadepa, numero_cgadb = excluded.numero_cgadb, foto_arquivo = excluded.foto_arquivo,
      revisar = excluded.revisar, selfmaster_usuario = excluded.selfmaster_usuario, selfmaster_inclusao = excluded.selfmaster_inclusao,
      selfmaster_atualizacao = excluded.selfmaster_atualizacao
    where m.atualizado_por is null
    returning m.codigo
  )
  select array_agg(codigo) into codigos from gravados;
  n_m := coalesce(array_length(codigos, 1), 0);
  -- funções e histórico vindos do Selfmaster são refeitos só para as fichas gravadas agora (os do app ficam intactos)
  delete from public.membros_funcoes where origem = 'selfmaster' and codigo = any (codigos);
  delete from public.membros_historico where origem = 'selfmaster' and codigo = any (codigos);
  insert into public.membros_funcoes (codigo, funcao, inicio, origem)
    select codigo, funcao, inicio, 'selfmaster' from jsonb_to_recordset(lote -> 'funcoes') as f(codigo int, funcao text, inicio date)
    where codigo = any (codigos) on conflict do nothing;
  get diagnostics n_f = row_count;
  insert into public.membros_historico (codigo, data, tipo, descricao, local, origem)
    select codigo, data, tipo, descricao, local, 'selfmaster'
    from jsonb_to_recordset(lote -> 'historico') as h(codigo int, data date, tipo text, descricao text, local text)
    where codigo = any (codigos);
  get diagnostics n_h = row_count;
  -- próxima ficha criada no app nunca reaproveita um código do Selfmaster
  perform setval('public.membros_codigo_seq', greatest((select max(codigo) from public.membros), 23356));
  perform set_config('app.carga', '', true);
  return jsonb_build_object('membros', n_m, 'funcoes', n_f, 'historico', n_h);
end
$$;
revoke all on function public.carga_membros(jsonb) from public, anon;
grant execute on function public.carga_membros(jsonb) to authenticated;   -- a própria função só aceita admin

-- ---------- Resumo e triagem ----------
-- Números da tela de membros. Respeita as permissões de quem chama (editor só conta a área dele).
create or replace function public.resumo_membros() returns jsonb
  language sql stable security invoker set search_path = public as
$$
  select jsonb_build_object(
    'total', count(*),
    'ativos', count(*) filter (where situacao = 'ATIVO'),
    'membros_ativos', count(*) filter (where situacao = 'ATIVO' and tipo = 'MEMBRO'),
    'congregados_ativos', count(*) filter (where situacao = 'ATIVO' and tipo = 'CONGREGADO'),
    'revisar', count(*) filter (where revisar <> '{}'),
    'pendencias', coalesce((select jsonb_object_agg(f, n) from (select unnest(revisar) f, count(*) n from public.membros group by 1) x), '{}'),
    'nao_reconhecidas', coalesce((select jsonb_agg(jsonb_build_object('origem', o, 'fichas', n, 'ativos', a) order by n desc)
       from (select coalesce(congregacao_origem, '(vazio)') o, count(*) n, count(*) filter (where situacao = 'ATIVO') a
             from public.membros where congregacao_id is null group by 1) y), '[]'),
    -- ligações feitas na triagem (só o admin enxerga a tabela de correspondências; para os demais vem vazio)
    'ligacoes', coalesce((select jsonb_agg(jsonb_build_object('origem', mp.origem, 'congregacao_id', mp.congregacao_id,
         'definido_em', mp.definido_em, 'definido_por', (select coalesce(pf.nome, pf.email) from public.perfis pf where pf.id = mp.definido_por),
         'voltam', (select count(*) from public.membros m2 where coalesce(m2.congregacao_origem, '(vazio)') = mp.origem
                     and m2.congregacao_id = mp.congregacao_id and m2.atualizado_por is null),
         'ficam', (select count(*) from public.membros m2 where coalesce(m2.congregacao_origem, '(vazio)') = mp.origem
                     and m2.congregacao_id = mp.congregacao_id and m2.atualizado_por is not null))
       order by mp.definido_em desc) from public.membros_congregacao_mapa mp), '[]'))
  from public.membros
$$;
grant execute on function public.resumo_membros() to authenticated;

-- Liga de uma vez todas as fichas de um nome do Selfmaster a uma congregação (triagem, só admin).
-- Fica no histórico de mudanças de cada ficha, mas não vira "transferência" (a pessoa não mudou de igreja).
create or replace function public.ligar_congregacao(p_origem text, p_cid uuid) returns integer
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  if coalesce(public.meu_papel(), '') <> 'admin' then raise exception 'Somente o administrador faz a triagem.'; end if;
  if not exists (select 1 from public.congregacoes where id = p_cid) then raise exception 'Congregação não encontrada.'; end if;
  insert into public.membros_congregacao_mapa (origem, congregacao_id) values (p_origem, p_cid)
    on conflict (origem) do update set congregacao_id = excluded.congregacao_id, definido_em = now(), definido_por = auth.uid();
  perform set_config('app.triagem', '1', true);
  update public.membros set congregacao_id = p_cid, revisar = array_remove(revisar, 'congregacao_nao_reconhecida')
   where congregacao_id is null and coalesce(congregacao_origem, '(vazio)') = p_origem;
  get diagnostics n = row_count;
  perform set_config('app.triagem', '', true);
  return n;
end
$$;
revoke all on function public.ligar_congregacao(text, uuid) from public, anon;
grant execute on function public.ligar_congregacao(text, uuid) to authenticated;

-- Desfaz uma ligação da triagem (só admin): as fichas que ela ligou voltam para "congregação não reconhecida".
-- Fichas editadas no app (atualizado_por preenchido) ficam onde estão, para não perder correções feitas à mão.
-- Não vira "transferência"; cada ficha registra a mudança na aba Alterações. Próximas cargas deixam de ligar esse nome.
create or replace function public.desfazer_ligacao(p_origem text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare cid uuid; n int; f int;
begin
  if coalesce(public.meu_papel(), '') <> 'admin' then raise exception 'Somente o administrador faz a triagem.'; end if;
  select congregacao_id into cid from public.membros_congregacao_mapa where origem = p_origem;
  if cid is null then raise exception 'Essa ligação não existe mais (talvez já tenha sido desfeita).'; end if;
  perform set_config('app.triagem', '1', true);
  update public.membros
     set congregacao_id = null,
         revisar = case when 'congregacao_nao_reconhecida' = any (revisar) then revisar else revisar || 'congregacao_nao_reconhecida'::text end
   where coalesce(congregacao_origem, '(vazio)') = p_origem and congregacao_id = cid and atualizado_por is null;
  get diagnostics n = row_count;
  perform set_config('app.triagem', '', true);
  select count(*) into f from public.membros where coalesce(congregacao_origem, '(vazio)') = p_origem and congregacao_id = cid;
  delete from public.membros_congregacao_mapa where origem = p_origem;
  return jsonb_build_object('voltaram', n, 'ficaram', f);
end
$$;
revoke all on function public.desfazer_ligacao(text) from public, anon;
grant execute on function public.desfazer_ligacao(text) to authenticated;
