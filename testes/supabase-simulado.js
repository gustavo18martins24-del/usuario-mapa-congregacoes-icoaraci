/* Supabase simulado para testes de interface (substitui vendor/supabase.js nos testes).
 * Reproduz, de forma simplificada, as mesmas regras do supabase/schema.sql. Estado salvo em localStorage. */
(() => {
  const K = 'supabase-simulado';
  const ler = () => JSON.parse(localStorage.getItem(K));
  const gravar = (s) => localStorage.setItem(K, JSON.stringify(s));
  const ok = (data) => ({ data, error: null });
  const falha = (message) => ({ data: null, error: { message } });
  const uid = () => crypto.randomUUID();
  function eu(s) { return s.sessao && s.perfis.find((p) => p.id === s.sessao); }
  const pode = (p, c) => p && (p.papel === 'admin' || (p.papel === 'editor' && c.area === p.area));
  const ver = (p) => p && ['leitor', 'editor', 'admin'].includes(p.papel);

  function executar(tabela, st) {
    const s = ler(), p = eu(s);
    if (!p) return falha('JWT expired');
    if (tabela.startsWith('membros')) return executarMembros(tabela, st, s, p);
    if (tabela === 'mapa_links') {   // só admin (supabase/mapa_visitante.sql)
      if (p.papel !== 'admin') return st.op === 'select' ? ok([]) : falha('new row violates row-level security policy');
      s.mapa_links = s.mapa_links || [];
      const alvo = (r) => st.filtros.every(([c, v]) => r[c] === v);
      if (st.op === 'insert') {
        const l = { chave: uid().replace(/-/g, ''), nome: st.dados[0].nome, criado_por: p.id, criado_em: new Date().toISOString(), desativado_em: null, acessos: 0 };
        s.mapa_links.push(l); gravar(s); return ok(st.maybe || st.retornar ? l : null);
      }
      if (st.op === 'update') { s.mapa_links.filter(alvo).forEach((l) => Object.assign(l, st.dados)); gravar(s); return ok(null); }
      return ok(s.mapa_links.filter(alvo).slice().reverse());
    }
    let linhas = s[tabela];
    const filtra = (r) => st.filtros.every(([c, v]) => r[c] === v);
    if (tabela === 'perfis') {
      if (st.op === 'select') { const r = linhas.filter((x) => (x.id === p.id || p.papel === 'admin') && filtra(x)); return ok(st.maybe ? r[0] ?? null : r); }
      if (st.op === 'update') { linhas.filter(filtra).forEach((x) => { if (p.papel === 'admin') Object.assign(x, st.dados); else if (x.id === p.id) x.nome = st.dados.nome ?? x.nome; }); gravar(s); return ok(null); }
    }
    if (tabela === 'areas') {
      if (st.op === 'update') { if (p.papel !== 'admin') return falha('new row violates row-level security policy'); linhas.filter(filtra).forEach((x) => Object.assign(x, st.dados)); gravar(s); return ok(null); }
      return ok(ver(p) ? linhas.slice().sort((a, b) => a.ordem - b.ordem) : []);
    }
    if (tabela === 'historico') return ok([]);
    if (tabela === 'relatorios_espirituais' || tabela === 'conferencias_relatorio') {
      if (p.papel !== 'admin') return st.op === 'select' ? ok([]) : falha('new row violates row-level security policy');
      s[tabela] = s[tabela] || [];
      if (st.op === 'select') {
        let r = s[tabela].filter(filtra);
        if (st.ordem) r.sort((a, b) => (a[st.ordem] < b[st.ordem] ? 1 : -1));
        return ok(st.limite ? r.slice(0, st.limite) : r);
      }
      if (st.op === 'insert') { st.dados.forEach((d) => s[tabela].push({ ...d, importado_em: new Date().toISOString() })); gravar(s); return ok(null); }
      if (st.op === 'upsert') {
        st.dados.forEach((d) => {
          const i = s[tabela].findIndex((x) => x.area === d.area && x.ano === d.ano && x.mes === d.mes);
          if (i >= 0) s[tabela][i] = { ...d }; else s[tabela].push({ ...d });
        });
        gravar(s); return ok(null);
      }
      if (st.op === 'delete') { s[tabela] = s[tabela].filter((x) => !filtra(x)); gravar(s); return ok(null); }
    }
    if (tabela === 'congregacoes') {
      if (st.op === 'select') return ok(ver(p) ? linhas.filter(filtra) : []);
      if (st.op === 'insert') {
        for (const r of st.dados) if (!pode(p, r)) return falha('new row violates row-level security policy for table "congregacoes"');
        const novas = st.dados.map((r) => ({ id: uid(), sede_area: false, ...r })); s.congregacoes.push(...novas); gravar(s); return ok(novas);
      }
      if (st.op === 'update') {
        const alvo = linhas.filter((x) => filtra(x) && pode(p, x));
        if (alvo.some(() => !pode(p, { ...st.dados, area: st.dados.area ?? alvo[0].area }))) return falha('new row violates row-level security policy');
        if (st.dados.sede_area && alvo.some((x) => linhas.some((y) => y.area === x.area && y.sede_area && y.id !== x.id)))
          return falha('duplicate key value violates unique constraint "congregacoes_uma_sede_por_area"');
        alvo.forEach((x) => Object.assign(x, st.dados)); gravar(s); return ok(st.retornar ? alvo : null);
      }
      if (st.op === 'delete') { if (p.papel === 'admin') s.congregacoes = linhas.filter((x) => !filtra(x)); gravar(s); return ok(null); }
    }
    return falha('operação não simulada');
  }
  // ---------- Membros (mesmas regras de supabase/membros.sql, simplificadas) ----------
  const semAc = (x) => String(x ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const areaCong = (s, cid) => s.congregacoes.find((c) => c.id === cid)?.area;
  const podeMembro = (s, p, cid) => p && (p.papel === 'admin' || (p.papel === 'editor' && cid != null && areaCong(s, cid) === p.area));
  const podeCodigo = (s, p, cod) => { const m = (s.membros || []).find((x) => x.codigo === cod); return m && podeMembro(s, p, m.congregacao_id); };
  const RLS = 'new row violates row-level security policy for table';
  function preparar(s) { s.membros ||= []; s.membros_historico ||= []; s.membros_funcoes ||= []; s.membros_alteracoes ||= []; s.membros_mapa ||= {}; s.seqMembro ||= 23357; s.seqId ||= 1; }
  const log = (s, p, codigo, campo, antes, depois) => s.membros_alteracoes.push({ id: s.seqId++, codigo, em: new Date().toISOString(), usuario: p.id, usuario_nome: p.nome, campo,
    antes: antes == null ? null : String(antes), depois: depois == null ? null : String(depois) });
  function executarMembros(tabela, st, s, p) {
    preparar(s);
    const filtra = (r) => st.filtros.every(([c, v]) => r[c] === v) && st.preds.every((f) => f(r));
    const ordenar = (r) => { if (st.ordem) r.sort((a, b) => (a[st.ordem] < b[st.ordem] ? -1 : a[st.ordem] > b[st.ordem] ? 1 : 0) * (st.asc === false ? -1 : 1)); return r; };
    const fatia = (r) => st.faixa ? r.slice(st.faixa[0], st.faixa[1] + 1) : st.limite ? r.slice(0, st.limite) : r;
    if (tabela === 'membros') {
      if (st.op === 'select') {
        const r = ordenar(s.membros.map((m) => ({ ...m, nome_busca: semAc(m.nome) })).filter((m) => podeMembro(s, p, m.congregacao_id) && filtra(m)));
        if (st.maybe) return ok(r[0] ?? null);
        return { data: fatia(r), error: null, count: r.length };
      }
      if (st.op === 'insert') {
        const novas = [];
        for (const d of st.dados) {
          if (!podeMembro(s, p, d.congregacao_id)) return falha(`${RLS} "membros"`);
          const m = { tipo: 'MEMBRO', situacao: 'ATIVO', revisar: [], ...d, codigo: s.seqMembro++, atualizado_por: p.id, criado_em: new Date().toISOString() };
          s.membros.push(m); log(s, p, m.codigo, 'ficha criada', null, m.nome); novas.push(m);
        }
        gravar(s); return ok(novas);
      }
      if (st.op === 'update') {
        const alvo = s.membros.filter((m) => podeMembro(s, p, m.congregacao_id) && filtra(m));
        const d = st.dados;
        if ('codigo' in d) return falha('O código do membro não pode ser alterado.');
        for (const m of alvo) if (!podeMembro(s, p, 'congregacao_id' in d ? d.congregacao_id : m.congregacao_id)) return falha(`${RLS} "membros"`);
        for (const m of alvo) {
          const antes = { ...m };
          Object.assign(m, d, { atualizado_por: p.id });
          if (m.situacao !== 'DESCONHECIDO') m.revisar = (m.revisar || []).filter((x) => x !== 'situacao_desconhecida');
          if (m.congregacao_id) m.revisar = (m.revisar || []).filter((x) => x !== 'congregacao_nao_reconhecida');
          for (const k of Object.keys(m)) if (!['atualizado_por', 'atualizado_em'].includes(k) && JSON.stringify(antes[k] ?? null) !== JSON.stringify(m[k] ?? null))
            log(s, p, m.codigo, k, Array.isArray(antes[k]) ? `{${antes[k].join(',')}}` : antes[k], Array.isArray(m[k]) ? `{${m[k].join(',')}}` : m[k]);
          const nomeC = (id) => s.congregacoes.find((c) => c.id === id)?.nome || 'sem congregação';
          if (antes.congregacao_id !== m.congregacao_id) s.membros_historico.push({ id: s.seqId++, codigo: m.codigo, data: new Date().toISOString().slice(0, 10), tipo: 'TRANSFERÊNCIA',
            descricao: `De ${nomeC(antes.congregacao_id)} para ${nomeC(m.congregacao_id)}`, origem: 'app', criado_em: new Date().toISOString() });
          if (antes.situacao !== m.situacao) s.membros_historico.push({ id: s.seqId++, codigo: m.codigo, data: new Date().toISOString().slice(0, 10), tipo: 'SITUAÇÃO',
            descricao: `${antes.situacao} → ${m.situacao}`, origem: 'app', criado_em: new Date().toISOString() });
        }
        gravar(s); return ok(st.retornar ? alvo : null);
      }
      return falha('Sem permissão para apagar fichas.');
    }
    const t = s[tabela];
    if (st.op === 'select') return ok(fatia(ordenar(t.filter((x) => podeCodigo(s, p, x.codigo) && filtra(x)))));
    if (tabela === 'membros_alteracoes') return falha(`${RLS} "membros_alteracoes"`);
    if (st.op === 'insert') {
      for (const d of st.dados) if (!podeCodigo(s, p, d.codigo) || (d.origem || 'app') !== 'app') return falha(`${RLS} "${tabela}"`);
      for (const d of st.dados) { const r = { id: s.seqId++, origem: 'app', criado_em: new Date().toISOString(), ...d }; t.push(r); if (tabela === 'membros_funcoes') log(s, p, r.codigo, 'funcao', null, `${r.funcao} ${r.inicio || ''}`); }
      gravar(s); return ok(null);
    }
    if (st.op === 'update') {
      const alvo = t.filter((x) => podeCodigo(s, p, x.codigo) && filtra(x));
      if ((st.dados.origem || alvo[0]?.origem) !== 'app') return falha(`${RLS} "${tabela}"`);
      alvo.forEach((x) => { const a = `${x.funcao} ${x.inicio || ''}–${x.fim || ''}`; Object.assign(x, st.dados); if (tabela === 'membros_funcoes') log(s, p, x.codigo, 'funcao', a, `${x.funcao} ${x.inicio || ''}–${x.fim || ''}`); });
      gravar(s); return ok(null);
    }
    return falha('operação não simulada');
  }
  function rpcMembros(nome, args) {
    const s = ler(), p = eu(s); preparar(s);
    if (nome === 'resumo_membros') {
      const ms = s.membros.filter((m) => podeMembro(s, p, m.congregacao_id)), pend = {}, nr = {};
      ms.forEach((m) => (m.revisar || []).forEach((f) => { pend[f] = (pend[f] || 0) + 1; }));
      ms.filter((m) => !m.congregacao_id).forEach((m) => { const o = m.congregacao_origem || '(vazio)'; nr[o] ||= { origem: o, fichas: 0, ativos: 0 }; nr[o].fichas++; if (m.situacao === 'ATIVO') nr[o].ativos++; });
      const at = ms.filter((m) => m.situacao === 'ATIVO');
      return ok({ total: ms.length, ativos: at.length, membros_ativos: at.filter((m) => m.tipo === 'MEMBRO').length, congregados_ativos: at.filter((m) => m.tipo === 'CONGREGADO').length,
        revisar: ms.filter((m) => (m.revisar || []).length).length, pendencias: pend, nao_reconhecidas: Object.values(nr).sort((a, b) => b.fichas - a.fichas),
        ligacoes: p?.papel !== 'admin' ? [] : Object.entries(s.membros_mapa).map(([origem, cid]) => {
          const ms2 = s.membros.filter((m) => (m.congregacao_origem || '(vazio)') === origem && m.congregacao_id === cid), info = (s.membros_mapa_info || {})[origem] || {};
          return { origem, congregacao_id: cid, definido_em: info.em, definido_por: info.por, voltam: ms2.filter((m) => !m.atualizado_por).length, ficam: ms2.filter((m) => m.atualizado_por).length };
        }).sort((a, b) => String(b.definido_em).localeCompare(String(a.definido_em))) });
    }
    if (nome === 'definir_foto') {
      const m = s.membros.find((x) => x.codigo === args.p_codigo);
      if (!p || !['admin', 'editor'].includes(p.papel) || !podeCodigo(s, p, args.p_codigo)) return falha('Sem permissão para mudar a foto desta ficha.');
      const antes = m.foto_em;
      m.foto_em = args.p_tem ? new Date().toISOString() : null; m.foto_origem = args.p_tem ? 'app' : null;
      log(s, p, m.codigo, 'foto', antes ? 'com foto' : 'sem foto', args.p_tem ? (antes ? 'foto trocada' : 'foto adicionada') : 'foto removida');
      gravar(s); return ok(null);
    }
    if (p?.papel !== 'admin') return falha(nome === 'carga_membros' ? 'Somente o administrador pode importar a base de membros.' : 'Somente o administrador faz a triagem.');
    if (nome === 'situacao_fotos') {
      return ok({ existentes: s.membros.map((m) => m.codigo), com_foto: s.membros.filter((m) => m.foto_em).map((m) => m.codigo),
        ativos_com_foto: s.membros.filter((m) => m.foto_em && m.situacao === 'ATIVO').length });
    }
    if (nome === 'marcar_fotos') {
      let n = 0;
      s.membros.forEach((m) => { if (args.p_codigos.includes(m.codigo)) { m.foto_em = new Date().toISOString(); m.foto_origem = 'selfmaster'; n++; } });
      gravar(s); return ok(n);
    }
    if (nome === 'ligar_congregacao') {
      s.membros_mapa[args.p_origem] = args.p_cid; let n = 0;
      (s.membros_mapa_info ||= {})[args.p_origem] = { em: new Date().toISOString(), por: p.nome || p.email };
      s.membros.forEach((m) => { if (!m.congregacao_id && (m.congregacao_origem || '(vazio)') === args.p_origem) { m.congregacao_id = args.p_cid; m.revisar = m.revisar.filter((x) => x !== 'congregacao_nao_reconhecida'); n++; } });
      gravar(s); return ok(n);
    }
    if (nome === 'desfazer_ligacao') {
      const cid = s.membros_mapa[args.p_origem];
      if (!cid) return falha('Essa ligação não existe mais (talvez já tenha sido desfeita).');
      let voltaram = 0, ficaram = 0;
      s.membros.forEach((m) => {
        if ((m.congregacao_origem || '(vazio)') !== args.p_origem || m.congregacao_id !== cid) return;
        if (m.atualizado_por) { ficaram++; return; }
        m.congregacao_id = null; if (!m.revisar.includes('congregacao_nao_reconhecida')) m.revisar.push('congregacao_nao_reconhecida');
        log(s, p, m.codigo, 'congregacao_id', cid, null); voltaram++;
      });
      delete s.membros_mapa[args.p_origem];
      gravar(s); return ok({ voltaram, ficaram });
    }
    if (nome === 'carga_membros') {
      const { membros, funcoes, historico } = args.lote, gravados = [];
      for (const x of membros) {
        const cid = s.congregacoes.find((c) => c.nome === x.congregacao_nome)?.id || s.membros_mapa[x.congregacao_origem || '(vazio)'] || null;
        const { congregacao_nome, ...resto } = x; void congregacao_nome;
        const novo = { ...resto, congregacao_id: cid, revisar: cid ? x.revisar.filter((f) => f !== 'congregacao_nao_reconhecida') : x.revisar, atualizado_por: null };
        const i = s.membros.findIndex((m) => m.codigo === x.codigo);
        if (i >= 0 && s.membros[i].atualizado_por) continue;
        if (i >= 0) s.membros[i] = novo; else s.membros.push(novo);
        gravados.push(x.codigo);
      }
      const g = new Set(gravados);
      s.membros_funcoes = s.membros_funcoes.filter((f) => !(f.origem === 'selfmaster' && g.has(f.codigo)));
      s.membros_historico = s.membros_historico.filter((f) => !(f.origem === 'selfmaster' && g.has(f.codigo)));
      const fs = funcoes.filter((f) => g.has(f.codigo) && !s.membros_funcoes.some((y) => y.codigo === f.codigo && y.funcao === f.funcao && y.inicio === f.inicio));
      fs.forEach((f) => s.membros_funcoes.push({ id: s.seqId++, ...f, origem: 'selfmaster' }));
      const hs = historico.filter((h) => g.has(h.codigo));
      hs.forEach((h) => s.membros_historico.push({ id: s.seqId++, ...h, origem: 'selfmaster', criado_em: new Date().toISOString() }));
      s.seqMembro = Math.max(s.seqMembro, ...s.membros.map((m) => m.codigo + 1), 23357);
      gravar(s); return ok({ membros: gravados.length, funcoes: fs.length, historico: hs.length });
    }
    return falha('rpc não simulada');
  }
  function padraoIlike(v) { return new RegExp('^' + semAc(v).split(/[*%]/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'); }
  function predOr(expr) {
    const partes = expr.split(',').map((x) => { const [c, opr, ...v] = x.split('.'); return [c, opr, v.join('.')]; });
    return (r) => partes.some(([c, opr, v]) => opr === 'eq' ? String(r[c]) === v : opr === 'ilike' ? r[c] != null && padraoIlike(v).test(semAc(r[c])) : false);
  }
  function consulta(tabela) {
    const st = { op: 'select', filtros: [], preds: [], dados: null, maybe: false, retornar: false };
    const q = {
      select() { if (st.op !== 'select') st.retornar = true; return q; },
      eq(c, v) { st.filtros.push([c, v]); return q; }, order(c, o) { st.ordem = c; st.asc = o?.ascending; return q; }, limit(n) { st.limite = n; return q; },
      in(c, vs) { st.preds.push((r) => vs.includes(r[c])); return q; }, is(c, v) { st.preds.push((r) => (r[c] ?? null) === v); return q; },
      contains(c, vs) { st.preds.push((r) => vs.every((v) => (r[c] || []).includes(v))); return q; },
      or(expr) { st.preds.push(predOr(expr)); return q; }, range(a, b) { st.faixa = [a, b]; return q; },
      upsert(d) { st.op = 'upsert'; st.dados = [].concat(d); return q; },
      maybeSingle() { st.maybe = true; return q; },
      single() { st.maybe = true; return q; },
      insert(d) { st.op = 'insert'; st.dados = [].concat(d); return q; },
      update(d) { st.op = 'update'; st.dados = d; return q; },
      delete() { st.op = 'delete'; return q; },
      then(a, b) { return Promise.resolve().then(() => executar(tabela, st)).then(a, b); },
    };
    return q;
  }
  // ---------- Storage simulado (balde privado de fotos; arquivos guardados como data URL) ----------
  const KF = 'supabase-simulado-fotos';
  const lerF = () => JSON.parse(localStorage.getItem(KF) || '{}');
  const codFoto = (c) => { const m = /^[mp]\/(\d{1,7})\.jpg$/.exec(c); return m ? +m[1] : null; };
  const paraDataUrl = (blob) => new Promise((ok2) => { const r = new FileReader(); r.onload = () => ok2(r.result); r.readAsDataURL(blob); });
  const storage = {
    from(balde) {
      return {
        async upload(caminho, blob, op) {
          const s = ler(), p = eu(s); preparar(s);
          if (balde !== 'fotos-membros' || !p || !['admin', 'editor'].includes(p.papel) || !podeCodigo(s, p, codFoto(caminho)))
            return falha('new row violates row-level security policy');
          if (blob.type !== 'image/jpeg' || blob.size > 1048576) return falha('mime type or size not allowed');
          const f = lerF(); if (f[caminho] && !op?.upsert) return falha('The resource already exists');
          f[caminho] = await paraDataUrl(blob); localStorage.setItem(KF, JSON.stringify(f)); return ok({ path: caminho });
        },
        async createSignedUrls(caminhos) {
          const s = ler(), p = eu(s), f = lerF(); preparar(s);
          return ok(caminhos.map((c) => (f[c] && podeCodigo(s, p, codFoto(c)) ? { path: c, signedUrl: f[c], error: null } : { path: c, signedUrl: null, error: 'Object not found' })));
        },
        async remove(caminhos) {
          const s = ler(), p = eu(s), f = lerF(); preparar(s);
          for (const c of caminhos) if (f[c] && p && ['admin', 'editor'].includes(p.papel) && podeCodigo(s, p, codFoto(c))) delete f[c];
          localStorage.setItem(KF, JSON.stringify(f)); return ok([]);
        },
      };
    },
  };
  window.supabase = {
    createClient() {
      const ouvintes = [];
      return {
        auth: {
          async getSession() { const s = ler(); return ok({ session: s.sessao ? { user: { id: s.sessao } } : null }); },
          async getUser() { const s = ler(); return ok({ user: s.sessao ? { id: s.sessao } : null }); },
          async signInWithPassword({ email, password }) {
            const s = ler(), u = s.usuarios.find((x) => x.email === email && x.senha === password);
            if (!u) return falha('Invalid login credentials');
            s.sessao = u.id; gravar(s); return ok({ session: { user: { id: u.id } } });
          },
          async signUp({ email, password, options }) {
            const s = ler(); if (s.usuarios.some((x) => x.email === email)) return falha('User already registered');
            const id = uid(); s.usuarios.push({ id, email, senha: password });
            s.perfis.push({ id, email, nome: options?.data?.nome || email, papel: 'pendente', area: null, criado_em: new Date().toISOString() });
            s.sessao = id; gravar(s); return ok({ session: { user: { id } }, user: { id } });
          },
          async signOut() { const s = ler(); s.sessao = null; gravar(s); return ok(null); },
          async resetPasswordForEmail() { return ok({}); },
          async updateUser() { return ok({}); },
          onAuthStateChange(cb) { ouvintes.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
        },
        from: consulta,
        storage,
        async rpc(nome, args) {
          if (nome === 'mapa_visitante') {   // sem login: só com chave ativa, só os campos do mapa
            const s = ler(), l = (s.mapa_links || []).find((x) => x.chave === args.p_chave && !x.desativado_em);
            if (!l) return falha('link_invalido');
            l.acessos++; gravar(s);
            return ok({ areas: s.areas.map(({ nome: n, setor, ordem, responsavel }) => ({ nome: n, setor, ordem, responsavel })),
              congregacoes: s.congregacoes.map(({ id, nome: n, area, sede_area, bairro, localidade, endereco, dirigente, lat, lng }) => ({ id, nome: n, area, sede_area, bairro, localidade, endereco, dirigente, lat, lng })) });
          }
          if (nome !== 'definir_sede') return rpcMembros(nome, args);
          const { cid } = args;
          const s = ler(), p = eu(s), c = s.congregacoes.find((x) => x.id === cid);
          if (!c || !pode(p, c)) return falha('Sem permissão para alterar esta congregação');
          s.congregacoes.forEach((x) => { if (x.area === c.area) x.sede_area = x.id === cid; }); gravar(s); return ok(null);
        },
        channel() { const ch = { on() { return ch; }, subscribe() { return ch; } }; return ch; },
      };
    },
  };
})();
