/* Camada de dados: a mesma interface para o banco online (Supabase) e para o modo local (navegador).
 *
 *   iniciar()                 → sessão atual ou null
 *   entrar / cadastrar / recuperarSenha / novaSenha / sair
 *   meuPerfil()               → { id, nome, email, papel, area }
 *   carregar()                → { areas, congregacoes }
 *   salvar(c)                 → congregação salva (inclui ou altera)
 *   remover(id), definirSede(id), importar(lista)
 *   historico(id), perfis(), atualizarPerfil(id, campos)
 *   aoMudar(callback)         → avisa quando outra pessoa altera algo (tempo real)
 */
window.Dados = (() => {
  'use strict';
  const CAMPOS = ['nome', 'area', 'sede_area', 'bairro', 'localidade', 'dirigente', 'endereco', 'observacoes', 'lat', 'lng', 'membros', 'congregados', 'membros_ref'];
  const so = (c) => Object.fromEntries(CAMPOS.filter((k) => k in c).map((k) => [k, c[k] === '' ? null : c[k]]));
  const temPosicao = (c) => c && c.lat != null && c.lng != null;
  // Importação "só preenche o que falta": congregação que já está no mapa mantém a posição (e o bairro);
  // endereço já cadastrado também é mantido. Devolve os campos a gravar e o que foi preservado.
  function mesclarImportacao(atual, novo, estat) {
    const patch = { ...novo };
    delete patch.sede_area;
    if (temPosicao(atual)) {
      if ('lat' in patch || 'lng' in patch) estat.posicoesMantidas++;
      delete patch.lat; delete patch.lng; delete patch.bairro;
    } else if (temPosicao(patch)) estat.posicionadas++;
    if (atual && atual.endereco && 'endereco' in patch) {
      if (patch.endereco && patch.endereco !== atual.endereco) estat.enderecosMantidos++;
      delete patch.endereco;
    }
    return patch;
  }
  const novaEstat = () => ({ incluidas: 0, atualizadas: 0, posicionadas: 0, posicoesMantidas: 0, enderecosMantidos: 0 });
  const erro = (r) => { if (r.error) throw new Error(traduzir(r.error.message)); return r.data; };
  function traduzir(m) {
    const t = {
      'Invalid login credentials': 'E-mail ou senha incorretos.',
      'Email not confirmed': 'Confirme seu e-mail antes de entrar (veja a caixa de entrada).',
      'User already registered': 'Este e-mail já tem cadastro. Use "Entrar" ou "Esqueci a senha".',
      'Password should be at least 6 characters.': 'A senha precisa ter pelo menos 6 caracteres.',
      'new row violates row-level security policy': 'Você não tem permissão para esta alteração.',
    };
    for (const [en, pt] of Object.entries(t)) if (m && m.includes(en.replace(/\.$/, ''))) return pt;
    if (/Failed to fetch|NetworkError|Load failed|network request failed/i.test(m || '')) return 'Sem conexão com a internet. Confira a rede e tente de novo.';
    if (/congregacoes_uma_sede_por_area/.test(m)) return 'Esta área já tem uma sede.';
    if (/violates check constraint .*lat|lng/.test(m)) return 'Coordenadas fora da região de Belém.';
    return m;
  }

  // ---------------- Banco online (Supabase) ----------------
  class Nuvem {
    constructor(url, chave) {
      this.modo = 'nuvem';
      this.sb = window.supabase.createClient(url, chave, { auth: { persistSession: true, detectSessionInUrl: true } });
    }
    async iniciar() { return erro(await this.sb.auth.getSession()).session; }
    aoAutenticar(cb) { this.sb.auth.onAuthStateChange((evento, sessao) => cb(evento, sessao)); }
    async entrar(email, senha) { return erro(await this.sb.auth.signInWithPassword({ email, password: senha })); }
    async cadastrar(nome, email, senha) {
      return erro(await this.sb.auth.signUp({ email, password: senha, options: { data: { nome }, emailRedirectTo: location.href.split('#')[0] } }));
    }
    async recuperarSenha(email) { return erro(await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] })); }
    async novaSenha(senha) { return erro(await this.sb.auth.updateUser({ password: senha })); }
    async sair() { await this.sb.auth.signOut(); }
    async meuPerfil() {
      const { data: { user }, error } = await this.sb.auth.getUser();
      // Sem internet não é o mesmo que "sem login": avisa em vez de mandar para a tela de entrar.
      if (!user && error && (error.name === 'AuthRetryableFetchError' || /fetch|network|load failed/i.test(error.message))) throw new Error(traduzir('Failed to fetch'));
      if (!user) return null;
      return erro(await this.sb.from('perfis').select('*').eq('id', user.id).maybeSingle());
    }
    async carregar() {
      const [areas, congregacoes] = await Promise.all([
        this.sb.from('areas').select('*').order('ordem'),
        this.sb.from('congregacoes').select('*').order('nome'),
      ]);
      return { areas: erro(areas), congregacoes: erro(congregacoes) };
    }
    async salvar(c) {
      const q = c.id ? this.sb.from('congregacoes').update(so(c)).eq('id', c.id) : this.sb.from('congregacoes').insert(so(c));
      const r = erro(await q.select());
      if (!r || !r.length) throw new Error('Você não tem permissão para alterar esta congregação.');
      return r[0];
    }
    async remover(id) { erro(await this.sb.from('congregacoes').delete().eq('id', id)); }
    async definirSede(id) { erro(await this.sb.rpc('definir_sede', { cid: id })); }
    async importar(lista) {
      const existentes = erro(await this.sb.from('congregacoes').select('id,nome,area,lat,lng,endereco'));
      const chave = (c) => `${c.area}|${c.nome}`.toLowerCase();
      const mapa = new Map(existentes.map((c) => [chave(c), c]));
      const estat = novaEstat(), novas = [], alteradas = [];
      lista.forEach((c) => {
        const atual = mapa.get(chave(c));
        if (atual) alteradas.push({ id: atual.id, patch: mesclarImportacao(atual, so(c), estat) });
        else novas.push(mesclarImportacao(null, so(c), estat));
      });
      // Sedes vêm por definirSede depois, para não violar "uma sede por área" no meio da importação.
      if (novas.length) erro(await this.sb.from('congregacoes').insert(novas));
      for (const { id, patch } of alteradas) {
        if (Object.keys(patch).length) erro(await this.sb.from('congregacoes').update(patch).eq('id', id));
      }
      const { congregacoes } = await this.carregar();
      for (const c of lista.filter((x) => x.sede_area)) {
        const alvo = congregacoes.find((x) => chave(x) === chave(c));
        if (alvo && !alvo.sede_area) await this.definirSede(alvo.id);
      }
      return { ...estat, incluidas: novas.length, atualizadas: alteradas.length };
    }
    async historico(id) {
      return erro(await this.sb.from('historico').select('*').eq('congregacao_id', id).order('em', { ascending: false }).limit(30));
    }
    async perfis() { return erro(await this.sb.from('perfis').select('*').order('criado_em')); }
    async atualizarArea(nome, campos) { erro(await this.sb.from('areas').update(campos).eq('nome', nome)); }
    // ----- Relatório Espiritual (somente admin) -----
    async relatorios(ano) { return erro(await this.sb.from('relatorios_espirituais').select('*').eq('ano', ano)); }
    async ultimaConferencia(ano) {
      const r = erro(await this.sb.from('conferencias_relatorio').select('*').eq('ano', ano).order('importado_em', { ascending: false }).limit(1));
      return r && r[0] ? r[0] : null;
    }
    async gravarRelatorios(linhas) {
      if (linhas.length) erro(await this.sb.from('relatorios_espirituais').upsert(linhas, { onConflict: 'area,ano,mes' }));
    }
    async removerRelatorio(area, ano, mes) {
      erro(await this.sb.from('relatorios_espirituais').delete().eq('area', area).eq('ano', ano).eq('mes', mes));
    }
    async registrarConferencia(c) { erro(await this.sb.from('conferencias_relatorio').insert(c)); }
    async atualizarPerfil(id, campos) { erro(await this.sb.from('perfis').update(campos).eq('id', id)); }
    // ----- Membros (admin: todos; editor: só a área dele — regra no banco) -----
    async membrosBuscar(args = {}) {
      const r = await this._membrosBuscar(args);
      // Banco ainda sem as colunas de foto (fotos_membros.sql não rodado): a lista funciona sem fotos.
      if (r.error && !this.semColunaFoto && /foto_em/.test(r.error.message || '')) { this.semColunaFoto = true; return this.membrosBuscar(args); }
      return { linhas: erro(r) || [], total: r.count ?? 0 };
    }
    async _membrosBuscar({ q = '', f = {}, pagina = 0, porPagina = 50 } = {}) {
      let b = this.sb.from('membros').select(
        'codigo,nome,data_nascimento,tipo,situacao,congregacao_id,congregacao_origem,cargo,departamento,data_batismo,revisar' + (this.semColunaFoto ? '' : ',foto_em'), { count: 'exact' });
      const SIT = { ATIVO: ['ATIVO'], MUDANCA: ['MUDANÇA', 'DECLARAÇÃO DE MUDANÇA'], DESCONHECIDO: ['DESCONHECIDO'], OBITO: ['OBITO'],
                    AFASTADOS: ['AFASTADO', 'DISCIPLINADO', 'DESLIGADO'] };
      if (f.situacao && SIT[f.situacao]) b = b.in('situacao', SIT[f.situacao]);
      if (f.tipo) b = b.eq('tipo', f.tipo);
      if (f.congregacoes) b = b.in('congregacao_id', f.congregacoes);
      if (f.semCongregacao) b = b.is('congregacao_id', null);
      if (f.cargo) b = b.eq('cargo', f.cargo);
      if (f.departamento) b = b.eq('departamento', f.departamento);
      if (f.revisar) b = b.contains('revisar', [f.revisar]);
      const t = String(q).replace(/[,()*%\\]/g, ' ').trim();
      if (t) {
        const dig = t.replace(/\D/g, '');
        if (/^[\d\s.\-/()]+$/.test(t) && dig.length === 11) b = b.or(`cpf.eq.${dig},whatsapp.ilike.*${dig.slice(-8)}*`);
        else if (/^#?\d{1,6}$/.test(t)) b = b.eq('codigo', Number(dig));
        else if (/^[\d\s.\-()]+$/.test(t) && dig.length >= 8) b = b.or(`whatsapp.ilike.*${dig.slice(-8)}*,telefone.ilike.*${dig.slice(-8)}*`);
        else {
          const n = t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '%');
          b = b.or(`nome_busca.ilike.*${n}*,mae.ilike.*${t.replace(/\s+/g, '%')}*`);
        }
      }
      return b.order('nome').range(pagina * porPagina, pagina * porPagina + porPagina - 1);
    }
    async membrosNaCongregacao(id) {
      const r = await this.sb.from('membros').select('codigo', { count: 'exact', head: true }).eq('congregacao_id', id);
      erro(r); return r.count ?? 0;
    }
    async membro(codigo) { return erro(await this.sb.from('membros').select('*').eq('codigo', codigo).maybeSingle()); }
    async membroDetalhes(codigo) {
      const [h, f, a] = await Promise.all([
        this.sb.from('membros_historico').select('*').eq('codigo', codigo).order('data', { ascending: false }),
        this.sb.from('membros_funcoes').select('*').eq('codigo', codigo).order('inicio'),
        this.sb.from('membros_alteracoes').select('*').eq('codigo', codigo).order('em', { ascending: false }).limit(300),
      ]);
      return { historico: erro(h) || [], funcoes: erro(f) || [], alteracoes: erro(a) || [] };
    }
    async salvarMembro(campos, codigo) {
      const q = codigo ? this.sb.from('membros').update(campos).eq('codigo', codigo) : this.sb.from('membros').insert(campos);
      const r = erro(await q.select());
      if (!r || !r.length) throw new Error('Você não tem permissão para alterar esta ficha.');
      return r[0];
    }
    async adicionarEvento(ev) { erro(await this.sb.from('membros_historico').insert(ev)); }
    async salvarFuncao(fn) {
      const { id, ...campos } = fn;
      erro(await (id ? this.sb.from('membros_funcoes').update(campos).eq('id', id) : this.sb.from('membros_funcoes').insert(campos)));
    }
    async removerFuncao(id) { erro(await this.sb.from('membros_funcoes').delete().eq('id', id)); }
    async resumoMembros() { return erro(await this.sb.rpc('resumo_membros')); }
    async ligarCongregacao(origem, cid) { return erro(await this.sb.rpc('ligar_congregacao', { p_origem: origem, p_cid: cid })); }
    async desfazerLigacao(origem) { return erro(await this.sb.rpc('desfazer_ligacao', { p_origem: origem })); }
    // ---------- Fotos dos membros (balde privado; links temporários de 1 hora) ----------
    async fotosLinks(caminhos) {
      if (!caminhos.length) return {};
      const r = await this.sb.storage.from('fotos-membros').createSignedUrls(caminhos, 3600);
      const out = {}; for (const x of erro(r) || []) if (x.signedUrl && !x.error) out[x.path] = x.signedUrl;
      return out;
    }
    async fotoEnviar(codigo, media, pequena) {
      const b = this.sb.storage.from('fotos-membros'), op = { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' };
      erro(await b.upload(`m/${codigo}.jpg`, media, op));
      erro(await b.upload(`p/${codigo}.jpg`, pequena, op));
    }
    async fotoGravarNaFicha(codigo, tem) { return erro(await this.sb.rpc('definir_foto', { p_codigo: codigo, p_tem: tem })); }
    async fotoRemover(codigo) {
      erro(await this.sb.storage.from('fotos-membros').remove([`m/${codigo}.jpg`, `p/${codigo}.jpg`]));
      return this.fotoGravarNaFicha(codigo, false);
    }
    async fotosMarcar(codigos) { return erro(await this.sb.rpc('marcar_fotos', { p_codigos: codigos })); }
    async fotosSituacao() { return erro(await this.sb.rpc('situacao_fotos')); }
    async cargaMembros(lote) { return erro(await this.sb.rpc('carga_membros', { lote })); }
    // Mapa para visitantes (supabase/mapa_visitante.sql)
    async mapaVisitante(chave) {
      const r = await this.sb.rpc('mapa_visitante', { p_chave: chave });
      if (r.error && /link_invalido/.test(r.error.message)) throw new Error('LINK_INVALIDO');
      return erro(r);
    }
    async mapaLinks() { return erro(await this.sb.from('mapa_links').select('*').order('criado_em', { ascending: false })); }
    async mapaLinkCriar(nome) { return erro(await this.sb.from('mapa_links').insert({ nome }).select().single()); }
    async mapaLinkDesativar(chave) { erro(await this.sb.from('mapa_links').update({ desativado_em: new Date().toISOString() }).eq('chave', chave)); }
    aoMudar(cb) {
      this.sb.channel('mudancas-congregacoes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'congregacoes' }, (p) => cb(p))
        .subscribe();
    }
  }

  // ---------------- Modo local (navegador) ----------------
  const CHAVE = 'mapa-icoaraci-local-v2';
  class Local {
    constructor() { this.modo = 'local'; }
    async iniciar() { return { local: true }; }
    aoAutenticar() {}
    async meuPerfil() { return { id: 'local', nome: 'Modo local', email: '', papel: 'admin', area: null }; }
    async sair() {}
    ler() { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } }
    gravar() { try { localStorage.setItem(CHAVE, JSON.stringify(this.dados)); } catch { /* sem armazenamento */ } }
    async carregar() {
      this.dados = this.ler();
      if (!this.dados) {
        // Primeira vez: estrutura oficial (95 congregações, ainda sem posição no mapa).
        const e = await (await fetch('data/estrutura.json')).json();
        let n = 0;
        this.dados = {
          areas: e.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: null, ordem: i })),
          congregacoes: e.areas.flatMap((a) => a.congregacoes.map((nome) => ({
            id: `c${++n}`, nome, area: a.nome, sede_area: nome === a.sede, lat: null, lng: null }))),
        };
        this.gravar();
      }
      return structuredClone(this.dados);
    }
    async salvar(c) {
      const lista = this.dados.congregacoes;
      if (c.sede_area && lista.some((x) => x.area === c.area && x.sede_area && x.id !== c.id)) throw new Error('Esta área já tem uma sede.');
      let alvo = c.id && lista.find((x) => x.id === c.id);
      if (!alvo) { alvo = { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }; lista.push(alvo); }
      Object.assign(alvo, so(c), { atualizado_em: new Date().toISOString() });
      this.gravar(); return structuredClone(alvo);
    }
    async remover(id) { this.dados.congregacoes = this.dados.congregacoes.filter((c) => c.id !== id); this.gravar(); }
    async definirSede(id) {
      const c = this.dados.congregacoes.find((x) => x.id === id);
      this.dados.congregacoes.forEach((x) => { if (x.area === c.area) x.sede_area = x.id === id; });
      this.gravar();
    }
    async importar(lista) {
      const chave = (c) => `${c.area}|${c.nome}`.toLowerCase();
      const estat = novaEstat();
      for (const c of lista) {
        const alvo = this.dados.congregacoes.find((x) => chave(x) === chave(c));
        const patch = mesclarImportacao(alvo, so(c), estat);
        if (alvo) { Object.assign(alvo, patch); estat.atualizadas++; } else { await this.salvar(patch); estat.incluidas++; }
        if (c.sede_area) await this.definirSede((alvo || this.dados.congregacoes.find((x) => chave(x) === chave(c))).id);
      }
      this.gravar(); return estat;
    }
    async historico() { return []; }
    async perfis() { return []; }
    async atualizarArea(nome, campos) { const a = this.dados.areas.find((x) => x.nome === nome); if (a) Object.assign(a, campos); this.gravar(); }
    async relatorios(ano) { return structuredClone((this.dados.relatorios || []).filter((r) => r.ano === ano)); }
    async ultimaConferencia(ano) {
      const cs = (this.dados.conferencias || []).filter((c) => c.ano === ano);
      return cs.length ? structuredClone(cs[cs.length - 1]) : null;
    }
    async gravarRelatorios(linhas) {
      this.dados.relatorios = this.dados.relatorios || [];
      for (const l of linhas) {
        const i = this.dados.relatorios.findIndex((r) => r.area === l.area && r.ano === l.ano && r.mes === l.mes);
        const novo = { ...l, conferido_em: new Date().toISOString() };
        if (i >= 0) this.dados.relatorios[i] = novo; else this.dados.relatorios.push(novo);
      }
      this.gravar();
    }
    async removerRelatorio(area, ano, mes) {
      this.dados.relatorios = (this.dados.relatorios || []).filter((r) => !(r.area === area && r.ano === ano && r.mes === mes));
      this.gravar();
    }
    async registrarConferencia(c) {
      (this.dados.conferencias = this.dados.conferencias || []).push({ ...c, importado_em: new Date().toISOString() });
      this.gravar();
    }
    async atualizarPerfil() {}
    aoMudar() {}
    apagarTudo() { try { localStorage.removeItem(CHAVE); } catch { /* ignora */ } }
  }

  const cfg = window.CONFIG || {};
  return (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase)
    ? new Nuvem(cfg.supabaseUrl, cfg.supabaseAnonKey)
    : new Local();
})();
