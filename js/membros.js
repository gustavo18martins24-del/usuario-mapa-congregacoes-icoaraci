/* Cadastro de Membros – Distrito Icoaraci (sistema reserva do Selfmaster).
 * Lista com busca e um único painel de filtros, ficha com abas (dados, igreja, histórico, funções, alterações),
 * triagem e importação da base do Selfmaster feita no navegador do administrador.
 * LGPD: os dados só existem no banco protegido (Supabase com RLS). Nada daqui grava arquivos nem vai para o GitHub.
 */
window.Membros = (() => {
  'use strict';
  let ctx = null;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  const semAcento = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const chave = (s) => semAcento(s).toUpperCase().replace(/\s+/g, ' ').trim();
  const tela = () => $('#tela-membros');

  // ---------- Vocabulário ----------
  const SITUACOES = ['ATIVO', 'AFASTADO', 'DISCIPLINADO', 'MUDANÇA', 'DECLARAÇÃO DE MUDANÇA', 'DESLIGADO', 'OBITO', 'DESCONHECIDO'];
  const ROT_SIT = { ATIVO: 'Ativo', AFASTADO: 'Afastado', DISCIPLINADO: 'Disciplinado', 'MUDANÇA': 'Mudança',
    'DECLARAÇÃO DE MUDANÇA': 'Declaração de mudança', DESLIGADO: 'Desligado', OBITO: 'Óbito', DESCONHECIDO: 'Desconhecido' };
  const CLASSE_SIT = { ATIVO: 'ok', DESCONHECIDO: 'desc', OBITO: 'cinza', 'MUDANÇA': 'mud', 'DECLARAÇÃO DE MUDANÇA': 'mud' };
  const FILTRO_SIT = [['ATIVO', 'Ativos'], ['', 'Todas as situações'], ['DESCONHECIDO', 'Desconhecido'], ['MUDANCA', 'Mudança'],
    ['AFASTADOS', 'Afastados, disciplinados e desligados'], ['OBITO', 'Óbito']];
  const CARGOS = ['AUXILIAR', 'DIÁCONO', 'PRESBÍTERO', 'EVANGELISTA LOCAL', 'EVANGELISTA', 'PASTOR', 'DIRIGENTE', 'MISSIONÁRIO(A)'];
  const DEPTOS = ['HOMENS', 'MULHERES', 'JOVENS', 'ADOLESCENTES', 'CRIANÇAS', 'CASAIS', 'CIRCULO DE ORAÇÃO'];
  const EVENTOS = ['CONVERSÃO', 'BATISMO NAS ÁGUAS', 'BATISMO NO ESPÍRITO SANTO', 'RECEBIMENTO', 'TRANSFERÊNCIA', 'SITUAÇÃO', 'DISCIPLINA', 'OUTRO'];
  const PENDENCIAS = {
    congregacao_nao_reconhecida: 'Congregação não reconhecida', situacao_desconhecida: 'Situação desconhecida',
    nascimento_suspeito: 'Nascimento suspeito', batismo_antes_do_nascimento: 'Batismo antes do nascimento',
    cpf_repetido: 'CPF repetido', cpf_invalido: 'CPF inválido', cpf_digito: 'CPF com dígito errado', possivel_duplicado: 'Possível duplicado',
  };
  const DICA_PEND = {
    congregacao_nao_reconhecida: 'O nome da congregação no Selfmaster não bate com nenhuma do distrito. Ligue na Triagem ou edite a ficha.',
    situacao_desconhecida: 'O Selfmaster marcou DESCONHECIDO. Confirme se a pessoa ainda frequenta e ajuste a situação.',
    nascimento_suspeito: 'Data de nascimento parece preenchida por padrão (ex.: 30/05/1901). Confira com a pessoa.',
    batismo_antes_do_nascimento: 'A data do batismo é anterior ao nascimento. Uma das duas está errada.',
    cpf_repetido: 'Outra ficha tem o mesmo CPF. Pode ser a mesma pessoa cadastrada duas vezes.',
    cpf_invalido: 'O CPF do Selfmaster não tem 11 dígitos válidos e ficou em branco.',
    cpf_digito: 'O CPF tem 11 números, mas os dois últimos (dígitos verificadores) não batem: provável erro de digitação. Confira no documento e corrija a ficha.',
    possivel_duplicado: 'Há outra ficha com o mesmo nome e nascimento. Busque pelo nome para comparar os códigos.',
  };
  const S_N = [['', '—'], ['MASCULINO', 'Masculino'], ['FEMININO', 'Feminino']];
  const op = (lista) => [['', '—'], ...lista.map((v) => [v, v])];

  // Campos da ficha: [campo, rótulo, tipo, opções]. A mesma lista desenha a leitura, o formulário e o log de alterações.
  const GRUPOS = [
    ['pessoal', 'Pessoal', [
      ['nome', 'Nome completo', 'texto'], ['data_nascimento', 'Nascimento', 'data'], ['sexo', 'Sexo', 'sel', S_N],
      ['estado_civil', 'Estado civil', 'sel', op(['SOLTEIRO(A)', 'CASADO(A)', 'VIUVO(A)', 'DIVORCIADO(A)'])],
      ['tipo_sanguineo', 'Tipo sanguíneo', 'texto'], ['naturalidade', 'Naturalidade', 'texto'], ['uf', 'UF', 'texto'],
      ['grau_instrucao', 'Grau de instrução', 'texto'], ['formacao', 'Formação', 'texto'], ['profissao', 'Profissão', 'texto']]],
    ['documentos', 'Documentos', [
      ['cpf', 'CPF', 'cpf'], ['rg', 'RG', 'texto'], ['titulo_eleitoral', 'Título de eleitor', 'texto'], ['zona', 'Zona', 'texto'], ['secao', 'Seção', 'texto']]],
    ['endereco', 'Endereço e contato', [
      ['endereco', 'Endereço', 'texto'], ['numero', 'Número', 'texto'], ['bairro', 'Bairro', 'texto'], ['cidade', 'Cidade', 'texto'],
      ['cep', 'CEP', 'texto'], ['telefone', 'Telefone', 'texto'], ['whatsapp', 'WhatsApp', 'fone'], ['email', 'E-mail', 'texto']]],
    ['familia', 'Família', [
      ['mae', 'Mãe', 'texto'], ['pai', 'Pai', 'texto'], ['conjuge', 'Cônjuge', 'texto'], ['qtd_filhos', 'Filhos', 'numero']]],
    ['igreja', 'Igreja', [
      ['tipo', 'Tipo', 'sel', [['MEMBRO', 'Membro'], ['CONGREGADO', 'Congregado']]],
      ['situacao', 'Situação', 'sel', SITUACOES.map((s) => [s, ROT_SIT[s]])],
      ['congregacao_id', 'Congregação', 'cong'], ['cargo', 'Cargo atual', 'sel', op(CARGOS)], ['departamento', 'Departamento', 'sel', op(DEPTOS)],
      ['registro', 'Registro', 'texto'], ['livro', 'Livro', 'texto'], ['pagina', 'Página', 'texto'],
      ['dizimista', 'Dizimista', 'bool'], ['missoes', 'Missões', 'bool'], ['aluno_ebd', 'Aluno da EBD', 'bool'],
      ['celulas', 'Células', 'bool'], ['ajuda_social', 'Precisa de ajuda social', 'bool']]],
    ['entrada', 'Entrada e batismos', [
      ['data_conversao', 'Conversão', 'data'], ['local_conversao', 'Local da conversão', 'texto'],
      ['data_recebimento', 'Recebimento', 'data'], ['tipo_recebimento', 'Recebido por', 'sel', op(['BATISMO', 'ACLAMAÇÃO', 'CARTA DE MUDANÇA'])],
      ['local_origem', 'Igreja de origem', 'texto'], ['data_batismo', 'Batismo nas águas', 'data'], ['local_batismo', 'Local do batismo', 'texto'],
      ['data_batismo_es', 'Batismo no Espírito Santo', 'data'], ['local_batismo_es', 'Local (Espírito Santo)', 'texto']]],
    ['convencao', 'Convenção', [
      ['teologia', 'Curso de teologia', 'bool'], ['local_teologia', 'Onde estudou', 'texto'], ['probatorio', 'Em probatório', 'bool'],
      ['probatorio_inicio', 'Probatório – início', 'data'], ['probatorio_fim', 'Probatório – fim', 'data'],
      ['numero_comieadepa', 'Nº COMIEADEPA', 'texto'], ['numero_cgadb', 'Nº CGADB', 'texto']]],
  ];
  const CAMPO = Object.fromEntries(GRUPOS.flatMap(([, , cs]) => cs.map((c) => [c[0], c])));
  const ROTULO_EXTRA = { revisar: 'Pendências', funcao: 'Função', 'ficha criada': 'Ficha criada', foto_arquivo: 'Arquivo da foto (Selfmaster)', foto: 'Foto' };
  const rotulo = (campo) => CAMPO[campo]?.[1] || ROTULO_EXTRA[campo] || campo.replace(/_/g, ' ');

  // ---------- Utilidades de data, congregação e pessoa ----------
  // Datas puras (AAAA-MM-DD) são mostradas como estão; data e hora (alterações, fotos) são convertidas para o horário de Belém.
  const dataBR = (iso) => !iso ? '' : String(iso).length > 10 ? new Date(iso).toLocaleDateString('pt-BR') : iso.split('-').reverse().join('/');
  const hojeISO = () => { const h = new Date(); return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`; };
  function idade(iso) {
    if (!iso) return null;
    const [a, m, d] = iso.split('-').map(Number), h = new Date();
    return h.getFullYear() - a - ((h.getMonth() + 1 < m || (h.getMonth() + 1 === m && h.getDate() < d)) ? 1 : 0);
  }
  function anos(ini, fim) {
    if (!ini) return '';
    const n = idade(ini) - (fim ? idade(fim) : 0);
    return n < 1 ? 'menos de 1 ano' : `${n} ${n === 1 ? 'ano' : 'anos'}`;
  }
  const congs = () => ctx.getCongregacoes();
  const congPorId = (id) => congs().find((c) => c.id === id);
  function iniciais(nome) {
    const ps = String(nome || '').split(/\s+/).filter((p) => p && !/^(d[aeo]s?|e)$/i.test(p));
    return ((ps[0]?.[0] || '') + (ps.length > 1 ? ps[ps.length - 1][0] : '')).toUpperCase();
  }
  const corDe = (m) => { const c = congPorId(m.congregacao_id); return c ? ctx.COR_SETOR[ctx.setorDaArea(c.area)] || '#8a857c' : '#b3ab9c'; };
  function ondeTxt(m) {
    const c = congPorId(m.congregacao_id);
    if (!c) return `<span class="mb-sem">${m.congregacao_origem ? esc(m.congregacao_origem) : 'Sem congregação'}</span><small>${m.congregacao_origem ? 'não ligada · nome do Selfmaster' : 'sem congregação'}</small>`;
    const s = ctx.setorDaArea(c.area);
    return `${esc(c.nome)}<small>${esc(c.area || '')}${s ? ` · Setor ${s}` : ''}</small>`;
  }
  const etqSit = (s) => `<span class="mb-sit ${CLASSE_SIT[s] || 'alerta'}">${esc(ROT_SIT[s] || s)}</span>`;
  const mascCPF = (c) => c ? `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**` : '';
  const fmtCPF = (c) => c ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : '';
  // Dígitos verificadores do CPF (pega erro de digitação).
  const cpfValido = (c) => {
    if (!/^\d{11}$/.test(c) || new Set(c).size === 1) return false;
    const dv = (n) => { let t = 0; for (let i = 0; i < n; i++) t += +c[i] * (n + 1 - i); return ((t * 10) % 11) % 10; };
    return dv(9) === +c[9] && dv(10) === +c[10];
  };
  const ehAdmin = () => ctx.getPerfil()?.papel === 'admin';
  // Congregações que o usuário pode atribuir a uma ficha (o editor só a área dele — regra também no banco).
  function congsPermitidas() {
    const p = ctx.getPerfil();
    return congs().filter((c) => p.papel === 'admin' || c.area === p.area)
      .sort((a, b) => String(a.area).localeCompare(String(b.area), 'pt-BR', { numeric: true }) || a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  function opcoesCong(sel, vazio = 'Sem congregação') {
    const grupos = new Map();
    for (const c of congsPermitidas()) { if (!grupos.has(c.area || '—')) grupos.set(c.area || '—', []); grupos.get(c.area || '—').push(c); }
    return `<option value="">${esc(vazio)}</option>` + [...grupos].map(([a, cs]) => `<optgroup label="${esc(a)}">${
      cs.map((c) => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</optgroup>`).join('');
  }

  // ================= LISTA =================
  const PADRAO = { situacao: 'ATIVO' };
  const est = { q: '', f: { ...PADRAO }, pagina: 0, porPagina: 50, resumo: null, filtrosAbertos: false, seq: 0 };
  const nFiltros = () => Object.entries(est.f).filter(([k, v]) => v && v !== PADRAO[k]).length + (est.f.situacao !== PADRAO.situacao && !est.f.situacao ? 1 : 0);

  async function carregarResumo() {
    try { est.resumo = await Dados.resumoMembros(); } catch { est.resumo = null; }
    return est.resumo;
  }

  function desenharLista() {
    const adm = ehAdmin(), r = est.resumo;
    tela().innerHTML = `
      <header class="rel-topo">
        <a href="#inicio" class="voltar-inicio">← Início</a><h1>Membros</h1><span class="rel-esp"></span>
        ${adm ? `<a class="mb-botao" href="#membros/triagem" id="mb-ir-triagem">Triagem${r && r.revisar ? ` <span class="mb-badge">${num(r.revisar)}</span>` : ''}</a>` : ''}
        <button class="primario" id="mb-nova" title="Nova ficha">+ Nova<span class="mb-so-pc"> ficha</span></button>
      </header>
      <main class="mb-conteudo">
        <div class="mb-busca">
          <input type="search" id="mb-q" placeholder="Buscar por nome, código, CPF, telefone ou nome da mãe" autocomplete="off" value="${esc(est.q)}">
          <button id="mb-filtros-btn" aria-expanded="${est.filtrosAbertos}">☰ Filtros <span class="mb-badge" id="mb-nfiltros"></span></button>
        </div>
        <div class="mb-chips" id="mb-chips"></div>
        <div class="mb-filtros" id="mb-filtros" ${est.filtrosAbertos ? '' : 'hidden'}></div>
        <p class="mb-resumo" id="mb-resumo"></p>
        <p class="mb-dica-filtro" id="mb-dica-filtro" hidden></p>
        <div id="mb-lista" class="mb-lista"></div>
        <div id="mb-pag" class="mb-pag"></div>
      </main>`;
    desenharFiltros();
    let t;
    $('#mb-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { est.q = e.target.value; est.pagina = 0; buscar(); }, 300); });
    $('#mb-filtros-btn').onclick = () => {
      est.filtrosAbertos = !est.filtrosAbertos; $('#mb-filtros').hidden = !est.filtrosAbertos;
      $('#mb-filtros-btn').setAttribute('aria-expanded', est.filtrosAbertos);
    };
    $('#mb-nova').onclick = () => editarFicha(null);
    buscar();
  }

  // Todos os filtros num só lugar.
  function desenharFiltros() {
    const f = est.f, adm = ehAdmin(), perfil = ctx.getPerfil();
    const areasLista = ctx.getAreas().filter((a) => !f.setor || String(ctx.setorDaArea(a.nome)) === String(f.setor));
    const congsLista = congs().filter((c) => (adm || c.area === perfil.area) && (!f.area || c.area === f.area)
      && (!f.setor || String(ctx.setorDaArea(c.area)) === String(f.setor))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const sel = (id, rot, ops, v) => `<label>${rot}<select data-f="${id}">${ops.map(([k, t]) => `<option value="${esc(k)}"${String(v ?? '') === String(k) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    $('#mb-filtros').innerHTML = `
      <div class="mb-filtros-grade">
        ${sel('situacao', 'Situação', FILTRO_SIT, f.situacao)}
        ${sel('tipo', 'Tipo', [['', 'Membros e congregados'], ['MEMBRO', 'Só membros'], ['CONGREGADO', 'Só congregados']], f.tipo)}
        ${adm ? sel('setor', 'Setor', [['', 'Todos os setores'], ...[1, 2, 3, 4, 5].map((s) => [s, `Setor ${s}`])], f.setor) : ''}
        ${adm ? sel('area', 'Área', [['', 'Todas as áreas'], ...areasLista.map((a) => [a.nome, a.nome])], f.area) : ''}
        ${sel('cong', 'Congregação', [['', adm ? 'Todas' : `Todas da ${perfil.area || 'área'}`], ...(adm ? [['__sem', 'Sem congregação (triagem)']] : []), ...congsLista.map((c) => [c.id, c.nome])], f.cong)}
        ${sel('cargo', 'Cargo', [['', 'Qualquer'], ...CARGOS.map((c) => [c, c])], f.cargo)}
        ${sel('departamento', 'Departamento', [['', 'Qualquer'], ...DEPTOS.map((c) => [c, c])], f.departamento)}
        ${sel('revisar', 'Pendência', [['', 'Qualquer'], ...Object.entries(PENDENCIAS)], f.revisar)}
      </div>
      <div class="mb-filtros-acoes"><button type="button" id="mb-limpar">Limpar filtros</button></div>`;
    $$('#mb-filtros select').forEach((s) => s.addEventListener('change', () => {
      f[s.dataset.f] = s.value;
      if (s.dataset.f === 'setor') { f.area = ''; f.cong = ''; }
      if (s.dataset.f === 'area') f.cong = '';
      est.pagina = 0; desenharFiltros(); buscar();
    }));
    $('#mb-limpar').onclick = () => { est.f = { ...PADRAO }; est.pagina = 0; desenharFiltros(); buscar(); };
    const n = nFiltros();
    $('#mb-nfiltros').textContent = n || ''; $('#mb-nfiltros').hidden = !n;
    desenharChips();
  }
  // Cada filtro valendo vira uma etiqueta à vista, com × para tirar.
  function desenharChips() {
    const f = est.f, cx = $('#mb-chips'); if (!cx) return;
    const nomeCong = (id) => id === '__sem' ? 'Sem congregação' : congPorId(id)?.nome || 'Congregação';
    const rot = {
      situacao: (v) => FILTRO_SIT.find(([k]) => k === v)?.[1] || v,
      tipo: (v) => v === 'MEMBRO' ? 'Só membros' : 'Só congregados',
      setor: (v) => `Setor ${v}`, area: (v) => v, cong: nomeCong,
      cargo: (v) => v.charAt(0) + v.slice(1).toLowerCase(), departamento: (v) => v,
      revisar: (v) => `Pendência: ${PENDENCIAS[v] || v}`,
    };
    const ativos = Object.keys(rot).filter((k) => f[k]);
    cx.innerHTML = ativos.map((k) => `<button type="button" class="mb-chip" data-tirar="${k}" title="Tirar este filtro">${esc(rot[k](f[k]))}<span aria-hidden="true">×</span></button>`).join('');
    cx.hidden = !ativos.length;
    cx.querySelectorAll('[data-tirar]').forEach((b) => { b.onclick = () => {
      f[b.dataset.tirar] = '';
      if (b.dataset.tirar === 'setor') { f.area = ''; f.cong = ''; }
      if (b.dataset.tirar === 'area') f.cong = '';
      est.pagina = 0; desenharFiltros(); buscar();
    }; });
  }

  // Converte os filtros da tela no formato de Dados.membrosBuscar.
  function filtrosConsulta() {
    const f = est.f, q = { situacao: f.situacao, tipo: f.tipo, cargo: f.cargo, departamento: f.departamento, revisar: f.revisar };
    if (f.cong === '__sem') q.semCongregacao = true;
    else if (f.cong) q.congregacoes = [f.cong];
    else if (f.area || f.setor) q.congregacoes = congs().filter((c) => (!f.area || c.area === f.area)
      && (!f.setor || String(ctx.setorDaArea(c.area)) === String(f.setor))).map((c) => c.id);
    if (q.congregacoes && !q.congregacoes.length) q.congregacoes = ['00000000-0000-0000-0000-000000000000'];
    return q;
  }

  async function buscar() {
    if (!$('#mb-lista')) return;   // a pessoa já saiu da lista (ex.: abriu uma ficha antes da busca disparar)
    const meu = ++est.seq;
    $('#mb-lista').innerHTML = '<p class="mb-carregando">Carregando…</p>';
    try {
      const { linhas, total } = await Dados.membrosBuscar({ q: est.q, f: filtrosConsulta(), pagina: est.pagina, porPagina: est.porPagina });
      if (meu !== est.seq || !$('#mb-lista')) return;
      desenharLinhas(linhas, total);
    } catch (e) {
      if (meu === est.seq && $('#mb-lista')) $('#mb-lista').innerHTML = `<p class="msg erro">${esc(e.message)}</p>`;
    }
  }

  function desenharLinhas(linhas, total) {
    const r = est.resumo, n = nFiltros();
    const sit = FILTRO_SIT.find(([k]) => k === (est.f.situacao || ''))?.[1].toLowerCase() || '';
    $('#mb-resumo').innerHTML = `<b>${num(total)}</b> ${total === 1 ? 'ficha' : 'fichas'}${est.f.situacao ? ` · ${esc(sit)}` : ''}${est.q ? ` para “${esc(est.q)}”` : ''}`
      + (r && !est.q && !n ? ` <span class="mb-resumo-2">· ${num(r.membros_ativos)} membros e ${num(r.congregados_ativos)} congregados ativos</span>` : '')
      + (n ? ` · <a href="#" id="mb-limpar-2">limpar filtros</a>` : '');
    const l2 = $('#mb-limpar-2'); if (l2) l2.onclick = (e) => { e.preventDefault(); est.f = { ...PADRAO }; est.pagina = 0; desenharFiltros(); buscar(); };
    // Filtro de lugar: explica por que alguém pode não aparecer (só ativas; fichas ainda sem congregação).
    const lugar = est.f.cong && est.f.cong !== '__sem' || est.f.area || est.f.setor;
    const semCong = ehAdmin() && r ? (r.pendencias?.congregacao_nao_reconhecida || 0) : 0;
    $('#mb-dica-filtro').innerHTML = lugar ? [
      est.f.situacao === 'ATIVO' ? 'Mostrando só fichas <b>ativas</b>. <button type="button" class="mb-link" id="mb-ver-todas">Ver todas as situações</button>' : '',
      semCong ? `<b>${num(semCong)}</b> ${semCong === 1 ? 'ficha do Selfmaster ainda não está ligada' : 'fichas do Selfmaster ainda não estão ligadas'} a nenhuma congregação e não ${semCong === 1 ? 'aparece' : 'aparecem'} neste filtro. <a href="#membros/triagem">Ligar na Triagem ›</a>` : '',
    ].filter(Boolean).map((x) => `<span>${x}</span>`).join('') : '';
    $('#mb-dica-filtro').hidden = !lugar;
    const vt = $('#mb-ver-todas'); if (vt) vt.onclick = () => { est.f.situacao = ''; est.pagina = 0; desenharFiltros(); buscar(); };
    if (!linhas.length) {
      $('#mb-lista').innerHTML = r && !r.total && ehAdmin()
        ? '<div class="mb-vazio"><p>A base de membros ainda não foi importada.</p><a class="mb-botao primario" href="#admin/importar">Importar base do Selfmaster</a></div>'
        : '<div class="mb-vazio"><p>Nenhuma ficha encontrada.</p></div>';
      $('#mb-pag').innerHTML = ''; return;
    }
    $('#mb-lista').innerHTML = `<div class="mb-cab-lista"><span>Nome</span><span>Congregação</span><span>Situação</span><span>Cargo</span><span>Idade</span></div>`
      + linhas.map((m) => {
        const i = idade(m.data_nascimento);
        return `<a class="mb-linha" href="#membros/${m.codigo}">
          <span class="mb-pessoa"><span class="mb-av" style="background:${corDe(m)}">${esc(iniciais(m.nome))}${tagFoto(m, 'p')}</span>
            <span><b>${esc(m.nome)}</b><small>#${m.codigo} · ${m.tipo === 'CONGREGADO' ? 'Congregado' : 'Membro'}</small></span></span>
          <span class="mb-onde">${ondeTxt(m)}</span>
          <span>${m.situacao === 'ATIVO' ? '' : etqSit(m.situacao)}</span>
          <span class="mb-cargo">${esc(m.cargo ? m.cargo.charAt(0) + m.cargo.slice(1).toLowerCase() : '')}</span>
          <span class="mb-idade">${i != null ? `${i} anos` : ''}${m.revisar?.length ? ` <span class="mb-flag" title="${esc(m.revisar.map((x) => PENDENCIAS[x] || x).join(', '))}">⚑</span>` : ''}</span>
        </a>`;
      }).join('');
    const paginas = Math.ceil(total / est.porPagina);
    $('#mb-pag').innerHTML = paginas > 1 ? `<button id="mb-ant" ${est.pagina ? '' : 'disabled'}>‹ Anterior</button>
      <span>Página ${est.pagina + 1} de ${num(paginas)}</span><button id="mb-prox" ${est.pagina + 1 < paginas ? '' : 'disabled'}>Próxima ›</button>` : '';
    if (paginas > 1) {
      $('#mb-ant').onclick = () => { est.pagina--; buscar(); scrollTo(0, 0); };
      $('#mb-prox').onclick = () => { est.pagina++; buscar(); scrollTo(0, 0); };
    }
    $('#mb-lista').classList.toggle('so-ativos', est.f.situacao === 'ATIVO');   // todas ativas: a coluna Situação sairia vazia
    carregarFotos($('#mb-lista'));
  }

  // ================= FICHA =================
  // ---------- Fotos ----------
  // Links temporários (1 hora) do balde privado; guardados por alguns minutos para não pedir de novo a cada tela.
  const linksFoto = new Map();
  const podeMudarFoto = () => ['admin', 'editor'].includes(ctx.getPerfil()?.papel);
  async function carregarFotos(raiz) {
    const imgs = $$('img[data-foto]', raiz), agora = Date.now(), faltam = [];
    for (const img of imgs) { const c = linksFoto.get(img.dataset.foto); if (!c || c.ate < agora) faltam.push(img.dataset.foto); }
    if (faltam.length) {
      try {
        const novos = await Dados.fotosLinks([...new Set(faltam)]);
        for (const [k, url] of Object.entries(novos)) linksFoto.set(k, { url, ate: agora + 50 * 60 * 1000 });
      } catch { /* sem foto: ficam as iniciais */ }
    }
    for (const img of imgs) {
      const c = linksFoto.get(img.dataset.foto);
      if (!c) continue;
      img.onload = () => img.classList.add('ok');
      img.onerror = () => img.remove();
      img.src = c.url;
    }
  }
  const esquecerFoto = (codigo) => { linksFoto.delete(`m/${codigo}.jpg`); linksFoto.delete(`p/${codigo}.jpg`); };
  const tagFoto = (m, tam) => (m.foto_em ? `<img data-foto="${tam}/${m.codigo}.jpg" alt="">` : '');

  // Reduz a foto no próprio aparelho: média (até 600 px, para a ficha) e pequena (112 px quadrada, para a lista).
  async function abrirImagem(arquivo) {
    if (window.createImageBitmap) { try { return await createImageBitmap(arquivo); } catch { /* tenta pelo <img> */ } }
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image(); img.src = url; await img.decode(); return img;
    } finally { URL.revokeObjectURL(url); }
  }
  const paraJpeg = (cv, q) => new Promise((ok, falha) => cv.toBlob((b) => (b ? ok(b) : falha(new Error('Não foi possível converter a foto.'))), 'image/jpeg', q));
  async function reduzirFoto(arquivo) {
    const im = await abrirImagem(arquivo), w = im.width, h = im.height;
    if (!w || !h) throw new Error('Arquivo de imagem vazio ou quebrado.');
    const e = Math.min(1, 600 / Math.max(w, h)), cv = document.createElement('canvas');
    cv.width = Math.round(w * e); cv.height = Math.round(h * e);
    let g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
    const media = await paraJpeg(cv, 0.82);
    // quadrado da pequena: pega mais de cima, onde costuma estar o rosto
    const lado = Math.min(w, h), sx = (w - lado) / 2, sy = (h - lado) * 0.2, cp = document.createElement('canvas');
    cp.width = cp.height = 112; g = cp.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 112, 112);
    g.drawImage(im, sx, sy, lado, lado, 0, 0, 112, 112);
    const pequena = await paraJpeg(cp, 0.8);
    if (im.close) im.close();
    return { media, pequena };
  }

  let ficha = null, detalhes = null, abaFicha = 'dados';

  // A lista, a ficha e a triagem dividem a mesma tela: uma resposta lenta não pode desenhar por cima da tela atual.
  const aindaEm = (h) => location.hash === h;

  async function abrirFicha(codigo) {
    const h = `#membros/${codigo}`;
    if (!aindaEm(h)) return;
    tela().innerHTML = `<header class="rel-topo"><a href="#membros" class="voltar-inicio">← Membros</a></header><main class="mb-conteudo"><p class="mb-carregando">Carregando…</p></main>`;
    try {
      const [m, d] = await Promise.all([Dados.membro(codigo), Dados.membroDetalhes(codigo)]);
      if (!aindaEm(h)) return;
      if (!m) { $('main', tela()).innerHTML = '<div class="mb-vazio"><p>Ficha não encontrada ou fora da sua área.</p></div>'; return; }
      if (ficha?.codigo !== m.codigo) abaFicha = 'dados';
      ficha = m; detalhes = d; desenharFicha();
    } catch (e) { if (aindaEm(h)) $('main', tela()).innerHTML = `<p class="msg erro">${esc(e.message)}</p>`; }
  }

  function valorLeitura(c, v, m) {
    const [campo, , tipo] = c;
    if (tipo === 'bool') return v ? 'Sim' : 'Não';
    if (v == null || v === '') return '';
    if (tipo === 'data') { const i = campo === 'data_nascimento' ? idade(v) : null; return `${dataBR(v)}${i != null ? ` <small>(${i} anos)</small>` : ''}`; }
    if (tipo === 'cpf') return `<span id="mb-cpf">${mascCPF(v)}</span> <button type="button" class="mb-link" id="mb-cpf-ver">mostrar</button>`;
    if (tipo === 'fone') { const d = String(v).replace(/\D/g, ''); return `${esc(v)}${d.length >= 10 ? ` <a class="mb-zap" href="https://wa.me/${d.length <= 11 ? '55' : ''}${d}" target="_blank" rel="noopener">WhatsApp</a>` : ''}`; }
    if (tipo === 'sel') return esc((c[3].find(([k]) => k === v) || [v, v])[1]);
    if (tipo === 'cong') return ondeTxt(m);
    return esc(v);
  }
  // Ficha limpa: só o que está preenchido; os vazios viram uma linha "Sem dados" e cada bloco tem seu lápis.
  function grupoLeitura(id) {
    const [, titulo, cs] = GRUPOS.find((g) => g[0] === id);
    const cheios = [], vazios = [], sims = [];
    for (const c of cs) {
      if (c[0] === 'nome') continue;
      if (c[2] === 'bool') { if (ficha[c[0]]) sims.push(c[1]); continue; }
      const v = valorLeitura(c, ficha[c[0]], ficha);
      if (v) cheios.push(`<div class="mb-campo"><dt>${esc(c[1])}</dt><dd>${v}</dd></div>`); else vazios.push(c[1]);
    }
    const lapis = `<button type="button" class="mb-lapis" data-editar-grupo="${id}" aria-label="Editar ${esc(titulo)}" title="Editar só este bloco">✎ Editar</button>`;
    return `<section class="mb-grupo"><h3>${esc(titulo)}${lapis}</h3>
      ${cheios.length ? `<dl>${cheios.join('')}</dl>` : ''}
      ${sims.length ? `<p class="mb-sims">${sims.map((t) => `<span>✓ ${esc(t)}</span>`).join('')}</p>` : ''}
      ${vazios.length ? `<p class="mb-sem-dados">${cheios.length || sims.length ? 'Sem dados' : 'Nada preenchido'}: ${vazios.map(esc).join(', ')} · <button type="button" class="mb-link" data-editar-grupo="${id}">preencher</button></p>` : ''}
    </section>`;
  }

  function desenharFicha() {
    const m = ficha;
    const ult = detalhes.alteracoes[0];
    const funcAtual = detalhes.funcoes.filter((f) => !f.fim).map((f) => f.funcao).pop() || m.cargo;
    const abas = [['dados', 'Dados'], ['igreja', 'Igreja'], ['historico', `Histórico<span class="mb-so-pc"> na igreja</span> (${detalhes.historico.length})`],
      ['funcoes', `Funções (${detalhes.funcoes.length})`], ['alteracoes', `Alterações (${detalhes.alteracoes.length})`]];
    tela().innerHTML = `
      <header class="rel-topo"><a href="#membros" class="voltar-inicio">← Membros</a><span class="rel-esp"></span>
        <button class="primario" id="mb-editar">Editar ficha</button></header>
      <main class="mb-conteudo">
        <section class="mb-topo-ficha">
          <div class="mb-foto-bloco">
            <button type="button" class="mb-av grande${m.foto_em ? ' com-foto' : ''}" id="mb-foto-ver" style="background:${corDe(m)}" ${m.foto_em ? 'title="Ampliar a foto"' : 'tabindex="-1" disabled'}>${esc(iniciais(m.nome))}${tagFoto(m, 'm')}</button>
            ${podeMudarFoto() ? `<div class="mb-foto-bts">
              <label class="mb-foto-trocar"><input type="file" id="mb-foto-arq" accept="image/*"><span>📷 ${m.foto_em ? 'Trocar' : 'Pôr foto'}</span></label>
              ${m.foto_em ? '<button type="button" id="mb-foto-tirar">Remover</button>' : ''}</div>` : ''}
          </div>
          <div class="mb-topo-txt">
            <h1>${esc(m.nome)}</h1>
            <p class="mb-chips"><span class="mb-cod" title="O código nunca muda e nunca é reaproveitado">🔒 Código ${m.codigo}</span>
              <span class="mb-chip">${m.tipo === 'CONGREGADO' ? 'Congregado' : 'Membro'}</span>${etqSit(m.situacao)}
              ${funcAtual ? `<span class="mb-chip">${esc(funcAtual)}</span>` : ''}</p>
            <p class="mb-onde-ficha">${ondeTxt(m)}</p>
            <p class="dica">${m.foto_em ? `Foto: ${m.foto_origem === 'app' ? `enviada no app em ${dataBR(m.foto_em)}` : 'Selfmaster'} · ` : ''}${ult ? `Última alteração em ${dataBR(ult.em)} por ${esc(ult.usuario_nome || 'usuário')}` : 'Sem alterações feitas no app'}
              ${m.selfmaster_atualizacao ? ` · Selfmaster: atualizada em ${dataBR(m.selfmaster_atualizacao)}` : ''}</p>
          </div>
        </section>
        ${m.revisar?.length ? `<section class="mb-pendencias"><h3>⚑ Pendências</h3>${m.revisar.map((p) => `
          <div class="mb-pend"><div><b>${esc(PENDENCIAS[p] || p)}</b><small>${esc(DICA_PEND[p] || '')}</small></div>
          <button type="button" data-resolver="${esc(p)}">Resolvido</button></div>`).join('')}</section>` : ''}
        <nav class="mb-abas" role="tablist">${abas.map(([k, t]) => `<button role="tab" data-aba="${k}" class="${k === abaFicha ? 'ativa' : ''}">${t}</button>`).join('')}</nav>
        <div id="mb-aba"></div>
      </main>`;
    $('#mb-editar').onclick = () => editarFicha(ficha);
    // No celular as abas rolam para o lado: um esmaecido na borda mostra que há mais abas.
    const barra = $('.mb-abas', tela()), maisAbas = () => barra.classList.toggle('mais', barra.scrollLeft + barra.clientWidth < barra.scrollWidth - 4);
    const ativa = $('.ativa', barra); if (ativa && ativa.offsetLeft + ativa.offsetWidth > barra.clientWidth) barra.scrollLeft = ativa.offsetLeft - 24;
    barra.onscroll = maisAbas; maisAbas();
    carregarFotos($('.mb-topo-ficha', tela()));
    $('#mb-foto-ver').onclick = () => {
      const c = linksFoto.get(`m/${m.codigo}.jpg`);
      if (!c) return;
      const d = dialogo(`<div class="mb-foto-grande"><img src="${esc(c.url)}" alt="Foto de ${esc(m.nome)}"><p><b>${esc(m.nome)}</b> · #${m.codigo}</p>
        <div class="mb-dlg-acoes"><button type="button" data-fechar>Fechar</button></div></div>`);
      d.classList.add('mb-dlg-foto');
      d.onclick = (e) => { if (e.target === d) d.close(); };
    };
    const arq = $('#mb-foto-arq');
    if (arq) arq.onchange = async () => {
      const f = arq.files[0]; if (!f) return;
      const rot = $('.mb-foto-trocar span'); rot.textContent = 'Enviando…'; arq.disabled = true;
      try {
        const { media, pequena } = await reduzirFoto(f);
        await Dados.fotoEnviar(m.codigo, media, pequena);
        await Dados.fotoGravarNaFicha(m.codigo, true);
        esquecerFoto(m.codigo); ctx.avisar('Foto salva.'); await recarregarFicha();
      } catch (e) { ctx.avisar(e.message, 'erro'); rot.textContent = `📷 ${m.foto_em ? 'Trocar' : 'Pôr foto'}`; arq.disabled = false; arq.value = ''; }
    };
    const tirar = $('#mb-foto-tirar');
    if (tirar) tirar.onclick = async () => {
      if (!confirm(`Remover a foto de ${m.nome}?`)) return;
      tirar.disabled = true;
      try { await Dados.fotoRemover(m.codigo); esquecerFoto(m.codigo); ctx.avisar('Foto removida.'); await recarregarFicha(); }
      catch (e) { ctx.avisar(e.message, 'erro'); tirar.disabled = false; }
    };
    $$('[data-aba]', tela()).forEach((b) => { b.onclick = () => { abaFicha = b.dataset.aba; $$('[data-aba]', tela()).forEach((x) => x.classList.toggle('ativa', x === b)); desenharAba(); }; });
    $$('[data-resolver]', tela()).forEach((b) => { b.onclick = () => resolverPendencia(b.dataset.resolver); });
    desenharAba();
  }

  function desenharAba() {
    const alvo = $('#mb-aba');
    if (abaFicha === 'dados') alvo.innerHTML = `<div class="mb-grupos">${['pessoal', 'documentos', 'endereco', 'familia'].map(grupoLeitura).join('')}</div>`;
    else if (abaFicha === 'igreja') alvo.innerHTML = `<div class="mb-grupos">${['igreja', 'entrada', 'convencao'].map(grupoLeitura).join('')}</div>`;
    else if (abaFicha === 'historico') alvo.innerHTML = abaHistorico();
    else if (abaFicha === 'funcoes') alvo.innerHTML = abaFuncoes();
    else alvo.innerHTML = abaAlteracoes();
    const cpfBtn = $('#mb-cpf-ver');
    if (cpfBtn) cpfBtn.onclick = () => { const s = $('#mb-cpf'), aberto = cpfBtn.textContent === 'ocultar';
      s.textContent = aberto ? mascCPF(ficha.cpf) : fmtCPF(ficha.cpf); cpfBtn.textContent = aberto ? 'mostrar' : 'ocultar'; };
    $$('[data-editar-grupo]', alvo).forEach((b) => { b.onclick = () => editarFicha(ficha, b.dataset.editarGrupo); });
    const novoEv = $('#mb-ev-form');
    if (novoEv) novoEv.onsubmit = salvarEvento;
    const btnEv = $('#mb-ev-abrir');
    if (btnEv) btnEv.onclick = () => { novoEv.hidden = false; btnEv.hidden = true; $('[name=data]', novoEv).focus(); };
    const btnFn = $('#mb-fn-nova');
    if (btnFn) btnFn.onclick = () => editarFuncao(null);
    $$('[data-fn]', alvo).forEach((b) => { b.onclick = () => editarFuncao(detalhes.funcoes.find((f) => String(f.id) === b.dataset.fn), b.dataset.acao); });
  }

  function abaHistorico() {
    const evs = [...detalhes.historico].sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')) || String(b.criado_em).localeCompare(String(a.criado_em)));
    return `<div class="mb-aba-topo"><p class="dica">Conversão, batismos e recebimento vêm do Selfmaster. Transferências e mudanças de situação entram sozinhas quando a ficha é editada.</p>
        <button id="mb-ev-abrir">+ Registrar evento</button></div>
      <form id="mb-ev-form" class="mb-form-inline" hidden>
        <label>Data<input type="date" name="data" max="${hojeISO()}"></label>
        <label>Evento<select name="tipo">${EVENTOS.map((t) => `<option>${t}</option>`).join('')}</select></label>
        <label>Local<input name="local" maxlength="120"></label>
        <label class="largo">Descrição<input name="descricao" maxlength="300"></label>
        <button class="primario" type="submit">Salvar evento</button>
      </form>
      ${evs.length ? `<ol class="mb-linha-tempo">${evs.map((e) => `<li><span class="mb-lt-data">${e.data ? dataBR(e.data) : 'sem data'}</span>
          <div><b>${esc(e.tipo.charAt(0) + e.tipo.slice(1).toLowerCase())}</b>${e.local ? ` · ${esc(e.local)}` : ''}
          ${e.descricao ? `<p>${esc(e.descricao)}</p>` : ''}<small>${e.origem === 'selfmaster' ? 'Selfmaster' : `App · ${dataBR(e.criado_em)}`}</small></div></li>`).join('')}</ol>`
        : '<div class="mb-vazio"><p>Nenhum evento registrado.</p></div>'}`;
  }

  function abaFuncoes() {
    const fs = [...detalhes.funcoes].sort((a, b) => String(a.inicio || '').localeCompare(String(b.inicio || '')));
    return `<div class="mb-aba-topo"><p class="dica">Cada função com início e fim. Para promover, encerre a função atual e adicione a nova.</p>
        <button id="mb-fn-nova">+ Função</button></div>
      ${fs.length ? `<ul class="mb-funcoes">${fs.map((f) => `<li class="${f.fim ? '' : 'atual'}">
          <div><b>${esc(f.funcao)}</b>${f.fim ? '' : ' <span class="mb-sit ok">atual</span>'}
            <small>${f.inicio ? dataBR(f.inicio) : 'início não informado'} → ${f.fim ? dataBR(f.fim) : 'hoje'}${f.inicio ? ` · ${anos(f.inicio, f.fim)}` : ''}
            · ${f.origem === 'selfmaster' ? 'Selfmaster' : 'App'}</small>${f.observacao ? `<p>${esc(f.observacao)}</p>` : ''}</div>
          <span class="mb-fn-acoes">${f.fim ? '' : `<button data-fn="${f.id}" data-acao="encerrar">Encerrar</button>`}<button data-fn="${f.id}">Editar</button></span>
        </li>`).join('')}</ul>` : '<div class="mb-vazio"><p>Nenhuma função registrada.</p></div>'}`;
  }

  function abaAlteracoes() {
    const fmt = (campo, v) => {
      if (v == null || v === '') return '<i>vazio</i>';
      if (campo === 'congregacao_id') return esc(congPorId(v)?.nome || v);
      if (CAMPO[campo]?.[2] === 'data') return dataBR(v);
      if (CAMPO[campo]?.[2] === 'bool') return v === 'true' ? 'Sim' : 'Não';
      if (campo === 'cpf') return mascCPF(v);
      return esc(v);
    };
    const as = detalhes.alteracoes;
    return as.length ? `<p class="dica">Cada mudança feita no app fica registrada aqui, com quem fez e quando. A importação do Selfmaster não aparece como alteração.</p>
      <div class="mb-tabela-rolagem"><table class="mb-tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead><tbody>
      ${as.map((a) => `<tr><td>${new Date(a.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(a.usuario_nome || '—')}</td>
        <td>${esc(rotulo(a.campo))}</td><td>${fmt(a.campo, a.antes)}</td><td>${fmt(a.campo, a.depois)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="mb-vazio"><p>Nenhuma alteração feita no app até agora.</p></div>';
  }

  async function recarregarFicha() { await abrirFicha(ficha.codigo); }

  async function resolverPendencia(p) {
    try {
      await Dados.salvarMembro({ revisar: ficha.revisar.filter((x) => x !== p) }, ficha.codigo);
      ctx.avisar('Pendência marcada como resolvida.'); await recarregarFicha();
    } catch (e) { ctx.avisar(e.message, 'erro'); }
  }

  async function salvarEvento(e) {
    e.preventDefault();
    const f = e.target, v = (n) => f.elements[n].value.trim() || null;
    try {
      await Dados.adicionarEvento({ codigo: ficha.codigo, data: v('data'), tipo: v('tipo'), local: v('local'), descricao: v('descricao'), origem: 'app' });
      ctx.avisar('Evento registrado.'); abaFicha = 'historico'; await recarregarFicha();
    } catch (err) { ctx.avisar(err.message, 'erro'); }
  }

  // ---------- Diálogos ----------
  function dialogo(html) {
    let d = $('#mb-dlg');
    if (!d) { d = document.createElement('dialog'); d.id = 'mb-dlg'; document.body.appendChild(d); }
    d.className = ''; d.innerHTML = html; d.showModal();
    $$('[data-fechar]', d).forEach((b) => { b.onclick = () => d.close(); });
    return d;
  }

  function campoForm(c, v) {
    const [campo, rot, tipo, ops] = c, nome = `name="${campo}"`;
    if (tipo === 'bool') return `<label class="check"><input type="checkbox" ${nome}${v ? ' checked' : ''}> ${esc(rot)}</label>`;
    let ctl;
    if (tipo === 'sel') ctl = `<select ${nome}>${ops.map(([k, t]) => `<option value="${esc(k)}"${(v ?? '') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}${
      v && !ops.some(([k]) => k === v) ? `<option selected value="${esc(v)}">${esc(v)}</option>` : ''}</select>`;
    else if (tipo === 'cong') ctl = `<select ${nome}>${opcoesCong(v, ehAdmin() ? 'Sem congregação' : 'Escolha a congregação')}</select>`;
    else if (tipo === 'data') ctl = `<input type="date" ${nome} value="${esc(v || '')}" max="${hojeISO()}" min="1880-01-01">`;
    else if (tipo === 'numero') ctl = `<input type="number" ${nome} min="0" max="40" value="${esc(v ?? '')}">`;
    else if (tipo === 'cpf') ctl = `<input ${nome} inputmode="numeric" maxlength="14" placeholder="000.000.000-00" value="${esc(fmtCPF(v || ''))}">`;
    else ctl = `<input ${nome} value="${esc(v ?? '')}"${campo === 'nome' ? ' required minlength="2"' : ''}${campo === 'email' ? ' type="email"' : ''}>`;
    return `<label class="${campo === 'nome' || campo === 'endereco' || campo === 'congregacao_id' ? 'largo' : ''}">${esc(rot)}${ctl}</label>`;
  }

  function editarFicha(m, so = null) {
    const grupos = so ? GRUPOS.filter((g) => g[0] === so) : GRUPOS;
    const nova = !m, base = m || { tipo: 'MEMBRO', situacao: 'ATIVO', congregacao_id: ehAdmin() ? null : congsPermitidas()[0]?.id };
    const d = dialogo(`<form method="dialog" class="mb-dlg-form">
      <h2>${nova ? 'Nova ficha' : so ? `${esc(grupos[0][1])} <small>${esc(m.nome)} · 🔒 ${m.codigo}</small>` : `Editar ficha <small>🔒 Código ${m.codigo}</small>`}</h2>
      ${nova ? '<p class="dica">O código é gerado automaticamente (a partir de 23357) e nunca muda.</p>' : ''}
      ${grupos.map(([, titulo, cs]) => `<fieldset${so ? ' class="so-um"' : ''}><legend>${esc(titulo)}</legend><div class="mb-dlg-grade">${cs.map((c) => campoForm(c, base[c[0]])).join('')}</div></fieldset>`).join('')}
      <p class="msg" id="mb-dlg-msg"></p>
      <div class="mb-dlg-acoes"><button type="button" data-fechar>Cancelar</button><button type="submit" class="primario">${nova ? 'Criar ficha' : 'Salvar'}</button></div>
    </form>`);
    if (!so) d.classList.add('mb-dlg-grande');
    $('form', d).onsubmit = async (e) => {
      e.preventDefault();
      const fm = e.target, msg = $('#mb-dlg-msg', d);
      const campos = {};
      for (const [, , cs] of grupos) for (const [campo, , tipo] of cs) {
        const el = fm.elements[campo];
        let v = tipo === 'bool' ? el.checked : el.value.trim();
        if (tipo !== 'bool' && v === '') v = null;
        if (tipo === 'numero' && v != null) v = Number(v);
        if (tipo === 'cpf' && v != null) {
          v = v.replace(/\D/g, '');
          const erroCpf = v.length !== 11 ? 'O CPF precisa ter 11 dígitos.' : v !== base.cpf && !cpfValido(v) ? 'CPF inválido: confira os números (os dois últimos dígitos não batem).' : '';
          if (erroCpf) { msg.className = 'msg erro'; msg.textContent = erroCpf; fm.elements.cpf.focus(); return; }
        }
        if (tipo === 'texto' && v != null) v = v.replace(/\s+/g, ' ');
        if (nova ? (v != null && v !== false) : (v ?? null) !== (base[campo] ?? (tipo === 'bool' ? false : null))) campos[campo] = v;
      }
      if (nova) { campos.tipo ||= 'MEMBRO'; campos.situacao ||= 'ATIVO'; }
      if (!nova && !Object.keys(campos).length) { d.close(); return; }
      if (!ehAdmin() && !campos.congregacao_id && nova) { msg.className = 'msg erro'; msg.textContent = 'Escolha a congregação.'; return; }
      $('button[type=submit]', d).disabled = true;
      try {
        const salvo = await Dados.salvarMembro(campos, nova ? null : m.codigo);
        d.close(); ctx.avisar(nova ? `Ficha criada com o código ${salvo.codigo}.` : 'Ficha salva.');
        est.resumo = null;
        if (nova) location.hash = `#membros/${salvo.codigo}`; else await recarregarFicha();
      } catch (err) { msg.className = 'msg erro'; msg.textContent = err.message; $('button[type=submit]', d).disabled = false; }
    };
  }

  function editarFuncao(f, acao) {
    const enc = acao === 'encerrar';
    const d = dialogo(`<form method="dialog">
      <h2>${enc ? `Encerrar função` : f ? 'Editar função' : 'Nova função'}</h2>
      ${enc ? `<p><b>${esc(f.funcao)}</b> desde ${f.inicio ? dataBR(f.inicio) : '—'}</p>` : `<label>Função<select name="funcao">${CARGOS.map((c) => `<option${f?.funcao === c ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>Início<input type="date" name="inicio" value="${esc(f?.inicio || '')}" max="${hojeISO()}"></label>`}
      <label>${enc ? 'Data do encerramento' : 'Fim (deixe em branco se é a função atual)'}<input type="date" name="fim" value="${esc(f?.fim || (enc ? hojeISO() : ''))}" max="${hojeISO()}"${enc ? ' required' : ''}></label>
      <label>Observação<input name="observacao" maxlength="300" value="${esc(f?.observacao || '')}"></label>
      <p class="msg" id="mb-fn-msg"></p>
      <div class="mb-dlg-acoes"><button type="button" data-fechar>Cancelar</button><button type="submit" class="primario">Salvar</button></div>
    </form>`);
    $('form', d).onsubmit = async (e) => {
      e.preventDefault();
      const el = e.target.elements, v = (n) => el[n] ? (el[n].value.trim() || null) : undefined;
      // Ao mexer numa função vinda do Selfmaster ela passa a ser do app, para a reimportação não desfazer a mudança.
      const dados = { codigo: ficha.codigo, funcao: v('funcao') ?? f.funcao, inicio: v('inicio') === undefined ? f.inicio : v('inicio'),
        fim: v('fim'), observacao: v('observacao'), origem: 'app' };
      if (f) dados.id = f.id;
      if (dados.fim && dados.inicio && dados.fim < dados.inicio) { $('#mb-fn-msg', d).className = 'msg erro'; $('#mb-fn-msg', d).textContent = 'O fim não pode ser antes do início.'; return; }
      try { await Dados.salvarFuncao(dados); d.close(); ctx.avisar('Função salva.'); abaFicha = 'funcoes'; await recarregarFicha(); }
      catch (err) { $('#mb-fn-msg', d).className = 'msg erro'; $('#mb-fn-msg', d).textContent = err.message; }
    };
  }

  // ================= TRIAGEM E IMPORTAÇÃO (admin) =================
  let avisoTriagem = null;   // resultado do último "desfazer", mostrado no topo da Triagem
  const quando = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso), h = new Date(), hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === h.toDateString() ? `hoje, ${hora}` : `${d.toLocaleDateString('pt-BR')}, ${hora}`;
  };

  async function abrirTriagem() {
    if (!aindaEm('#membros/triagem')) return;
    tela().innerHTML = `<header class="rel-topo"><a href="#membros" class="voltar-inicio">← Membros</a><h1>Triagem</h1></header>
      <main class="mb-conteudo"><p class="mb-carregando">Carregando…</p></main>`;
    const r = await carregarResumo() || { total: 0, pendencias: {}, nao_reconhecidas: [] };
    if (!aindaEm('#membros/triagem')) return;
    const pend = Object.entries(r.pendencias || {}).sort((a, b) => b[1] - a[1]);
    const ligs = r.ligacoes || [], novo = avisoTriagem ? avisoTriagem.origem : null;
    $('main', tela()).innerHTML = `
      ${avisoTriagem ? `<div class="mb-aviso-ok" role="status">${avisoTriagem.html}</div>` : ''}
      ${pend.length ? `<section class="mb-cartao"><h2>Pendências <small>${num(r.revisar)} fichas</small></h2>
        <p class="dica">Nada é apagado: cada ficha fica marcada até alguém conferir. Toque numa pendência para ver as fichas.</p>
        <div class="mb-pend-chips">${pend.map(([k, n]) => `<button data-pend="${esc(k)}"><b>${num(n)}</b> ${esc(PENDENCIAS[k] || k)}</button>`).join('')}</div></section>` : ''}
      ${r.nao_reconhecidas?.length ? `<section class="mb-cartao"><h2>Congregações não reconhecidas</h2>
        <p class="dica">Nomes que vieram do Selfmaster e não batem com as 95 congregações. Ligue cada nome à congregação certa: todas as fichas sem congregação com esse nome passam para ela (e as próximas importações também).
          Deixe sem ligar o que não for congregação do distrito (ex.: SEM TEMPLO).</p>
        <div class="mb-tabela-rolagem"><table class="mb-tabela mb-tri mb-cartoes"><thead><tr><th>No Selfmaster</th><th>Fichas</th><th>Ativos</th><th>Ligar a</th><th></th></tr></thead><tbody>
        ${r.nao_reconhecidas.map((x, i) => `<tr class="${x.ativos ? '' : 'apagada'}${x.origem === novo ? ' mb-voltou' : ''}"><td class="mb-c-tit">${esc(x.origem)}</td>
          <td class="mb-c-num">${num(x.fichas)}<span class="mb-so-cel"> ${x.fichas === 1 ? 'ficha' : 'fichas'} · ${num(x.ativos)} ${x.ativos === 1 ? 'ativa' : 'ativas'}</span></td><td class="mb-c-num mb-c-ativos">${num(x.ativos)}</td>
          <td class="mb-c-sel"><select data-lig="${i}" aria-label="Ligar ${esc(x.origem)} a">${opcoesCong(null, 'Escolha…')}</select></td>
          <td class="mb-c-acao"><button data-ligar="${i}" disabled>Ligar</button></td></tr>`).join('')}
        </tbody></table></div></section>` : ''}
      ${ligs.length ? `<section class="mb-cartao" id="mb-ligacoes"><h2>Ligações feitas <small>${num(ligs.length)} ${ligs.length === 1 ? 'nome' : 'nomes'} do Selfmaster</small></h2>
        <p class="dica">Cada nome do Selfmaster que você ligou a uma congregação. Ligou errado? <b>Desfazer</b> devolve as fichas para “não reconhecida” e o nome volta para a lista abaixo, para ligar de novo.</p>
        <div class="mb-tabela-rolagem"><table class="mb-tabela mb-cartoes mb-lig"><thead><tr><th>No Selfmaster</th><th>Ligado a</th><th>Fichas</th><th>Quando</th><th></th></tr></thead><tbody>
        ${ligs.map((x, i) => {
          const c = congPorId(x.congregacao_id);
          return `<tr><td class="mb-c-tit">${esc(x.origem)}</td>
            <td><b class="mb-c-cong">${esc(c?.nome || 'Congregação removida')}</b>${c?.area ? ` <small>${esc(c.area)}</small>` : ''}</td>
            <td class="mb-c-num">${num((x.voltam || 0) + (x.ficam || 0))}<span class="mb-so-cel"> ${(x.voltam || 0) + (x.ficam || 0) === 1 ? 'ficha' : 'fichas'}</span></td>
            <td class="mb-c-quando">${esc(quando(x.definido_em))}${x.definido_por ? `<small>${esc(x.definido_por)}</small>` : ''}</td>
            <td class="mb-c-acao"><button type="button" class="mb-bt-desfazer" data-desfazer="${i}">↶ Desfazer</button></td></tr>`;
        }).join('')}
        </tbody></table></div></section>` : ''}
      ${!r.total ? `<section class="mb-cartao"><h2>A base de membros ainda não foi importada</h2>
        <p class="dica">A importação do Selfmaster (base de membros e fotos) fica em <b>Administração</b>.</p>
        <a class="mb-botao primario" href="#admin/importar">Ir para Importações ›</a></section>` : ''}`;
    avisoTriagem = null;
    $$('[data-desfazer]').forEach((b) => { b.onclick = () => confirmarDesfazer(ligs[b.dataset.desfazer]); });
    $$('[data-pend]').forEach((b) => { b.onclick = () => { est.f = { situacao: '', revisar: b.dataset.pend }; est.q = ''; est.pagina = 0; est.filtrosAbertos = true; location.hash = '#membros'; }; });
    $$('[data-lig]').forEach((s) => { s.onchange = () => { $(`[data-ligar="${s.dataset.lig}"]`).disabled = !s.value; }; });
    $$('[data-ligar]').forEach((b) => {
      b.onclick = async () => {
        const x = r.nao_reconhecidas[b.dataset.ligar], cid = $(`[data-lig="${b.dataset.ligar}"]`).value, c = congPorId(cid);
        if (!confirm(`Ligar ${x.fichas} ficha(s) de “${x.origem}” à congregação ${c?.nome}?`)) return;
        b.disabled = true;
        try { const n = await Dados.ligarCongregacao(x.origem, cid); ctx.avisar(`${n} ficha(s) ligadas a ${c?.nome}.`); abrirTriagem(); }
        catch (e) { ctx.avisar(e.message, 'erro'); b.disabled = false; }
      };
    });
  }

  // ================= ADMINISTRAÇÃO › IMPORTAÇÕES =================
  let caixaImport = null;
  async function desenharImportacoes(caixa) {
    caixaImport = caixa;
    caixa.innerHTML = '<p class="mb-carregando">Carregando…</p>';
    const r = await carregarResumo() || { total: 0 };
    if (caixaImport !== caixa || !caixa.isConnected) return;
    caixa.innerHTML = `
      <section class="mb-cartao">
        <h2>Importar base do Selfmaster</h2>
        <p class="dica">Escolha o arquivo <b>membros_adi_consolidado.json</b>. Ele é lido aqui no seu aparelho e enviado direto para o banco protegido — não passa pelo GitHub.
          Rodar de novo não duplica ninguém (o código é a chave) e <b>não sobrescreve fichas já editadas no app</b>.</p>
        <label class="mb-arquivo"><input type="file" id="mb-arquivo" accept=".json,application/json"> <span>Escolher arquivo…</span></label>
        <div id="mb-imp" hidden><div class="mb-progresso"><span id="mb-imp-barra"></span></div><p id="mb-imp-txt" class="dica"></p></div>
        <p class="dica">${r.total ? `No banco agora: <b>${num(r.total)}</b> fichas, <b>${num(r.ativos)}</b> ativas.` : 'Nenhuma ficha no banco ainda.'}</p>
      </section>
      ${r.total ? `<section class="mb-cartao" id="mb-fotos">
        <h2>Fotos dos membros <small>vindas do Selfmaster</small></h2>
        <p class="dica">Escolha a pasta <b>fotos_membros</b> que o script <b>baixar_fotos.py</b> criou no computador. Cada foto é reduzida aqui no seu aparelho
          e enviada para o armazenamento protegido — não passa pelo GitHub e só quem pode ver a ficha vê a foto.
          Pode parar e continuar depois: fichas que já têm foto são puladas. Use um <b>computador</b> (o celular não deixa escolher pasta).</p>
        <label class="mb-arquivo"><input type="file" id="mb-fotos-pasta" webkitdirectory multiple> <span>Escolher pasta…</span></label>
        <div id="mb-fotos-imp" hidden><div class="mb-progresso"><span id="mb-fotos-barra"></span></div><p id="mb-fotos-txt" class="dica"></p>
          <button type="button" id="mb-fotos-parar">Parar</button></div>
        <div class="mb-fotos-estat" id="mb-fotos-estat"><p class="dica">Carregando números…</p></div>
      </section>` : ''}`;
    $('#mb-arquivo').onchange = (e) => e.target.files[0] && importar(e.target.files[0]);
    if ($('#mb-fotos')) {
      mostrarNumerosFotos();
      $('#mb-fotos-pasta').onchange = (e) => e.target.files.length && enviarFotos([...e.target.files]);
    }
  }

  async function mostrarNumerosFotos(sit) {
    const caixa = $('#mb-fotos-estat'); if (!caixa) return;
    try {
      sit ||= await Dados.fotosSituacao();
      caixa.innerHTML = `<div><b>${num(sit.com_foto.length)}</b><small>fichas com foto</small></div>
        <div><b>${num(sit.ativos_com_foto)}</b><small>ativas com foto</small></div>
        <div><b>${num(sit.existentes.length - sit.com_foto.length)}</b><small>fichas sem foto</small></div>`;
    } catch (e) {
      const semScript = /situacao_fotos|foto_em|schema cache|does not exist|Could not find/i.test(e.message || '');
      caixa.innerHTML = semScript
        ? '<p class="msg erro">As fotos ainda não estão ligadas no banco. Rode o arquivo <b>supabase/fotos_membros.sql</b> no SQL Editor do Supabase e recarregue esta página.</p>'
        : `<p class="msg erro">${esc(e.message)}</p>`;
      const pasta = $('#mb-fotos-pasta'); if (semScript && pasta) pasta.disabled = true;
    }
  }

  // Envio em massa: lê <codigo>.jpg da pasta, reduz e envia 4 de cada vez; marca as fichas a cada 25.
  let pararFotos = false;
  // Avisa o app que um envio longo está andando (não sai por inatividade) e pede confirmação antes de fechar a página.
  const trabalhando = () => dispatchEvent(new Event('secretaria-trabalhando'));
  const naoFechar = (e) => { e.preventDefault(); e.returnValue = ''; };
  async function enviarFotos(arquivos) {
    const caixa = $('#mb-fotos-imp'), barra = $('#mb-fotos-barra'), txt = $('#mb-fotos-txt'), inp = $('#mb-fotos-pasta'), parar = $('#mb-fotos-parar');
    caixa.hidden = false; inp.disabled = true; parar.hidden = false; pararFotos = false; txt.className = 'dica';
    addEventListener('beforeunload', naoFechar);
    parar.onclick = () => { pararFotos = true; parar.hidden = true; txt.textContent += ' · parando…'; };
    const cont = { ok: 0, pulada: 0, semFicha: 0, erro: 0 }, falhas = [];
    try {
      txt.textContent = 'Conferindo quais fichas já têm foto…';
      const sit = await Dados.fotosSituacao(), existe = new Set(sit.existentes), tem = new Set(sit.com_foto);
      const porCodigo = new Map();
      for (const f of arquivos) {
        const mt = /^(\d{1,7})(?:\.[a-z0-9]{0,5})?$/i.exec(f.name);   // <codigo>.<extensão do Selfmaster>; o navegador decide se é imagem
        if (mt && !porCodigo.has(+mt[1])) porCodigo.set(+mt[1], f);
      }
      if (!porCodigo.size) throw new Error('Nenhuma foto no formato 1234.jpg nesta pasta. Escolha a pasta fotos_membros.');
      const fila = [];
      for (const [cod, f] of porCodigo) {
        if (!existe.has(cod)) cont.semFicha++; else if (tem.has(cod)) cont.pulada++; else fila.push([cod, f]);
      }
      const total = fila.length, prontas = [];
      const andamento = () => {
        trabalhando();
        const feitas = cont.ok + cont.erro;
        barra.style.width = `${total ? Math.round(feitas / total * 100) : 100}%`;
        txt.textContent = `Enviando… ${num(feitas)} de ${num(total)} fotos`
          + (cont.erro ? ` · ${num(cont.erro)} com problema` : '') + (cont.pulada ? ` · ${num(cont.pulada)} já estavam no app` : '');
      };
      const marcar = async (forcar) => {
        if (prontas.length >= 25 || (forcar && prontas.length)) await Dados.fotosMarcar(prontas.splice(0));
      };
      andamento();
      const trabalhador = async () => {
        while (fila.length && !pararFotos) {
          const [cod, f] = fila.shift();
          try {
            const { media, pequena } = await reduzirFoto(f);
            await Dados.fotoEnviar(cod, media, pequena);
            cont.ok++; prontas.push(cod); await marcar(false);
          } catch (e) { cont.erro++; falhas.push(`${f.name}: ${e.message}`); }
          andamento();
        }
      };
      await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
      await marcar(true);
      if (!pararFotos) barra.style.width = '100%';
      txt.className = cont.erro ? 'msg' : 'msg ok';
      txt.innerHTML = `${pararFotos ? 'Parado' : 'Pronto'}: <b>${num(cont.ok)}</b> fotos enviadas.`
        + (cont.pulada ? ` ${num(cont.pulada)} já estavam no app.` : '')
        + (cont.semFicha ? ` ${num(cont.semFicha)} sem ficha correspondente (ignoradas).` : '')
        + (cont.erro ? ` ${num(cont.erro)} com problema (arquivo quebrado):<br><small>${falhas.slice(0, 8).map(esc).join('<br>')}${falhas.length > 8 ? '<br>…' : ''}</small>` : '')
        + (pararFotos ? ' Escolha a pasta de novo para continuar.' : '');
      ctx.avisar(pararFotos ? 'Envio de fotos parado.' : 'Fotos enviadas.');
      linksFoto.clear();
      mostrarNumerosFotos();
    } catch (e) {
      txt.className = 'msg erro'; txt.textContent = `Não foi possível enviar as fotos: ${e.message}`;
    } finally { inp.disabled = false; inp.value = ''; parar.hidden = true; removeEventListener('beforeunload', naoFechar); }
  }

  function confirmarDesfazer(x) {
    const c = congPorId(x.congregacao_id), nomeC = c ? `<b>${esc(c.nome)}</b>${c.area ? ` (${esc(c.area)})` : ''}` : 'a congregação';
    const fichas = (n) => `${num(n)} ${n === 1 ? 'ficha' : 'fichas'}`;
    const d = dialogo(`<form method="dialog" class="mb-dlg-desfazer">
      <h2>Desfazer a ligação?</h2>
      <p>“<b>${esc(x.origem)}</b>” → ${nomeC}</p>
      <ul>
        <li><b>${fichas(x.voltam || 0)}</b> ${x.voltam === 1 ? 'volta' : 'voltam'} para <i>congregação não reconhecida</i> e o nome volta para a lista, para você ligar à congregação certa.</li>
        ${x.ficam ? `<li><b>${fichas(x.ficam)}</b> ${x.ficam === 1 ? 'foi editada' : 'foram editadas'} no app e <b>${x.ficam === 1 ? 'fica onde está' : 'ficam onde estão'}</b>, para não perder o que alguém já corrigiu.</li>` : ''}
        <li>Nada é apagado e não entra “Transferência” no histórico das pessoas. Fica anotado na aba Alterações de cada ficha.</li>
        <li>As próximas importações do Selfmaster não ligam mais esse nome sozinhas.</li>
      </ul>
      <p class="msg" id="mb-df-msg"></p>
      <div class="mb-dlg-acoes"><button type="button" data-fechar>Cancelar</button><button type="submit" class="mb-perigo">Desfazer ligação</button></div>
    </form>`);
    $('form', d).onsubmit = async (e) => {
      e.preventDefault();
      const bt = $('button[type=submit]', d);
      bt.disabled = true;
      try {
        const r = await Dados.desfazerLigacao(x.origem);
        d.close();
        avisoTriagem = { origem: x.origem, html: `Ligação desfeita: <b>${fichas(r.voltaram)}</b> de “${esc(x.origem)}” ${r.voltaram === 1 ? 'voltou' : 'voltaram'} para <i>congregação não reconhecida</i>.`
          + (r.ficaram ? ` ${fichas(r.ficaram)} ${r.ficaram === 1 ? 'editada' : 'editadas'} no app ${r.ficaram === 1 ? 'ficou onde estava' : 'ficaram onde estavam'}.` : '') };
        ctx.avisar('Ligação desfeita.');
        abrirTriagem();
      } catch (err) {
        $('#mb-df-msg', d).className = 'msg erro'; $('#mb-df-msg', d).textContent = err.message; bt.disabled = false;
      }
    };
  }

  // ---------- Normalização (mesmas regras de scripts/importar_membros.py) ----------
  const texto = (v) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t || null; };
  function data(v, hoje) {
    const t = texto(v);
    if (!t) return [null, false];
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
    if (!m) return [null, true];
    const [, d, mes, a] = m.map(Number), dt = new Date(Date.UTC(a, mes - 1, d));
    if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== d) return [null, true];
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    if (a < 1880 || iso > hoje) return [null, true];
    return [iso, false];
  }
  const sim = (v) => ['S', 'SIM'].includes((texto(v) || '').toUpperCase());
  const FUNCOES = { auxiliar: 'AUXILIAR', diacono: 'DIÁCONO', presbitero: 'PRESBÍTERO', evangelista_local: 'EVANGELISTA LOCAL', evangelista: 'EVANGELISTA', pastor: 'PASTOR' };
  const CARGO_SM = { DIACONO: 'DIÁCONO', PRESBITERO: 'PRESBÍTERO', 'EV. LOCAL': 'EVANGELISTA LOCAL', MISSIONARIO: 'MISSIONÁRIO(A)', 'MISSIONARIO(A)': 'MISSIONÁRIO(A)' };

  function normalizar(regs, apelidos) {
    const hoje = hojeISO();
    const nossas = new Map(congs().map((c) => [chave(c.nome), c.nome]));
    for (const [k, v] of Object.entries(apelidos || {})) if (!k.startsWith('_')) {
      if (v === null) nossas.delete(chave(k));
      else if (congs().some((c) => c.nome === v)) nossas.set(chave(k), v);
    }
    const conta = (arr) => arr.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
    const cpfs = conta(regs.map((r) => String(r.cpf || '').replace(/\D/g, '')));
    const pares = conta(regs.map((r) => `${chave(r.nome)}|${r.datanascimento}`));
    const membros = [], funcoes = [], historico = [];
    for (const r of regs) {
      const codigo = parseInt(String(r.codigo).trim(), 10);
      if (!Number.isFinite(codigo) || !texto(r.nome)) continue;
      const rev = [], d = {};
      for (const [campo, destino] of [['datanascimento', 'data_nascimento'], ['dataconversao', 'data_conversao'], ['datarecebimento', 'data_recebimento'],
        ['databatismo', 'data_batismo'], ['databatismoespsanto', 'data_batismo_es'], ['probatorio_inicia', 'probatorio_inicio'],
        ['probatorio_fim', 'probatorio_fim'], ['datainclusao', 'selfmaster_inclusao'], ['dataatualizacao', 'selfmaster_atualizacao']]) d[destino] = data(r[campo], hoje)[0];
      if (String(r.datanascimento || '').trim() === '30/05/1901' || (d.data_nascimento || '9') < '1900') rev.push('nascimento_suspeito');
      if (d.data_batismo && d.data_nascimento && d.data_batismo < d.data_nascimento) rev.push('batismo_antes_do_nascimento');
      const congTxt = texto(r.congregacao), cong = congTxt ? nossas.get(chave(congTxt)) : null;
      if (!cong) rev.push('congregacao_nao_reconhecida');
      let situacao = (texto(r.situacao) || 'DESCONHECIDO').toUpperCase();
      if (!SITUACOES.includes(situacao)) situacao = 'DESCONHECIDO';
      if (situacao === 'DESCONHECIDO') rev.push('situacao_desconhecida');
      let cpf = String(r.cpf || '').replace(/\D/g, '') || null;
      if (cpf && (cpf.length !== 11 || new Set(cpf).size === 1)) { rev.push('cpf_invalido'); cpf = null; }
      else if (cpf && cpfs.get(cpf) > 1) rev.push('cpf_repetido');
      if (cpf && !cpfValido(cpf)) rev.push('cpf_digito');   // mantém o número (pode ser só um dígito trocado) e marca para conferir
      if (pares.get(`${chave(r.nome)}|${r.datanascimento}`) > 1) rev.push('possivel_duplicado');
      const filhos = texto(r.qtdfilhos), cargo = texto(r.cargo), tiporec = (texto(r.tiporecebimento) || '').toUpperCase() || null;
      const sexo = (texto(r.sexo) || '').toUpperCase(), tipo = (texto(r.tipopessoa) || 'MEMBRO').toUpperCase();
      membros.push({
        codigo, nome: texto(r.nome), data_nascimento: d.data_nascimento, sexo: ['MASCULINO', 'FEMININO'].includes(sexo) ? sexo : null,
        estado_civil: texto(r.estadocivil), tipo_sanguineo: texto(r.tiposanguineo), naturalidade: texto(r.naturalidade), uf: texto(r.uf),
        grau_instrucao: texto(r.grauinstrucao), formacao: texto(r.formacao), profissao: texto(r.profissao), rg: texto(r.rg), cpf,
        titulo_eleitoral: texto(r.tituloeleitoral), zona: texto(r.zona), secao: texto(r.secao), endereco: texto(r.endereco), numero: texto(r.numero),
        bairro: texto(r.bairro), cidade: texto(r.cidade), cep: texto(r.cep), telefone: texto(r.telefone), whatsapp: texto(r.fonezap), email: texto(r.email),
        mae: texto(r.mae), pai: texto(r.pai), conjuge: texto(r.conjuge),
        qtd_filhos: filhos && /^\d+$/.test(filhos) && +filhos <= 40 ? +filhos : null,
        tipo: ['MEMBRO', 'CONGREGADO'].includes(tipo) ? tipo : 'MEMBRO', situacao, congregacao_nome: cong || null, congregacao_origem: congTxt,
        registro: texto(r.registro), livro: texto(r.livro), pagina: texto(r.pagina),
        cargo: cargo ? (CARGO_SM[cargo.toUpperCase()] || cargo.toUpperCase()) : null, departamento: texto(r.departamento),
        dizimista: sim(r.dizimista), missoes: sim(r.missoes), aluno_ebd: sim(r.alunoebd), ajuda_social: sim(r.prec_ajuda_social),
        data_conversao: d.data_conversao, local_conversao: texto(r.localconversao), data_recebimento: d.data_recebimento,
        tipo_recebimento: ['BATISMO', 'ACLAMAÇÃO', 'CARTA DE MUDANÇA'].includes(tiporec) ? tiporec : null, local_origem: texto(r.localorigem),
        data_batismo: d.data_batismo, local_batismo: texto(r.localbatismo), data_batismo_es: d.data_batismo_es, local_batismo_es: texto(r.localbatismoespsanto),
        teologia: sim(r.teologia), local_teologia: texto(r.local_teologia), probatorio: sim(r.probatorio),
        probatorio_inicio: d.probatorio_inicio, probatorio_fim: d.probatorio_fim, numero_comieadepa: texto(r.comieadepa), numero_cgadb: texto(r.cgadb),
        foto_arquivo: texto(r.foto_salva), revisar: rev, selfmaster_usuario: texto(r.usuario),
        selfmaster_inclusao: d.selfmaster_inclusao, selfmaster_atualizacao: d.selfmaster_atualizacao,
      });
      for (const [campo, funcao] of Object.entries(FUNCOES)) { const [ini] = data(r[campo], hoje); if (ini) funcoes.push({ codigo, funcao, inicio: ini }); }
      for (const [tipoEv, dt, local] of [['CONVERSÃO', d.data_conversao, r.localconversao], ['BATISMO NAS ÁGUAS', d.data_batismo, r.localbatismo],
        ['BATISMO NO ESPÍRITO SANTO', d.data_batismo_es, r.localbatismoespsanto], ['RECEBIMENTO', d.data_recebimento, r.localorigem]]) {
        if (dt) historico.push({ codigo, data: dt, tipo: tipoEv, local: texto(local), descricao: tipoEv === 'RECEBIMENTO' && tiporec ? `Recebido por ${tiporec.toLowerCase()}` : null });
      }
    }
    return { membros, funcoes, historico };
  }

  async function importar(arquivo) {
    const caixa = $('#mb-imp'), barra = $('#mb-imp-barra'), txt = $('#mb-imp-txt'), inp = $('#mb-arquivo');
    caixa.hidden = false; inp.disabled = true; barra.style.width = '0%'; txt.className = 'dica';
    try {
      txt.textContent = 'Lendo o arquivo…';
      let bruto;
      try { bruto = JSON.parse(await arquivo.text()); } catch { throw new Error('o arquivo não é um JSON válido. Escolha o membros_adi_consolidado.json.'); }
      const regs = Array.isArray(bruto) ? bruto : bruto.registros;
      if (!Array.isArray(regs) || !regs.length || !('codigo' in regs[0]) || !('nome' in regs[0])) throw new Error('Este arquivo não parece a base de membros do Selfmaster (faltam “registros” com código e nome).');
      let apelidos = {};
      try { apelidos = await (await fetch('data/apelidos_selfmaster.json', { cache: 'no-cache' })).json(); } catch { /* segue sem apelidos */ }
      const { membros, funcoes, historico } = normalizar(regs, apelidos);
      const LOTE = 400, tot = { membros: 0, funcoes: 0, historico: 0 };
      const porCod = (arr) => arr.reduce((m, x) => { (m.get(x.codigo) || m.set(x.codigo, []).get(x.codigo)).push(x); return m; }, new Map());
      const fPor = porCod(funcoes), hPor = porCod(historico);
      for (let i = 0; i < membros.length; i += LOTE) {
        const ms = membros.slice(i, i + LOTE), cods = ms.map((m) => m.codigo);
        const r = await Dados.cargaMembros({ membros: ms, funcoes: cods.flatMap((c) => fPor.get(c) || []), historico: cods.flatMap((c) => hPor.get(c) || []) });
        for (const k in tot) tot[k] += r?.[k] || 0;
        const feito = Math.min(i + LOTE, membros.length);
        barra.style.width = `${Math.round(feito / membros.length * 100)}%`;
        txt.textContent = `Enviando… ${num(feito)} de ${num(membros.length)} fichas`; trabalhando();
      }
      const protegidas = membros.length - tot.membros;
      txt.className = 'msg ok';
      txt.textContent = `Pronto: ${num(tot.membros)} fichas, ${num(tot.funcoes)} funções e ${num(tot.historico)} eventos de histórico gravados.`
        + (protegidas ? ` ${num(protegidas)} ficha(s) já editadas no app foram mantidas como estão.` : '');
      ctx.avisar('Base de membros importada.');
      est.resumo = null;
      setTimeout(() => { if (caixaImport?.isConnected && !caixaImport.closest('[hidden]')) desenharImportacoes(caixaImport); }, 2500);
    } catch (e) {
      txt.className = 'msg erro';
      txt.textContent = `Não foi possível importar: ${e.message}` + (barra.style.width !== '0%' ? ' O que já foi enviado ficou gravado; escolha o arquivo de novo para continuar (não duplica).' : '');
    } finally { inp.disabled = false; inp.value = ''; }
  }

  // ================= ENTRADA =================
  async function abrir(rota) {
    const p = ctx.getPerfil();
    if (Dados.modo !== 'nuvem' || !p || !['admin', 'editor'].includes(p.papel)) {
      tela().innerHTML = `<header class="rel-topo"><a href="#inicio" class="voltar-inicio">← Início</a><h1>Membros</h1></header>
        <main class="mb-conteudo"><div class="mb-vazio"><p>${Dados.modo !== 'nuvem' ? 'O cadastro de membros só funciona online, com login.' : 'Seu acesso não inclui o cadastro de membros.'}</p></div></main>`;
      return;
    }
    const [, sub] = rota.split('/');
    if (sub === 'triagem') { if (!ehAdmin()) { location.hash = '#membros'; return; } await abrirTriagem(); }
    else if (/^\d+$/.test(sub || '')) { if (String(+sub) !== sub) { location.replace(`#membros/${+sub}`); return; } await abrirFicha(+sub); }
    else {
      const h = location.hash;
      if (!est.resumo) await carregarResumo();
      if (aindaEm(h)) desenharLista();
    }
  }

  return {
    iniciar(c) { ctx = c; },
    abrir,
    resumo: () => est.resumo,
    carregarResumo,
    desenharImportacoes,
    _normalizar: (regs, apelidos) => normalizar(regs, apelidos),   // usado nos testes
  };
})();
