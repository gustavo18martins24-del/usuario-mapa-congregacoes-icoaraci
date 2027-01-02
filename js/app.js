/* Mapa das Congregações – Distrito Icoaraci (Belém-PA)
 * Leaflet (mapa) + Turf (análise espacial) + SheetJS (planilhas) + Dados (Supabase ou modo local).
 * Distâncias em linha reta: geodésica de Haversine (Turf). Rotas pelas ruas: OSRM sobre o OpenStreetMap.
 */
(() => {
  'use strict';

  // ---------- Estrutura do distrito ----------
  const ESPECIAIS = ['Templo Central', 'Manancial de Bênção'];
  const N_AREAS = 33, TOTAL_ESPERADO = 95;
  // Paleta do site: Cream, Slate Blue, Teal, Terracotta, Mustard, Sage Green, Dusty Rose, Deep Plum (+ carvão).
  const PALETA = { creme: '#FEFFC5', ardosia: '#7A6E52', teal: '#700306', terracota: '#BF200A', mostarda: '#ACA183',
                   salvia: '#ACA183', rosa: '#C47C8A', ameixa: '#5B3A62', carvao: '#270303' };
  // Cores dos setores nas camadas de análise (territórios, Voronoi, raios), tiradas da mesma paleta.
  // Terracotta e Mustard levemente ajustados para os 5 setores passarem no teste de daltonismo.
  const COR_SETOR = { 1: '#5B3A62', 2: '#8FA68F', 3: '#59718A', 4: '#B8552A', 5: '#DDB02E' };
  const COR_SEM_SETOR = '#8a857c';
  const CENTRO = [-1.305, -48.468];
  const PERTO_M = 500, ISOLADA_M = 2000;
  const PAPEIS = { pendente: 'Pendente', leitor: 'Leitor', editor: 'Editor', admin: 'Admin' };

  // ---------- Estado ----------
  let areas = [];            // [{ nome, setor, responsavel, ordem }]
  let congregacoes = [];
  let perfil = null;         // { papel, area, nome, email }
  let bairros = null, uniaoBairros = null, localidades = [];
  let posicionando = null;   // congregação aguardando clique no mapa
  const marcadores = new Map();

  // ---------- Utilidades ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const km = (m) => m >= 1000 ? `${(m / 1000).toFixed(2).replace('.', ',')} km` : `${Math.round(m)} m`;
  const min = (s) => s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const temPos = (c) => Number.isFinite(c.lat) && Number.isFinite(c.lng);
  const posicionadas = () => congregacoes.filter(temPos);
  const ponto = (c) => turf.point([c.lng, c.lat], { id: c.id });
  const distM = (a, b) => turf.distance(ponto(a), ponto(b), { units: 'kilometers' }) * 1000;
  const areaDe = (nome) => areas.find((a) => a.nome === nome);
  // Manancial de Bênção não pertence a nenhuma área, mas é do Setor 5.
  const setorDaArea = (nome) => areaDe(nome)?.setor ?? (nome === 'Manancial de Bênção' ? 5 : null);
  const setorDe = (c) => setorDaArea(c.area);
  const sedeDa = (area) => congregacoes.find((c) => c.area === area && c.sede_area);
  const ehEspecial = (c) => ESPECIAIS.includes(c.area);
  const ordemArea = (nome) => areaDe(nome)?.ordem ?? 999;
  const rotuloArea = (nome) => nome;
  const num = (v, casas = 0) => (v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
  const reais = (v) => (v == null ? '–' : `R$ ${num(v)}`);

  const corDe = (c) => COR_SETOR[setorDe(c)] || COR_SEM_SETOR;

  // ---------- Ícones (alfinetes) ----------
  // Congregação: Teal com templo creme · Sede da área e Templo Central: Terracotta com estrela creme e contorno carvão.
  // O Manancial de Bênção segue o padrão das congregações. O número no canto indica o setor.
  const PINO = 'M20 50C20 50 4 31 4 19a16 16 0 0 1 32 0c0 12-16 31-16 31z';
  const ehSedeVisual = (c) => !!c.sede_area && c.area !== 'Manancial de Bênção';
  // Cor do alfinete = setor (paleta validada para daltonismo); sem setor (Manancial) = Teal.
  // Setores 2 (sálvia) e 5 (mostarda) são claros: desenho e número em carvão para manter o contraste.
  const SETOR_CLARO = new Set([2, 5]);
  const numeroArea = (area) => (area === 'Templo Central' ? 'TC' : (String(area).match(/\d+/) || [''])[0]);
  function svgPino(sede, w, setor, area) {
    const corpo = COR_SETOR[setor] || PALETA.teal;
    const tinta = SETOR_CLARO.has(setor) ? PALETA.carvao : PALETA.creme;
    const borda = SETOR_CLARO.has(setor) ? PALETA.carvao : PALETA.creme;
    const num = sede ? numeroArea(area) : '';
    const glifo = sede
      ? `<text x="20" y="19.5" text-anchor="middle" dominant-baseline="central" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-weight="800" font-size="${num.length > 1 ? 14 : 17}" fill="${tinta}">${num}</text>`
      : `<g transform="translate(8 7)"><path d="M12 3v3M10.5 4.5h3" stroke="${tinta}" stroke-width="1.6" stroke-linecap="round"/><path d="M5 11.5 12 7l7 4.5V19H5z" fill="${tinta}"/><rect x="10.3" y="13.5" width="3.4" height="5.5" rx="1.7" fill="${corpo}"/></g>`;
    const contorno = sede ? `<path d="${PINO}" fill="none" stroke="${PALETA.carvao}" stroke-width="5"/>` : '';
    return `<svg class="svg-pino" width="${w}" height="${Math.round(w * 1.3)}" viewBox="0 0 40 52" aria-hidden="true">${contorno}<path d="${PINO}" fill="${corpo}" stroke="${sede ? PALETA.creme : borda === PALETA.carvao ? '#ffffff' : PALETA.creme}" stroke-width="2.5"/>${glifo}</svg>`;
  }
  const chipSetor = (setor) => (setor ? `<span class="chip-setor" style="--c:${COR_SETOR[setor] || COR_SEM_SETOR}">Setor ${setor}</span>` : '');
  const miniPino = (c) => `<span class="mini-pino">${svgPino(ehSedeVisual(c), 20, setorDe(c), c.area)}</span>`;

  // Padroniza a grafia da área: "1", "01", "AREA 1", "1ª Área", "Área-01" → "Área 1".
  function normalizarArea(bruto) {
    const s = String(bruto ?? '').trim(); if (!s) return '';
    const n = norm(s);
    if (/templo|central/.test(n)) return 'Templo Central';
    if (/manancial/.test(n)) return 'Manancial de Bênção';
    const num = n.match(/\d+/);
    return num ? `Área ${parseInt(num[0], 10)}` : s;
  }

  // ---------- Permissões ----------
  const papel = () => perfil?.papel;
  const ehAdmin = () => papel() === 'admin';
  const podeEditar = (c) => ehAdmin() || (papel() === 'editor' && c && c.area === perfil.area);
  function aplicarPermissoes() {
    $$('[data-papel]').forEach((el) => { el.hidden = !el.dataset.papel.split(' ').includes(papel()); });
    $$('[data-modo]:not([data-modo=entrar]):not([data-modo=cadastrar]):not([data-modo=recuperar])').forEach((el) => {
      if (el.dataset.modo !== Dados.modo) el.hidden = true;
    });
  }

  function avisar(texto, tipo = 'ok') {
    const el = $('#aviso-flutuante');
    el.textContent = texto; el.className = tipo; el.hidden = false;
    clearTimeout(avisar.t); avisar.t = setTimeout(() => { el.hidden = true; }, 3500);
  }

  // ================= LOGIN =================
  const SENHA_MIN = 10;
  let modoLogin = 'entrar';
  function mostrarTela(id) {
    ['#tela-login', '#tela-visita', '#tela-pendente', '#tela-nova-senha', '#tela-inicio', '#tela-relatorio', '#tela-admin', '#tela-membros', '#app'].forEach((t) => { $(t).hidden = t !== id; });
  }
  $$('.abas-login button').forEach((b) => b.addEventListener('click', () => {
    modoLogin = b.dataset.modo;
    $$('.abas-login button').forEach((x) => x.classList.toggle('ativa', x === b));
    $$('#form-login [data-so]').forEach((el) => { el.hidden = !el.dataset.so.split(' ').includes(modoLogin); });
    $('#login-senha').required = modoLogin !== 'recuperar';
    $('#login-nome').required = modoLogin === 'cadastrar';
    $('#login-senha').autocomplete = modoLogin === 'cadastrar' ? 'new-password' : 'current-password';
    // Senha nova: no mínimo 10 caracteres. Para entrar não exige (quem já tem senha de 6 continua entrando).
    if (modoLogin === 'cadastrar') $('#login-senha').minLength = SENHA_MIN; else $('#login-senha').removeAttribute('minlength');
    $('#btn-login').textContent = { entrar: 'Entrar', cadastrar: 'Criar conta', recuperar: 'Enviar link de recuperação' }[modoLogin];
    $('#login-msg').textContent = '';
  }));
  $$('#form-login [data-so]').forEach((el) => { el.hidden = !el.dataset.so.split(' ').includes('entrar'); });
  $('#form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#login-msg'), btn = $('#btn-login');
    const email = $('#login-email').value.trim().toLowerCase(), senha = $('#login-senha').value;
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Aguarde…';
    try {
      if (modoLogin === 'entrar') { await Dados.entrar(email, senha); await abrirApp(); }
      else if (modoLogin === 'cadastrar') {
        if (senha.length < SENHA_MIN) throw new Error(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
        const r = await Dados.cadastrar($('#login-nome').value.trim(), email, senha);
        if (r.session) await abrirApp();
        else { msg.className = 'msg ok'; msg.textContent = 'Conta criada! Abra o e-mail de confirmação que enviamos e depois entre aqui.'; }
      } else {
        await Dados.recuperarSenha(email);
        msg.className = 'msg ok'; msg.textContent = 'Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha.';
      }
    } catch (err) { msg.className = 'msg erro'; msg.textContent = err.message; }
    btn.disabled = false;
  });
  $('#form-nova-senha').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if ($('#nova-senha').value.length < SENHA_MIN) throw new Error(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
      await Dados.novaSenha($('#nova-senha').value); history.replaceState(null, '', location.pathname); await abrirApp(); }
    catch (err) { $('#nova-senha-msg').className = 'msg erro'; $('#nova-senha-msg').textContent = err.message; }
  });
  $$('.btn-sair').forEach((b) => b.addEventListener('click', async () => { await Dados.sair(); location.reload(); }));

  // Sai sozinho depois de 30 minutos sem uso (protege CPF e endereços em computador compartilhado).
  // A última atividade fica guardada no aparelho: vale para todas as abas e para quem reabre o app no dia seguinte.
  const INATIVO_MS = 30 * 60 * 1000, CH_ATIV = 'secretaria-ultima-atividade';
  const ultimaAtividade = () => +localStorage.getItem(CH_ATIV) || 0;
  const expirou = () => ultimaAtividade() && Date.now() - ultimaAtividade() > INATIVO_MS;
  async function sairPorInatividade() {
    sessionStorage.setItem('secretaria-saiu-inativo', '1');
    localStorage.removeItem(CH_ATIV);
    try { await Dados.sair(); } catch { /* sem internet: a sessão some no próximo acesso */ }
    location.reload();
  }
  function vigiarInatividade() {
    if (Dados.modo !== 'nuvem' || vigiarInatividade.ligado) return;
    vigiarInatividade.ligado = true;
    let gravado = 0;
    const marcar = () => { const t = Date.now(); if (t - gravado > 15000) { gravado = t; localStorage.setItem(CH_ATIV, String(t)); } };
    marcar();
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, marcar, { passive: true }));
    addEventListener('secretaria-trabalhando', marcar);   // envio longo em andamento (fotos, base): não sai no meio
    const conferir = () => { if (expirou()) sairPorInatividade(); };
    setInterval(conferir, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) conferir(); });
  }
  if (sessionStorage.getItem('secretaria-saiu-inativo')) {
    sessionStorage.removeItem('secretaria-saiu-inativo');
    $('#login-msg').className = 'msg'; $('#login-msg').textContent = 'Você saiu automaticamente depois de 30 minutos sem uso. Entre de novo.';
  }

  // ================= MAPA =================
  // Ícones de traço (os mesmos do Início) para a ficha da congregação no mapa.
  const fxSvg = (d) => `<svg class="fx-ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const FX = {
    pino: fxSvg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    pessoa: fxSvg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'),
    sede: fxSvg('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
    relatorio: fxSvg('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 14l2 2 4-4"/>'),
    grupo: fxSvg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2.2.6 3.5 2.4 3.5 5.2"/>'),
    igreja: fxSvg('<path d="M12 2v4M10 4h4M5 21V11l7-5 7 5v10"/><path d="M10 21v-5h4v5"/>'),
  };
  const mapa = L.map('mapa', { zoomControl: true }).setView(CENTRO, 13);
  const ruas = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  const satelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagens © Esri, Maxar, Earthstar Geographics' });
  // Duas escolhas simples: "Mapa" (o da Secretaria, com nomes oficiais; se o navegador não suportar, o OpenStreetMap) e "Satélite".
  let baseMapa = ruas, vetorial = null;
  function trocarBase(qual) {
    const alvo = qual === 'satelite' ? satelite : baseMapa;
    [ruas, satelite, vetorial].forEach((l) => { if (l && l !== alvo && mapa.hasLayer(l)) mapa.removeLayer(l); });
    if (!mapa.hasLayer(alvo)) alvo.addTo(mapa);
    $$('.troca-base button').forEach((b) => b.classList.toggle('ativa', b.dataset.base === qual));
  }
  const TrocaBase = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const d = L.DomUtil.create('div', 'troca-base');
      d.setAttribute('role', 'group'); d.setAttribute('aria-label', 'Tipo de mapa');
      d.innerHTML = '<button type="button" data-base="mapa" class="ativa">Mapa</button><button type="button" data-base="satelite">Satélite</button>';
      L.DomEvent.disableClickPropagation(d);
      d.addEventListener('click', (e) => { const b = e.target.closest('[data-base]'); if (b) trocarBase(b.dataset.base); });
      return d;
    },
  });
  new TrocaBase().addTo(mapa);
  (async () => {
    try {
      vetorial = await MapaBase.criarCamada();
      if (!vetorial) return;
      baseMapa = vetorial;
      if (mapa.hasLayer(ruas)) { vetorial.addTo(mapa); mapa.removeLayer(ruas); }
    } catch (err) { console.warn('Mapa vetorial indisponível; usando o OpenStreetMap.', err); }
  })();
  // ---- 4) Botão "Distrito": volta a mostrar o distrito inteiro
  const BotaoDistrito = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const b = L.DomUtil.create('button', 'botao-distrito');
      b.type = 'button'; b.title = 'Ver o distrito inteiro';
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="2.2"/></svg><span>Distrito</span>';
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', () => { vistaAntes = null; mapa.closePopup(); enquadrarDistrito(true); });
      return b;
    },
  });
  new BotaoDistrito().addTo(mapa);
  // Escala editável: mostra a distância da barra; clicando, dá para digitar uma distância (ex.: "750 m", "2,5 km")
  // e o mapa ajusta o zoom para que a barra represente exatamente esse valor.
  const Escala = L.Control.extend({
    options: { position: 'bottomright', largura: 120 },
    onAdd(m) {
      const d = L.DomUtil.create('div', 'escala-editavel');
      d.innerHTML = '<button type="button" class="esc-rotulo" title="Clique para digitar uma distância"></button><div class="esc-barra"></div>' +
        '<form class="esc-form" hidden><input type="text" inputmode="decimal" placeholder="ex.: 500 m ou 2 km" aria-label="Distância da escala"><button type="submit">OK</button></form>';
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      this._d = d; this._m = m; this._fixa = null;
      d.querySelector('.esc-rotulo').addEventListener('click', () => this._editar(true));
      d.querySelector('.esc-form').addEventListener('submit', (e) => { e.preventDefault(); this._aplicar(); });
      d.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Escape') this._editar(false); });
      d.querySelector('input').addEventListener('blur', () => setTimeout(() => this._editar(false), 150));
      m.on('zoomend moveend', () => this._atualizar()); this._atualizar();
      return d;
    },
    _mpp() {   // metros por pixel no centro do mapa
      const m = this._m, y = m.getSize().y / 2;
      return m.distance(m.containerPointToLatLng([0, y]), m.containerPointToLatLng([100, y])) / 100;
    },
    _texto: (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km` : `${Math.round(v)} m`),
    _atualizar() {
      const mpp = this._mpp(), max = this.options.largura;
      let v, w;
      if (this._fixa && Math.abs(this._fixa / mpp - max) < 3) { v = this._fixa; w = max; }   // distância digitada ainda vale
      else {
        this._fixa = null;
        const bruto = mpp * max, p = 10 ** Math.floor(Math.log10(bruto)), f = bruto / p;
        v = (f >= 5 ? 5 : f >= 3 ? 3 : f >= 2 ? 2 : 1) * p; w = v / mpp;
      }
      this._d.querySelector('.esc-barra').style.width = `${Math.round(w)}px`;
      this._d.querySelector('.esc-rotulo').textContent = this._texto(v);
    },
    _editar(sim) {
      const f = this._d.querySelector('.esc-form');
      f.hidden = !sim; this._d.querySelector('.esc-rotulo').hidden = sim;
      if (sim) { const i = f.querySelector('input'); i.value = ''; i.focus(); }
    },
    _aplicar() {
      const t = this._d.querySelector('input').value.trim().toLowerCase().replace(',', '.');
      const mt = t.match(/^([\d.]+)\s*(km|quil[oô]metros?|m|metros?)?$/);
      if (!mt || !(+mt[1] > 0)) { this._d.querySelector('input').value = ''; this._d.querySelector('input').placeholder = 'use ex.: 500 m ou 2 km'; return; }
      const metros = +mt[1] * (mt[2] && mt[2].startsWith('k') || (mt[2] || '').startsWith('qui') ? 1000 : (!mt[2] && +mt[1] < 50 ? 1000 : 1));
      const m = this._m, alvo = metros / this.options.largura, atual = this._mpp();
      let z = m.getZoom() + Math.log2(atual / alvo);
      z = Math.max(m.getMinZoom(), Math.min(m.getMaxZoom(), z));
      const snap = m.options.zoomSnap; m.options.zoomSnap = 0;
      this._fixa = metros; m.setZoom(z, { animate: false }); m.options.zoomSnap = snap;
      this._editar(false); this._atualizar();
    },
  });
  new Escala().addTo(mapa);

  // Botão "Imprimir": envia as congregações posicionadas para a tela de impressão (imprimir.html).
  const BotaoImprimir = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const b = L.DomUtil.create('button', 'botao-imprimir');
      b.type = 'button'; b.title = 'Imprimir ou salvar o mapa em PDF'; b.innerHTML = '🖨<span> Imprimir</span>';
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', () => {
        const c = mapa.getCenter();
        const dados = {
          centro: [c.lng, c.lat], total: congregacoes.length,
          areas: areas.map((a) => a.nome),
          congregacoes: posicionadas().map((x) => ({ nome: x.nome, area: x.area, setor: setorDe(x), sede: ehSedeVisual(x), num: x.sede_area ? numeroArea(x.area) : '', lat: x.lat, lng: x.lng })),
        };
        try { localStorage.setItem('impressao-mapa', JSON.stringify(dados)); } catch { avisar('Não foi possível preparar a impressão neste navegador.', 'erro'); return; }
        // No app instalado abre na mesma janela (com botão Voltar); no navegador, em outra aba.
        if (matchMedia('(display-mode: standalone)').matches) location.href = 'imprimir.html';
        else window.open('imprimir.html', '_blank');
      });
      return b;
    },
  });
  new BotaoImprimir().addTo(mapa);

  mapa.createPane('temas').style.zIndex = 350;   // mapas temáticos ficam abaixo dos limites e marcadores
  const camadas = {
    bairros: L.layerGroup().addTo(mapa),
    localidades: L.layerGroup().addTo(mapa),
    territorioSetor: L.layerGroup(),
    territorioArea: L.layerGroup(),
    ligacoes: L.layerGroup(),
    voronoi: L.layerGroup(),
    raios: L.layerGroup(),
    ibge: L.layerGroup(),
    rota: L.layerGroup().addTo(mapa),
    marcadores: L.layerGroup().addTo(mapa),
  };
  const zoomRotulos = () => {
    const z = mapa.getZoom();
    document.body.classList.toggle('sem-rotulos', z < 15);
    document.body.classList.toggle('sem-rotulos-sede', z < 14);
    document.body.classList.toggle('mapa-longe', z < 15);   // de longe, pinos viram bolinhas na cor do setor
  };
  mapa.on('zoomend', zoomRotulos); zoomRotulos();
  // Rótulos que esbarram em outro ficam escondidos. Prioridade: ficha aberta, sede, congregação, localidade, bairro.
  let tRotulos = 0;
  const agendarRotulos = () => { cancelAnimationFrame(tRotulos); tRotulos = requestAnimationFrame(arrumarRotulos); };
  function arrumarRotulos() {
    const caixas = [], pinos = [], longe = document.body.classList.contains('mapa-longe');
    $$('#mapa .marcador:not(.apagada)').forEach((m) => {
      const r = m.getBoundingClientRect(), d = m.classList.contains('sede') ? 10 : 6;
      pinos.push({ dono: m, ...(longe ? { left: r.left + r.width / 2 - d, right: r.left + r.width / 2 + d, top: r.bottom - d, bottom: r.bottom + d }
        : { left: r.left + 3, right: r.right - 3, top: r.top + 2, bottom: r.bottom - 4 }) });
    });
    const bateEm = (r, k) => r.left < k.right + 2 && r.right > k.left - 2 && r.top < k.bottom + 1 && r.bottom > k.top - 1;
    const cabe = (el) => {
      const r = el.getBoundingClientRect(); if (!r.width) return true;
      const dono = el.parentElement;
      const bate = caixas.some((k) => bateEm(r, k)) || pinos.some((k) => k.dono !== dono && bateEm(r, k));
      if (!bate) caixas.push(r);
      return !bate;
    };
    const peso = (el) => { const m = el.parentElement; return m.classList.contains('selecionada') ? 0 : m.classList.contains('sede') ? 1 : 2; };
    const rot = $$('#mapa .marcador:not(.apagada) .rotulo').filter((el) => getComputedStyle(el).display !== 'none');
    rot.sort((a, b) => peso(a) - peso(b)).forEach((el) => el.classList.toggle('rotulo-oculto', !cabe(el)));
    [...$$('#mapa .rotulo-localidade'), ...$$('#mapa .rotulo-bairro')].forEach((el) => el.classList.toggle('rotulo-oculto', !cabe(el)));
  }
  mapa.on('zoomend moveend', agendarRotulos);

  // ---------- Bairros e localidades ----------
  async function carregarGeografia() {
    // Limites oficiais dos bairros (IBGE, Censo 2022) com indicadores agregados dos setores censitários.
    bairros = await (await fetch('data/ibge_bairros.geojson')).json();
    try { uniaoBairros = turf.union(bairros); } catch { uniaoBairros = null; }
    const corDistrito = { DAICO: PALETA.ardosia, DABEN: PALETA.ardosia };
    const SEM_DEMARCACAO = new Set(['Pratinha', 'Parque Verde', 'Tenoné']);   // atendidos também por Assembleia coirmã
    L.geoJSON({ ...bairros, features: bairros.features.filter((f) => !SEM_DEMARCACAO.has(f.properties.nome)) }, {
      style: (f) => ({ color: corDistrito[f.properties.distrito_adm] || PALETA.ardosia, weight: 1.6, dashArray: '5 4', fillColor: PALETA.creme, fillOpacity: 0.2 }),
      onEachFeature: (f, l) => {
        const p = f.properties;
        l.bindTooltip(p.nome, { permanent: true, direction: 'center', className: 'rotulo-bairro' });
        l.on('click', (e) => {
          if (posicionando) return;
          const dentro = posicionadas().filter((c) => turf.booleanPointInPolygon(ponto(c), f));
          if (visitante) {
            L.popup({ maxWidth: 300 }).setLatLng(e.latlng).setContent(`<div class="popup"><h3>${esc(p.nome)}</h3>
              <p>${dentro.length ? `${dentro.length} ${dentro.length === 1 ? 'congregação' : 'congregações'}: ${dentro.map((c) => esc(c.nome)).join(', ')}` : 'Nenhuma congregação neste bairro.'}</p></div>`).openOn(mapa);
            return;
          }
          L.popup({ maxWidth: 320 }).setLatLng(e.latlng).setContent(`<div class="popup"><h3>${esc(p.nome)}</h3>
            <p class="dica">Distrito ${esc(p.distrito)} (${esc(p.distrito_adm)}) · ${num(p.area_km2, 2)} km²</p>
            <table class="mini-tabela">
              <tr><td>População (2022)</td><td class="n"><b>${num(p.pop)}</b></td></tr>
              <tr><td>Domicílios ocupados</td><td class="n">${num(p.domicilios)}</td></tr>
              <tr><td>Densidade</td><td class="n">${num(p.dens)} hab/km²</td></tr>
              <tr><td>Renda média do responsável</td><td class="n">${reais(p.renda_media)}</td></tr>
              <tr><td>Pop. em favelas e comunidades urbanas</td><td class="n">${num(p.pct_fcu, 1)}%</td></tr>
              <tr><td>Congregações no bairro</td><td class="n"><b>${dentro.length}</b></td></tr>
              ${dentro.length ? `<tr><td>Habitantes por congregação</td><td class="n">${num(p.pop / dentro.length)}</td></tr>` : ''}
            </table>
            ${dentro.length ? `<p>${dentro.map((c) => esc(c.nome)).join(', ')}</p>` : ''}
            ${p.comunidades ? `<p class="dica">Comunidades urbanas (IBGE): ${esc(p.comunidades)}</p>` : ''}</div>`).openOn(mapa);
        });
      },
    }).addTo(camadas.bairros);
    $('#lista-bairros').innerHTML = bairros.features.map((f) => f.properties.nome)
      .sort((a, b) => a.localeCompare(b, 'pt-BR')).map((n) => `<option value="${esc(n)}">`).join('');

    try { localidades = await (await fetch('data/localidades.json')).json(); } catch { localidades = []; }
    localidades.forEach((l) => {
      L.marker([l.lat, l.lng], { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="rotulo-localidade">◇ ${esc(l.nome)}</div>` }) })
        .bindPopup(`<div class="popup"><h3>${esc(l.nome)}</h3><p>${esc(l.tipo)} · bairro <b>${esc(l.bairro)}</b></p><p class="dica">${esc(l.nota)}</p></div>`)
        .addTo(camadas.localidades);
    });
    $('#lista-localidades').innerHTML = localidades.map((l) => `<option value="${esc(l.nome)}">`).join('');
  }
  function bairroDe(c) {
    if (!bairros || !temPos(c)) return '';
    const f = bairros.features.find((f) => turf.booleanPointInPolygon(ponto(c), f));
    return f ? f.properties.nome : 'Fora dos bairros mapeados';
  }

  // ---------- Marcadores ----------
  function desenharMarcadores() {
    camadas.marcadores.clearLayers(); marcadores.clear();
    const arrastar = $('#modo-edicao').checked;
    posicionadas().forEach((c) => {
      const apagada = apagadaNoFiltro(c);
      const tipo = ehSedeVisual(c) ? 'sede' : 'comum';
      const w = tipo === 'sede' ? 34 : 28, h = Math.round(w * 1.3);
      const st = setorDe(c), cor = COR_SETOR[st] || PALETA.teal, tinta = SETOR_CLARO.has(st) ? PALETA.carvao : '#fff';
      const icone = L.divIcon({
        className: '', iconSize: [w, h], iconAnchor: [w / 2, h], popupAnchor: [0, -h + 4],
        html: `<div class="marcador ${tipo}${apagada ? ' apagada' : ''}${selecionadaId === c.id ? ' selecionada' : ''}" style="--cor:${cor};--tinta:${tinta}" data-num="${tipo === 'sede' ? esc(numeroArea(c.area)) : ''}">${svgPino(tipo === 'sede', w, st, c.area)}<div class="rotulo">${esc(c.nome)}</div></div>`,
      });
      const m = L.marker([c.lat, c.lng], {
        icon: icone, draggable: arrastar && podeEditar(c), title: `${c.nome} – ${c.area}`,
        zIndexOffset: tipo === 'comum' ? 0 : 1000, opacity: 1,
      }).bindPopup(() => popupCongregacao(c), { minWidth: 280, maxWidth: 300, className: 'popup-ficha' });
      m._zBase = tipo === 'comum' ? 0 : 1000;
      if (selecionadaId === c.id) m.setZIndexOffset(3000);
      m.on('popupopen', () => selecionar(c.id));
      m.on('popupclose', () => { if (selecionadaId === c.id) selecionar(null); });
      m.on('dragend', async () => {
        const ll = m.getLatLng();
        await salvarCongregacao({ ...c, lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }, { recalcularBairro: true });
      });
      m.addTo(camadas.marcadores); marcadores.set(c.id, m);
    });
    agendarRotulos();
  }
  // ---- 4) congregação aberta fica marcada no mapa e na lista
  let selecionadaId = null;
  function selecionar(id) {
    if (selecionadaId && marcadores.get(selecionadaId)) { const m = marcadores.get(selecionadaId); m.setZIndexOffset(m._zBase || 0); }
    selecionadaId = id;
    $$('#mapa .marcador.selecionada, #lista li.selecionada').forEach((x) => x.classList.remove('selecionada'));
    if (id) {
      const m = marcadores.get(id);
      if (m) { m.setZIndexOffset(3000); m.getElement()?.querySelector('.marcador')?.classList.add('selecionada'); }
      $(`#lista li[data-id="${CSS.escape(id)}"]`)?.classList.add('selecionada');
    }
    agendarRotulos();
  }
  // Filtro de setor, "Sedes" e busca apagam no mapa o que não combina (sem redesenhar os marcadores).
  function apagadaNoFiltro(c) {
    const fs = /^\d$/.test(filtroAba) ? filtroAba : '', q = norm($('#busca').value);
    return (fs && String(setorDe(c)) !== fs) || (filtroAba === 'sedes' && !c.sede_area) || (!!q && !casaBusca(c, q));
  }
  function aplicarApagadas() {
    posicionadas().forEach((c) => marcadores.get(c.id)?.getElement()?.querySelector('.marcador')?.classList.toggle('apagada', apagadaNoFiltro(c)));
    agendarRotulos();
  }
  // Foto do supervisor: reduzida no próprio navegador (até 240 px, JPEG) e guardada na tabela de áreas.
  function escolherFoto(area, popup) {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return;
      try {
        const img = await createImageBitmap(f), lado = 240, k = Math.min(1, lado / Math.max(img.width, img.height));
        const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const dado = cv.toDataURL('image/jpeg', 0.82);
        await Dados.atualizarArea(area, { foto: dado });
        const a = areaDe(area); if (a) a.foto = dado;
        avisar('Foto atualizada.'); const src = popup._source; src.closePopup(); src.openPopup();
      } catch (err) { avisar(err.message || 'Não foi possível usar essa imagem.', 'erro'); }
    });
    inp.click();
  }
  // ----- Ficha da congregação (compacta, com abas) -----
  const iniciais = (n) => String(n || '?').replace(/^(Pr|Ev|Pb|Dirig)\.?\s+(Local\s+)?/i, '').split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  // "Pr. Fulano" e "Fulano" são a mesma pessoa: o supervisor não aparece de novo como dirigente.
  const semTitulo = (n) => norm(String(n || '').replace(/^(Pr|Ev|Pb|Dirig)\.?\s+(Local\s+)?/i, ''));
  function popupCongregacao(c) {
    const a = areaDe(c.area), sede = sedeDa(c.area), setor = setorDe(c), cor = COR_SETOR[setor] || PALETA.teal;
    const b = bairros?.features.find((f) => f.properties.nome === (c.bairro || bairroDe(c)))?.properties;
    const sup = a?.responsavel || (c.area === 'Manancial de Bênção' ? c.dirigente : '') || 'Supervisor da área';
    const foto = a?.foto ? `<img src="${esc(a.foto)}" alt="Foto de ${esc(sup)}">` : `<span>${esc(iniciais(sup))}</span>`;
    const podeFoto = ehAdmin() && a;
    // Situação do Relatório Espiritual da área (só admin, quando a conferência do ano já foi carregada)
    let relHtml = '';
    if (ehAdmin() && typeof rel !== 'undefined' && rel.carregadoAno === anoRef() && temConferencia()) {
      const devidos = mesesDevidos(c.area), ult = mesPadrao(rel.ano), st = statusRel(c.area, ult);
      const txt = { ok: '✓ entregue', atr: '✕ atrasado', prazo: '⏳ no prazo', inc: '! lançamento incompleto', fut: '·', nc: 'ainda não conferido' }[st];
      relHtml = `<p>${FX.relatorio}Relatório de ${MESES[ult - 1]}: <b>${txt}</b>${devidos.length && c.area !== 'Manancial de Bênção' ? ` · <span class="fx-alerta">deve ${devidos.length} ${devidos.length === 1 ? 'mês' : 'meses'}</span>` : ''}</p>`;
    }
    const daArea = congregacoes.filter((x) => x.area === c.area).length;
    const infl = ibge ? acesso().filter((x) => x.prox?.c.id === c.id) : [];
    const popInfl = infl.reduce((s, x) => s + x.pop, 0);
    const mem = c.membros, cgd = c.congregados, temNum = Number.isFinite(mem);
    const por1000 = (v, pop) => (pop ? (1000 * v) / pop : null);
    const congsBairro = b ? congregacoes.filter((x) => (x.bairro || bairroDe(x)) === b.nome) : [];
    const memBairro = congsBairro.reduce((s, x) => s + (x.membros || 0), 0), cgdBairro = congsBairro.reduce((s, x) => s + (x.congregados || 0), 0);
    const barra = (v, max, corB) => `<span class="fx-barra"><i style="width:${Math.min(100, (100 * v) / max)}%;background:${corB}"></i></span>`;
    return `<div class="ficha" style="--cor-setor:${cor}">
      <header class="fx-topo">
        <div class="fx-titulo"><h3>${esc(c.nome)}</h3>
          <div class="fx-chips">${setor ? `<span class="fx-chip">Setor ${setor}</span>` : ''}<span class="fx-chip">${esc(c.area)}</span><span class="fx-chip ${c.sede_area ? 'sede' : 'cong'}">${c.sede_area ? 'Sede' : 'Congregação'}</span></div></div>
      </header>
      <div class="fx-sup"><span class="fx-foto${podeFoto ? ' editavel' : ''}" ${podeFoto ? `data-foto-area="${esc(c.area)}" title="Trocar foto" role="button" tabindex="0"` : ''}>${foto}</span><div><small>${c.area === 'Manancial de Bênção' ? 'Dirigente' : 'Supervisor da área'}</small><b>${esc(sup)}</b></div></div>
      ${visitante ? '' : `<nav class="fx-abas" role="tablist">
        <button data-fx="info" class="on">Ficha</button><button data-fx="membros">Membros</button><button data-fx="analise">Análise</button>
      </nav>`}
      <section class="fx-painel" data-fx-painel="info">
        <p>${FX.pino}${esc(c.bairro || bairroDe(c))}${c.localidade ? ` · ${esc(c.localidade)}` : ''}</p>
        ${c.endereco ? `<p><span class="fx-ic">🏠</span>${esc(c.endereco)}</p>` : ''}
        ${c.dirigente && c.area !== 'Manancial de Bênção' && semTitulo(c.dirigente) !== semTitulo(sup) ? `<p>${FX.pessoa}Dirigente: ${esc(c.dirigente)}</p>` : ''}
        ${sede && sede.id !== c.id && temPos(sede) ? `<p>${FX.sede}Sede da área: ${esc(sede.nome)} · <b>${km(distM(c, sede))}</b></p>` : ''}
        ${relHtml}
        ${popInfl && !visitante ? `<p>${FX.grupo}Área de influência: <b>${num(popInfl)}</b> hab. <span class="fx-dica">(IBGE 2022)</span></p>` : ''}
        ${c.area !== 'Manancial de Bênção' ? `<p>${FX.igreja}${daArea} ${daArea === 1 ? 'congregação' : 'congregações'} na ${esc(c.area)}</p>` : ''}
      </section>
      ${visitante ? '' : `<section class="fx-painel" data-fx-painel="membros" hidden>
        ${temNum ? `<div class="fx-kpis"><div><b>${num(mem)}</b><small>membros</small></div><div><b>${num(cgd)}</b><small>congregados</small></div><div><b>${num(mem + cgd)}</b><small>total</small></div></div>
          <p class="fx-dica">Fonte: Selfmaster · último Relatório Espiritual lançado${c.membros_ref ? ` (${esc(c.membros_ref)})` : ''}</p>`
        : '<p class="fx-dica">Ainda sem números. Eles chegam com a próxima conferência do Selfmaster.</p>'}
      </section>
      <section class="fx-painel" data-fx-painel="analise" hidden>
        ${temNum && b ? `<p class="fx-sub">No bairro ${esc(b.nome)} (IBGE 2022 · ${num(b.pop)} hab.)</p>
          <div class="fx-linha"><span>Membros desta congregação</span><b>${num(por1000(mem, b.pop), 1)}</b><small>por mil hab.</small></div>${barra(por1000(mem, b.pop), 20, cor)}
          <div class="fx-linha"><span>Todas as nossas no bairro (${congsBairro.length})</span><b>${num(por1000(memBairro + cgdBairro, b.pop), 1)}</b><small>por mil hab.</small></div>${barra(por1000(memBairro + cgdBairro, b.pop), 20, PALETA.teal)}
          ${popInfl ? `<div class="fx-linha"><span>Área de influência (${num(popInfl)} hab.)</span><b>${num(por1000(mem + cgd, popInfl), 1)}</b><small>por mil hab.</small></div>${barra(por1000(mem + cgd, popInfl), 40, PALETA.ardosia)}` : ''}
          <p class="fx-dica">Renda média do responsável no bairro: ${reais(b.renda_media)} · ${num(b.pct_fcu, 0)}% em comunidades urbanas</p>`
        : '<p class="fx-dica">A análise aparece quando houver o número de membros e congregados.</p>'}
      </section>`}
      <footer class="fx-acoes">
        <a class="fx-btn" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}" target="_blank" rel="noopener">Como chegar</a>
        ${podeEditar(c) ? `<a class="fx-btn leve" href="#" data-editar="${esc(c.id)}">Editar</a>` : ''}
      </footer></div>`;
  }
  // Folga para a ficha não abrir embaixo do painel (à esquerda no computador, embaixo no celular) nem dos botões do topo.
  function folgaFicha(popup) {
    const pn = $('#painel'), aberto = !pn.classList.contains('oculto'), cel = innerWidth <= 760;
    const baixo = cel ? Math.max(0, $('#mapa').getBoundingClientRect().bottom - pn.getBoundingClientRect().top) : 0;
    popup.options.autoPanPaddingTopLeft = L.point((!cel && aberto ? pn.offsetWidth : 0) + 16, cel ? 68 : 16);
    popup.options.autoPanPaddingBottomRight = L.point(16, baixo + 16);
    popup._adjustPan();
  }
  mapa.on('popupclose', (e) => {
    if (trocandoFicha || !vistaAntes) return;
    if (!e.popup._source || !mapa.hasLayer(e.popup._source)) { vistaAntes = null; return; }   // marcador redesenhado (salvou)
    setTimeout(() => {
      if (mapa._popup && mapa._popup.isOpen()) return;   // abriu outra ficha: a vista de antes vale para quando ela fechar
      const v = vistaAntes; vistaAntes = null; if (!v) return;
      mapa.flyTo(v.centro, v.zoom, { duration: 0.6 });
      if (innerWidth <= 760 && v.painel) alturaPainel(v.painel);
    }, 0);
  });
  mapa.on('popupopen', () => document.body.classList.add('ficha-aberta'));
  mapa.on('popupclose', () => setTimeout(() => { if (!(mapa._popup && mapa._popup.isOpen())) document.body.classList.remove('ficha-aberta'); }, 0));
  mapa.on('popupopen', (e) => {
    folgaFicha(e.popup);
    const el = e.popup.getElement();
    el?.querySelectorAll('[data-fx]').forEach((bt) => bt.addEventListener('click', () => {
      if (!e.popup.isOpen()) return;   // ficha já fechando
      el.querySelectorAll('[data-fx]').forEach((x) => x.classList.toggle('on', x === bt));
      el.querySelectorAll('[data-fx-painel]').forEach((p) => { p.hidden = p.dataset.fxPainel !== bt.dataset.fx; });
      e.popup._updateLayout(); e.popup._updatePosition(); e.popup._adjustPan();
    }));
    const fotoEl = el?.querySelector('[data-foto-area]');
    if (fotoEl) fotoEl.addEventListener('click', () => escolherFoto(fotoEl.dataset.fotoArea, e.popup));
    const link = el?.querySelector('[data-editar]');
    if (link) link.addEventListener('click', (ev) => { ev.preventDefault(); abrirFormulario(congregacoes.find((c) => c.id === link.dataset.editar)); });
  });

  // ---------- Lista agrupada por área ----------
  function itemCongregacao(c, comBotao) {
    const pos = temPos(c);
    return `<li data-id="${esc(c.id)}" class="${pos ? '' : 'sem-posicao'}">
      ${miniPino(c)}
      <div class="info"><div class="nome">${esc(c.nome)}${c.sede_area ? ' <span class="etiqueta sede">Sede</span>' : ''}</div>
      <div class="meta">${pos ? esc(c.bairro || '') + (c.localidade ? ' · ' + esc(c.localidade) : '') : '<i>não posicionada</i>'}</div></div>
      ${comBotao && podeEditar(c) ? `<button data-acao="posicionar">${pos ? 'Mover' : 'Posicionar'}</button>` : ''}
      ${podeEditar(c) ? '<button data-acao="editar" class="icone" title="Editar">✎</button>' : ''}</li>`;
  }
  function grupos(lista, comBotao) {
    const porArea = new Map();
    lista.forEach((c) => { if (!porArea.has(c.area)) porArea.set(c.area, []); porArea.get(c.area).push(c); });
    return [...porArea.entries()].sort((a, b) => ordemArea(a[0]) - ordemArea(b[0])).map(([nome, cs]) => {
      const a = areaDe(nome) || {};
      cs.sort((x, y) => (y.sede_area - x.sede_area) || x.nome.localeCompare(y.nome, 'pt-BR'));
      const semSede = !ESPECIAIS.includes(nome) && !congregacoes.some((c) => c.area === nome && c.sede_area);
      return `<div class="grupo-area"><div class="cab-area">
          <b>${esc(rotuloArea(nome))}</b>${chipSetor(setorDaArea(nome)) || '<span>sem setor</span>'}
          ${semSede ? '<span class="etiqueta alerta" title="Defina a sede desta área">sem sede</span>' : ''}</div>
        ${a.responsavel ? `<div class="responsavel">${esc(a.responsavel)}</div>` : ''}
        <ul class="lista">${cs.map((c) => itemCongregacao(c, comBotao)).join('')}</ul></div>`;
    }).join('');
  }
  // ---------- Abas de setor + cartões de área ----------
  let filtroAba = '';                 // '' (todos) | '1'..'5' | 'sedes'
  const areasAbertas = new Set();     // cartões abertos (sobrevive aos redesenhos)
  function filtrar() {
    const q = norm($('#busca').value);
    const fs = /^\d$/.test(filtroAba) ? filtroAba : '', so = filtroAba === 'sedes';
    return congregacoes.filter((c) => (!fs || String(setorDe(c)) === fs) && (!so || c.sede_area) && (!q || casaBusca(c, q)));
  }
  const casaBusca = (c, q) => norm(`${c.nome} ${c.area} ${c.bairro} ${c.localidade} ${areaDe(c.area)?.responsavel} setor ${setorDe(c)}`).includes(q);
  function cartoesArea(lista) {
    const busca = !!$('#busca').value.trim(), soSedes = filtroAba === 'sedes';
    const porArea = new Map();
    lista.forEach((c) => { if (!porArea.has(c.area)) porArea.set(c.area, []); porArea.get(c.area).push(c); });
    return [...porArea.entries()].sort((a, b) => ordemArea(a[0]) - ordemArea(b[0])).map(([nome, cs]) => {
      const a = areaDe(nome) || {}, sede = sedeDa(nome), total = congregacoes.filter((c) => c.area === nome).length;
      cs.sort((x, y) => (y.sede_area - x.sede_area) || x.nome.localeCompare(y.nome, 'pt-BR'));
      const aberta = busca || soSedes || areasAbertas.has(nome);
      const semSede = !ESPECIAIS.includes(nome) && !sede;
      const fora = cs.filter((c) => !temPos(c)).length;
      return `<details class="cartao-area" data-area="${esc(nome)}" ${aberta ? 'open' : ''}>
        <summary>
          <span class="txt"><span class="l1"><b>${esc(nome)}</b>${chipSetor(setorDaArea(nome))}</span>
            <span class="meta">${total} cong.${sede ? ` · sede ${esc(sede.nome)}` : ''}${fora ? ` · ${fora} fora do mapa` : ''}</span></span>
          ${semSede ? '<span class="etiqueta alerta">sem sede</span>' : ''}<span class="seta" aria-hidden="true"></span></summary>
        <div class="conteudo">
          ${a.responsavel ? `<div class="responsavel">${esc(a.responsavel)}</div>` : ''}
          <ul class="lista">${cs.map((c) => itemCongregacao(c, !temPos(c))).join('')}</ul>
        </div></details>`;
    }).join('');
  }
  function desenharLista() {
    const itens = filtrar();
    const nAreas = areas.filter((a) => !ESPECIAIS.includes(a.nome)).length;
    const sedes = areas.filter((a) => !ESPECIAIS.includes(a.nome) && sedeDa(a.nome)).length;
    const noMapa = posicionadas().length, pct = congregacoes.length ? (100 * noMapa) / congregacoes.length : 0;
    $('#resumo').innerHTML = `<span><b>${noMapa}</b>/${congregacoes.length} no mapa</span>
      <span class="barra" title="${Math.round(pct)}% posicionadas"><i style="width:${Math.max(pct, 1.5)}%"></i></span>
      <span><b>${sedes}</b>/${nAreas} sedes</span>`;
    $('#lista').innerHTML = itens.length ? cartoesArea(itens) : '<p class="dica">Nenhuma congregação encontrada.</p>';
    if (selecionadaId) $(`#lista li[data-id="${CSS.escape(selecionadaId)}"]`)?.classList.add('selecionada');
  }
  $('#lista').addEventListener('toggle', (e) => {
    const d = e.target.closest?.('details[data-area]');
    if (!d || $('#busca').value.trim() || filtroAba === 'sedes') return;
    if (d.open) areasAbertas.add(d.dataset.area); else areasAbertas.delete(d.dataset.area);
  }, true);
  $$('#abas-setor button').forEach((b) => b.addEventListener('click', () => {
    filtroAba = b.dataset.filtro;
    $$('#abas-setor button').forEach((x) => { x.classList.toggle('ativa', x === b); x.setAttribute('aria-selected', String(x === b)); });
    desenharLista(); aplicarApagadas();
    const sel = posicionadas().filter((c) => filtrar().includes(c));
    if (sel.length && /^\d$/.test(filtroAba)) mapa.fitBounds(L.latLngBounds(sel.map((c) => [c.lat, c.lng])).pad(0.3), { maxZoom: 16, ...folgaPainel() });
  }));

  // Legenda dos ícones no canto do mapa
  const legendaMapa = L.control({ position: 'bottomleft' });
  legendaMapa.onAdd = () => {
    const d = L.DomUtil.create('div', 'legenda-mapa');
    let fechada = innerWidth <= 760;
    try { const g = localStorage.getItem('legenda-fechada'); if (g) fechada = g === '1'; } catch { /* ignora */ }
    d.classList.toggle('fechada', fechada);
    d.innerHTML = `<button type="button" class="leg-titulo" aria-expanded="${!fechada}">Legenda</button><div class="leg-corpo">` + [1, 2, 3, 4, 5].map((st) => `<span><i class="leg-setor" style="background:${COR_SETOR[st]}"></i>Setor ${st}</span>`).join('') +
      `<span>${svgPino(true, 17, 3, 'Área 7')} sede (nº da área)</span><span>${svgPino(false, 15, 3)} congregação</span></div>`;
    L.DomEvent.disableClickPropagation(d);
    d.querySelector('.leg-titulo').addEventListener('click', (e) => {
      const f = d.classList.toggle('fechada'); e.currentTarget.setAttribute('aria-expanded', String(!f));
      try { localStorage.setItem('legenda-fechada', f ? '1' : '0'); } catch { /* ignora */ }
    });
    return d;
  };
  legendaMapa.addTo(mapa);

  function preencherFiltros() {
    const opts = posicionadas().slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((c) => `<option value="${esc(c.id)}">${esc(c.nome)} (${esc(c.area)})</option>`).join('');
    ['#dist-a', '#dist-b'].forEach((s, i) => { const v = $(s).value; $(s).innerHTML = opts; $(s).value = v || $(s).options[i]?.value || ''; });
    $('#form-congregacao [name=area]').innerHTML = areas.map((a) => `<option>${esc(a.nome)}</option>`).join('');
  }
  // A ficha só abre quando o mapa termina de voar (aberta no meio do voo, ela ficava cortada no topo).
  let voo = 0, vistaAntes = null, trocandoFicha = false;
  function irPara(c) {
    if (!temPos(c)) return;
    if (!vistaAntes) vistaAntes = { centro: mapa.getCenter(), zoom: mapa.getZoom(), painel: $('#painel').dataset.altura || '' };
    if (innerWidth <= 760) painelRecolhido(true, false);
    trocandoFicha = true; mapa.closePopup(); trocandoFicha = false;
    const meu = ++voo;
    mapa.once('moveend', () => { if (meu === voo) marcadores.get(c.id)?.openPopup(); });
    mapa.flyTo([c.lat, c.lng], Math.max(mapa.getZoom(), 16));
  }
  function cliqueLista(e) {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const c = congregacoes.find((x) => x.id === li.dataset.id);
    const acao = e.target.closest('button')?.dataset.acao;
    if (acao === 'editar') abrirFormulario(c);
    else if (acao === 'posicionar') iniciarPosicionamento(c);
    else if (temPos(c)) irPara(c);
    else if (podeEditar(c)) iniciarPosicionamento(c);
  }
  $('#lista').addEventListener('click', cliqueLista);
  $('#pendentes').addEventListener('click', cliqueLista);
  const mqCel = matchMedia('(max-width: 760px)');
  let tEnquadraBusca;
  $('#busca').addEventListener('input', () => {
    desenharLista(); aplicarApagadas(); desenharSugestoes();
    clearTimeout(tEnquadraBusca);
    tEnquadraBusca = setTimeout(() => {
      const q = $('#busca').value.trim(), sel = q.length >= 2 ? filtrar().filter(temPos) : [];
      if (sel.length && sel.length < posicionadas().length) mapa.fitBounds(L.latLngBounds(sel.map((c) => [c.lat, c.lng])).pad(0.2), { maxZoom: 15, ...folgaPainel() });
    }, 500);
  });
  function desenharSugestoes() {
    const ul = $('#sugestoes'), q = $('#busca').value.trim();
    if (!mqCel.matches || !q || document.activeElement !== $('#busca')) { ul.hidden = true; return; }
    const itens = filtrar().filter(temPos).slice(0, 6);
    ul.innerHTML = itens.length ? itens.map((c) => `<li role="option" data-id="${esc(c.id)}">${miniPino(c)}<span><b>${esc(c.nome)}</b><small>${esc(c.area)}${c.bairro ? ` · ${esc(c.bairro)}` : ''}</small></span></li>`).join('')
      : '<li class="vazio">Nenhuma congregação encontrada.</li>';
    ul.hidden = false;
  }
  function escolherBusca(id) {
    const c = congregacoes.find((x) => x.id === id); if (!c) return;
    if (mqCel.matches) { $('#busca').value = ''; $('#busca').blur(); desenharLista(); aplicarApagadas(); }
    $('#sugestoes').hidden = true; irPara(c);
  }
  $('#sugestoes').addEventListener('pointerdown', (e) => e.preventDefault());   // não perde o foco antes do toque
  $('#sugestoes').addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) escolherBusca(li.dataset.id); });
  $('#busca').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const c = filtrar().find(temPos); if (c) { e.preventDefault(); escolherBusca(c.id); }
  });
  $('#busca').addEventListener('focus', () => { if (mqCel.matches) painelRecolhido(true, false); desenharSugestoes(); });
  $('#busca').addEventListener('blur', () => setTimeout(() => { $('#sugestoes').hidden = true; }, 150));
  // No celular a busca fica flutuando no topo do mapa; no computador, no painel.
  function posicionarBusca() {
    const b = $('#busca'), caixa = $('#busca-flutuante');
    if (mqCel.matches) { caixa.insertBefore(b, $('#sugestoes')); caixa.hidden = false; b.placeholder = 'Buscar congregação, área ou bairro'; }
    else { $('#aba-congregacoes').insertBefore(b, $('#abas-setor')); caixa.hidden = true; b.placeholder = 'Buscar congregação, área ou bairro…'; }
  }
  mqCel.addEventListener('change', posicionarBusca); posicionarBusca();

  // ---------- Formulário ----------
  let editando = null;
  function abrirFormulario(c) {
    editando = c;
    const f = $('#form-congregacao');
    $('#dlg-titulo').textContent = c?.id ? c.nome : 'Nova congregação';
    ['nome', 'area', 'bairro', 'localidade', 'dirigente', 'endereco', 'observacoes'].forEach((k) => { f[k].value = c?.[k] ?? ''; });
    f.sede_area.checked = !!c?.sede_area;
    f.nome.readOnly = !ehAdmin(); f.area.disabled = !ehAdmin();
    const pos = c && temPos(c), bNoMapa = pos ? bairroDe(c) : '';
    if (pos && !f.bairro.value) f.bairro.value = bNoMapa;
    $('#dlg-coords').textContent = pos ? `Está no mapa${bNoMapa ? `, bairro ${bNoMapa}` : ''}.` : 'Ainda não está no mapa.';
    $('#dlg-coords').title = pos ? `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}` : '';
    $('#dlg-posicionar').lastChild.textContent = pos ? 'Mover no mapa' : 'Posicionar no mapa';
    $('#dlg-msg').textContent = ''; $('#dlg-historico').innerHTML = '';
    $('#dlg-congregacao').showModal();
  }
  $('#dlg-cancelar').addEventListener('click', () => $('#dlg-congregacao').close());
  $('#form-congregacao').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const dados = { ...editando, nome: f.nome.value.trim(), area: f.area.value, bairro: f.bairro.value.trim(), localidade: f.localidade.value.trim(),
      dirigente: f.dirigente.value.trim(), endereco: f.endereco.value.trim(), observacoes: f.observacoes.value.trim() };
    // Ao virar sede, salva primeiro sem a marca e depois troca a sede da área (desmarca a anterior).
    const virouSede = f.sede_area.checked && !editando?.sede_area;
    dados.sede_area = f.sede_area.checked && !virouSede;
    const bt = $('#dlg-salvar');
    if (bt.disabled) return;   // clique duplo não cria a congregação duas vezes
    bt.disabled = true;
    try {
      const salva = await salvarCongregacao(dados);
      if (virouSede) { await Dados.definirSede(salva.id); await recarregar(); }
      $('#dlg-congregacao').close(); avisar('Congregação salva.');
    } catch (err) { $('#dlg-msg').className = 'msg erro'; $('#dlg-msg').textContent = err.message; }
    finally { bt.disabled = false; }
  });
  $('#dlg-posicionar').addEventListener('click', () => { $('#dlg-congregacao').close(); iniciarPosicionamento(editando); });
  $('#dlg-excluir').addEventListener('click', async () => {
    if (!editando?.id) return;
    let fichas = 0;
    try { fichas = Dados.membrosNaCongregacao ? await Dados.membrosNaCongregacao(editando.id) : 0; } catch { /* segue sem a contagem */ }
    const aviso = fichas ? `\n\n${fichas.toLocaleString('pt-BR')} ${fichas === 1 ? 'ficha de membro está' : 'fichas de membros estão'} nesta congregação. ${fichas === 1 ? 'Ela vai' : 'Elas vão'} para a Triagem (congregação não reconhecida), para ligar a outra congregação.` : '';
    if (!confirm(`Excluir a congregação "${editando.nome}"? Esta ação não pode ser desfeita.${aviso}`)) return;
    try { await Dados.remover(editando.id); congregacoes = congregacoes.filter((c) => c.id !== editando.id); $('#dlg-congregacao').close(); atualizarTudo(); avisar('Congregação excluída.'); }
    catch (err) { $('#dlg-msg').className = 'msg erro'; $('#dlg-msg').textContent = err.message; }
  });
  $('#dlg-historico-btn').addEventListener('click', async () => {
    try {
      const h = await Dados.historico(editando.id);
      $('#dlg-historico').innerHTML = h.length ? '<b>Histórico</b><ul>' + h.map((r) => {
        const mud = r.antes && r.depois ? Object.keys(r.depois).filter((k) => !['atualizado_em', 'atualizado_por'].includes(k) && JSON.stringify(r.antes[k]) !== JSON.stringify(r.depois[k])) : [];
        return `<li>${new Date(r.em).toLocaleString('pt-BR')} – ${esc(r.usuario_email || 'sistema')}: ${esc(r.acao)}${mud.length ? ' (' + mud.map(esc).join(', ') + ')' : ''}</li>`;
      }).join('') + '</ul>' : '<p class="dica">Sem alterações registradas.</p>';
    } catch (err) { $('#dlg-historico').textContent = err.message; }
  });

  async function salvarCongregacao(c, { recalcularBairro } = {}) {
    if (recalcularBairro || (temPos(c) && !c.bairro)) c.bairro = bairroDe(c);
    try {
      const salva = await Dados.salvar(c);
      const i = congregacoes.findIndex((x) => x.id === salva.id);
      if (i >= 0) congregacoes[i] = salva; else congregacoes.push(salva);
      atualizarTudo();
      return salva;
    } catch (err) { avisar(err.message, 'erro'); atualizarTudo(); throw err; }
  }

  // ---------- Posicionar ----------
  function iniciarPosicionamento(c) {
    if (!podeEditar(c)) return;
    posicionando = c; vistaAntes = null; mapa.closePopup();
    $('#instrucao').innerHTML = `Clique no mapa para posicionar: <b>${esc(c.nome)}</b> (${esc(c.area)}) <button id="cancelar-pos">Cancelar</button>`;
    $('#instrucao').hidden = false; mapa.getContainer().style.cursor = 'crosshair';
    mapa.getContainer().classList.add('posicionando');
    $('#cancelar-pos').onclick = pararPosicionamento;
    if (innerWidth <= 760) $('#painel').classList.add('oculto');
  }
  function pararPosicionamento() {
    posicionando = null; $('#instrucao').hidden = true;
    mapa.getContainer().style.cursor = ''; mapa.getContainer().classList.remove('posicionando');
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pararPosicionamento(); });
  mapa.on('click', async (e) => {
    if (!posicionando) return;
    const c = posicionando; pararPosicionamento();
    // Validação geográfica: ponto fora de todos os bairros mapeados costuma ser erro (rio, ilha, outro município).
    if (bairroDe({ lat: e.latlng.lat, lng: e.latlng.lng }) === 'Fora dos bairros mapeados' &&
        !confirm(`O ponto escolhido para "${c.nome}" está fora dos bairros mapeados (pode ser no rio ou em outro município). Confirmar mesmo assim?`)) return;
    try {
      await salvarCongregacao({ ...c, lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }, { recalcularBairro: true });
      const b = bairroDe({ lat: e.latlng.lat, lng: e.latlng.lng });
      avisar(b === 'Fora dos bairros mapeados' ? `${c.nome} posicionada (fora dos bairros mapeados).` : `${c.nome} posicionada no bairro ${b}.`);
      marcadores.get(c.id)?.openPopup();
    } catch { /* aviso já exibido */ }
  });
  function desenharPendentes() {
    const so = $('#so-pendentes').checked;
    const lista = congregacoes.filter((c) => podeEditar(c) && (!so || !temPos(c)));
    const minhas = congregacoes.filter((c) => podeEditar(c));
    const feitas = minhas.filter(temPos).length;
    const pct = minhas.length ? Math.round((feitas / minhas.length) * 100) : 0;
    $('#progresso').innerHTML = `<div class="barra"><i style="width:${pct}%"></i></div>
      <b>${feitas}</b> de ${minhas.length} ${papel() === 'editor' ? `congregações da ${esc(perfil.area)}` : 'congregações'} posicionadas (${pct}%)`;
    $('#pendentes').innerHTML = lista.length ? grupos(lista, true) : '<p class="dica">🎉 Todas as congregações já estão no mapa.</p>';
  }
  $('#so-pendentes').addEventListener('change', desenharPendentes);
  $('#modo-edicao').addEventListener('change', desenharMarcadores);

  // Busca de ruas (Nominatim), limitada à Grande Belém.
  let tBusca, nBusca = 0;
  $('#busca-endereco').addEventListener('input', (e) => {
    clearTimeout(tBusca);
    const q = e.target.value.trim(); if (q.length < 4) { nBusca++; $('#resultado-endereco').innerHTML = ''; return; }
    const meu = ++nBusca;
    tBusca = setTimeout(async () => {
      const p = new URLSearchParams({ q: `${q}, Belém, Pará`, format: 'jsonv2', limit: 6, viewbox: '-48.56,-1.20,-48.36,-1.45', bounded: 1, 'accept-language': 'pt-BR' });
      try {
        const res = await (await fetch(`https://nominatim.openstreetmap.org/search?${p}`)).json();
        if (meu !== nBusca) return;
        $('#resultado-endereco').innerHTML = res.length ? res.map((r) => `<li data-lat="${r.lat}" data-lng="${r.lon}">${esc(r.display_name.split(', Belém')[0])}</li>`).join('') : '<li class="dica">Nada encontrado.</li>';
      } catch { if (meu === nBusca) $('#resultado-endereco').innerHTML = '<li class="dica">Busca indisponível no momento.</li>'; }
    }, 600);
  });
  $('#resultado-endereco').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-lat]'); if (!li) return;
    if (innerWidth <= 760) painelRecolhido(true, false);
    mapa.flyTo([+li.dataset.lat, +li.dataset.lng], 18);
  });

  // ================= ANÁLISES =================
  async function rotaOSRM(base, perfilRota, a, b) {
    const r = await fetch(`${base}/route/v1/${perfilRota}/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(); if (j.code !== 'Ok') throw new Error(j.code);
    return j.routes[0];
  }
  let nCalculo = 0;
  $('#btn-distancia').addEventListener('click', async () => {
    const a = congregacoes.find((c) => c.id === $('#dist-a').value), b = congregacoes.find((c) => c.id === $('#dist-b').value);
    const out = $('#resultado-distancia');
    if (!a || !b || a === b) { out.textContent = 'Escolha duas congregações diferentes.'; return; }
    camadas.rota.clearLayers();
    const meu = ++nCalculo;
    const reta = distM(a, b);
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#475569', dashArray: '6 6', weight: 2 }).addTo(camadas.rota);
    out.innerHTML = `<p>Linha reta: <span class="num">${km(reta)}</span></p><p class="dica">Calculando rotas pelas ruas…</p>`;
    mapa.fitBounds(L.latLngBounds([[a.lat, a.lng], [b.lat, b.lng]]).pad(0.4));
    const [carro, pe] = await Promise.allSettled([
      rotaOSRM('https://router.project-osrm.org', 'driving', a, b),
      rotaOSRM('https://routing.openstreetmap.de/routed-foot', 'foot', a, b),
    ]);
    if (meu !== nCalculo) return;   // outro cálculo (ou Limpar) veio depois
    let html = `<p>Linha reta: <span class="num">${km(reta)}</span></p>`;
    if (carro.status === 'fulfilled') {
      L.geoJSON(carro.value.geometry, { style: { color: '#0b6e4f', weight: 5, opacity: 0.8 } }).addTo(camadas.rota);
      html += `<p>🚗 De carro: <b>${km(carro.value.distance)}</b> · ~${min(carro.value.duration)}</p>`;
    }
    if (pe.status === 'fulfilled') {
      L.geoJSON(pe.value.geometry, { style: { color: '#2563eb', weight: 4, opacity: 0.7, dashArray: '2 6' } }).addTo(camadas.rota);
      html += `<p>🚶 A pé: <b>${km(pe.value.distance)}</b> · ~${min(pe.value.duration)}</p>`;
    }
    if (carro.status === 'rejected' && pe.status === 'rejected') html += '<p class="dica">Não foi possível calcular a rota pelas ruas agora (serviço de rotas indisponível).</p>';
    else if (carro.status === 'fulfilled') html += `<p class="dica">Índice de sinuosidade: ${(carro.value.distance / reta).toFixed(2).replace('.', ',')} (quanto maior, mais as ruas obrigam a contornar).</p>`;
    out.innerHTML = html;
  });
  $('#btn-limpar-rota').addEventListener('click', () => { nCalculo++; camadas.rota.clearLayers(); $('#resultado-distancia').innerHTML = ''; });

  // Relatório das sedes: distância até a sede da área e congregações mais próximas da sede de outra área.
  $('#btn-sedes').addEventListener('click', () => {
    const sedes = congregacoes.filter((c) => c.sede_area && temPos(c) && !ehEspecial(c));
    const linhas = areas.filter((a) => !ESPECIAIS.includes(a.nome)).map((a) => {
      const sede = sedeDa(a.nome);
      const membros = congregacoes.filter((c) => c.area === a.nome && !c.sede_area && temPos(c));
      if (!sede || !temPos(sede)) return `<tr><td>${esc(a.nome)}</td><td colspan="3" class="dica">${sede ? 'sede não posicionada' : 'sem sede definida'}</td></tr>`;
      const ds = membros.map((c) => {
        const d = distM(c, sede);
        const outra = sedes.filter((s) => s.area !== a.nome).map((s) => ({ s, d: distM(c, s) })).sort((x, y) => x.d - y.d)[0];
        return { c, d, outra: outra && outra.d < d ? outra : null };
      });
      const media = ds.length ? ds.reduce((s, x) => s + x.d, 0) / ds.length : 0;
      const max = ds.length ? Math.max(...ds.map((x) => x.d)) : 0;
      const alertas = ds.filter((x) => x.outra).map((x) => `<div class="alerta-linha">${esc(x.c.nome)}: ${km(x.d)} da sede, mas ${km(x.outra.d)} da sede da ${esc(x.outra.s.area)} (${esc(x.outra.s.nome)})</div>`).join('');
      return `<tr><td><b>${esc(a.nome)}</b><br><span class="dica">Setor ${a.setor} · sede ${esc(sede.nome)}</span>${alertas}</td>
        <td class="n">${ds.length}</td><td class="n">${ds.length ? km(media) : '–'}</td><td class="n">${ds.length ? km(max) : '–'}</td></tr>`;
    });
    $('#tabela-sedes').innerHTML = `<table><thead><tr><th>Área</th><th class="n">Cong.</th><th class="n">Média</th><th class="n">Máx.</th></tr></thead><tbody>${linhas.join('')}</tbody></table>`;
  });

  $('#btn-vizinhos').addEventListener('click', () => {
    const ps = posicionadas();
    if (ps.length < 2) { $('#tabela-vizinhos').innerHTML = '<p class="dica">Posicione ao menos duas congregações.</p>'; return; }
    const linhas = ps.map((c) => {
      let melhor = null;
      ps.forEach((o) => { if (o !== c) { const d = distM(c, o); if (!melhor || d < melhor.d) melhor = { o, d }; } });
      return { c, ...melhor };
    }).sort((a, b) => a.d - b.d);
    const media = linhas.reduce((s, l) => s + l.d, 0) / linhas.length;
    $('#tabela-vizinhos').innerHTML = `<p class="dica">Distância média até a vizinha mais próxima: <b>${km(media)}</b></p>
      <table><thead><tr><th>Congregação</th><th>Mais próxima</th><th class="n">Dist.</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr class="${l.d < PERTO_M ? 'perto' : l.d > ISOLADA_M ? 'isolada' : ''}" data-id="${esc(l.c.id)}"><td>${esc(l.c.nome)}<br><span class="dica">${esc(l.c.area)}</span></td><td>${esc(l.o.nome)}<br><span class="dica">${esc(l.o.area)}</span></td><td class="n">${km(l.d)}</td></tr>`).join('')}
      </tbody></table>`;
  });
  ['#tabela-vizinhos'].forEach((s) => $(s).addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]'); if (tr) irPara(congregacoes.find((x) => x.id === tr.dataset.id));
  }));

  // Território: envoltória convexa das congregações do grupo, com folga de 150 m (1 ou 2 pontos viram círculo/corredor).
  function territorio(lista) {
    const pts = turf.featureCollection(lista.map(ponto));
    let g = lista.length >= 3 ? turf.convex(pts) : lista.length === 2 ? turf.lineString(lista.map((c) => [c.lng, c.lat])) : pts.features[0];
    if (!g) g = turf.lineString(lista.map((c) => [c.lng, c.lat]));   // pontos colineares
    return turf.buffer(g, 0.15, { units: 'kilometers' });
  }
  function desenharTerritorios(camada, chave, cor, rotulo) {
    camada.clearLayers();
    const porGrupo = new Map();
    posicionadas().forEach((c) => { const k = chave(c); if (k == null) return; if (!porGrupo.has(k)) porGrupo.set(k, []); porGrupo.get(k).push(c); });
    porGrupo.forEach((lista, k) => {
      const t = territorio(lista);
      const kmq = (turf.area(t) / 1e6).toFixed(2).replace('.', ',');
      L.geoJSON(t, { style: { color: cor(k, lista), weight: 2, fillColor: cor(k, lista), fillOpacity: 0.15 } })
        .bindTooltip(`<b>${esc(rotulo(k))}</b><br>${lista.length} congregação(ões) · ~${kmq} km²`, { sticky: true })
        .addTo(camada);
    });
  }
  const desenharTerritorioSetor = () => desenharTerritorios(camadas.territorioSetor, (c) => setorDe(c), (s) => COR_SETOR[s], (s) => `Setor ${s}`);
  const desenharTerritorioArea = () => desenharTerritorios(camadas.territorioArea, (c) => (ehEspecial(c) ? null : c.area),
    (a, l) => COR_SETOR[setorDe(l[0])] || COR_SEM_SETOR, (a) => `${a} (Setor ${areaDe(a)?.setor})`);
  function desenharLigacoes() {
    camadas.ligacoes.clearLayers();
    posicionadas().filter((c) => !c.sede_area).forEach((c) => {
      const s = sedeDa(c.area); if (!s || !temPos(s)) return;
      L.polyline([[s.lat, s.lng], [c.lat, c.lng]], { color: corDe(c), weight: 2, opacity: 0.8, dashArray: '4 4' })
        .bindTooltip(`${esc(c.nome)} → sede ${esc(s.nome)}: ${km(distM(c, s))}`, { sticky: true }).addTo(camadas.ligacoes);
    });
  }
  function desenharVoronoi() {
    camadas.voronoi.clearLayers();
    const ps = posicionadas(); if (ps.length < 2) return;
    const pts = turf.featureCollection(ps.map(ponto));
    const caixa = uniaoBairros ? turf.bbox(turf.buffer(uniaoBairros, 1, { units: 'kilometers' })) : turf.bbox(turf.buffer(pts, 2, { units: 'kilometers' }));
    turf.voronoi(pts, { bbox: caixa }).features.forEach((cel, i) => {
      if (!cel) return;
      const c = ps[i];
      let g = cel;
      if (uniaoBairros) { try { g = turf.intersect(turf.featureCollection([cel, uniaoBairros])) || cel; } catch { /* mantém */ } }
      L.geoJSON(g, { style: { color: corDe(c), weight: 1.5, fillColor: corDe(c), fillOpacity: 0.18 } })
        .bindTooltip(`<b>${esc(c.nome)}</b> (${esc(c.area)})<br>Área de influência: ${(turf.area(g) / 1e6).toFixed(2).replace('.', ',')} km²`, { sticky: true })
        .addTo(camadas.voronoi);
    });
  }
  function desenharRaios() {
    camadas.raios.clearLayers();
    const r = +$('#raio').value;
    posicionadas().forEach((c) => L.circle([c.lat, c.lng], { radius: r, color: corDe(c), weight: 1, fillOpacity: 0.08, interactive: false }).addTo(camadas.raios));
  }
  // ================= ESTUDO IBGE (Censo 2022) =================
  // Escalas de um só tom (claro = pouco, escuro = muito). Azul para densidade/distância, laranja para renda.
  const AZUL = ['#cde2fb', '#86b6ef', '#3987e5', '#1c5cab', '#0d366b'];
  const LARANJA = ['#fde3d4', '#f7b08f', '#eb6834', '#b8461b', '#7a2a0c'];
  const COR_FCU = '#6250d6';
  let ibge = null;          // { setores, centros: [{ lat, lng, pop, f }] }
  let cacheAcesso = null;   // congregação mais próxima de cada setor (recalcula quando o mapa muda)
  let carregandoIBGE = null;   // um só download, mesmo com vários pedidos ao mesmo tempo
  async function carregarIBGE() {
    if (ibge) return ibge;
    if (!carregandoIBGE) carregandoIBGE = (async () => {
      const r = await fetch('data/ibge_setores.geojson');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const setores = await r.json();
      ibge = { setores, centros: setores.features.map((f) => {
        const [lng, lat] = turf.pointOnFeature(f).geometry.coordinates;
        return { lat, lng, pop: f.properties.pop, f };
      }) };
      return ibge;
    })().finally(() => { carregandoIBGE = null; });
    return carregandoIBGE;
  }
  const SEM_IBGE = '<p class="dica">Não foi possível carregar os dados do IBGE agora. Verifique a internet e tente de novo.</p>';
  function acesso() {
    if (cacheAcesso) return cacheAcesso;
    const ps = posicionadas();
    cacheAcesso = ibge.centros.map((s) => {
      let prox = null;
      for (const c of ps) { const d = turf.distance([s.lng, s.lat], [c.lng, c.lat]) * 1000; if (!prox || d < prox.d) prox = { c, d }; }
      return { ...s, prox };
    });
    return cacheAcesso;
  }
  // Quebras por quantis (5 classes), arredondadas para leitura.
  function quebras(valores, n = 5) {
    const v = valores.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
    const arred = (x) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(x) || 1)) - 1); return Math.round(x / m) * m; };
    return [...new Set(Array.from({ length: n - 1 }, (_, i) => arred(v[Math.floor(((i + 1) * v.length) / n)])))];
  }
  const classe = (v, qs) => { let i = 0; while (i < qs.length && v > qs[i]) i++; return i; };
  function legendaFaixas(titulo, cores, qs, fmt) {
    const rot = cores.slice(0, qs.length + 1).map((_, i) => i === 0 ? `até ${fmt(qs[0])}` : i === qs.length ? `mais de ${fmt(qs[i - 1])}` : `${fmt(qs[i - 1])} – ${fmt(qs[i])}`);
    return `<b>${titulo}</b>` + rot.map((r, i) => `<div><i style="background:${cores[i]}"></i>${r}</div>`).join('');
  }
  let nTema = 0;
  async function desenharTemaIBGE() {
    camadas.ibge.clearLayers();
    const meu = ++nTema;
    const tema = $('#tema-ibge').value, leg = $('#legenda-ibge');
    if (!tema) { leg.innerHTML = ''; mostrarLegendaTema(''); mapa.removeLayer(camadas.ibge); return; }
    try { await carregarIBGE(); } catch { if (meu === nTema) leg.innerHTML = SEM_IBGE; return; }
    if (meu !== nTema) return;   // o tema foi trocado enquanto os setores carregavam
    const props = ibge.setores.features.map((f) => f.properties);
    let cor, legenda;
    if (tema === 'densidade') {
      const qs = quebras(props.map((p) => p.dens));
      cor = (p) => AZUL[classe(p.dens, qs)];
      legenda = legendaFaixas('Densidade (hab/km²)', AZUL, qs, (x) => num(x));
    } else if (tema === 'renda') {
      const qs = quebras(props.map((p) => p.renda_media));
      cor = (p) => (p.renda_media == null ? null : LARANJA[classe(p.renda_media, qs)]);
      legenda = legendaFaixas('Renda média do responsável', LARANJA, qs, (x) => reais(x)) + '<div><i class="sem-dado"></i>sem dado (sigilo ou sem moradores)</div>';
    } else if (tema === 'fcu') {
      cor = (p) => (p.fcu ? COR_FCU : null);
      const pop = props.filter((p) => p.fcu).reduce((s, p) => s + p.pop, 0), tot = props.reduce((s, p) => s + p.pop, 0);
      legenda = `<b>Favelas e comunidades urbanas (IBGE)</b><div><i style="background:${COR_FCU}"></i>setor em favela ou comunidade urbana: ${num(pop)} hab. (${num((100 * pop) / tot, 1)}%)</div>`;
    } else {
      if (!posicionadas().length) { leg.innerHTML = '<p class="dica">Posicione congregações no mapa para ver este tema.</p>'; mostrarLegendaTema(''); return; }
      const qs = [500, 1000, 1500, 2500];
      const dist = new Map(acesso().map((s) => [s.f, s.prox?.d]));
      cor = (p, f) => AZUL[classe(dist.get(f), qs)];
      legenda = legendaFaixas('Distância até a congregação mais próxima', AZUL, qs, (x) => km(x));
    }
    const dist = posicionadas().length ? new Map(acesso().map((s) => [s.f, s.prox])) : new Map();
    L.geoJSON(ibge.setores, {
      pane: 'temas',
      style: (f) => { const c = cor(f.properties, f); return { color: '#ffffff', weight: 0.6, fillColor: c || '#9ca3af', fillOpacity: c ? 0.7 : (tema === 'fcu' ? 0 : 0.25) }; },
      onEachFeature: (f, l) => {
        const p = f.properties, prox = dist.get(f);
        l.bindTooltip(`<b>Setor ${esc(p.cod)}</b> · ${esc(p.bairro)}<br>${num(p.pop)} hab. · ${num(p.domicilios)} domicílios<br>
          Densidade: ${num(p.dens)} hab/km²<br>Renda média do responsável: ${reais(p.renda_media)}
          ${p.fcu ? `<br>Comunidade urbana: <b>${esc(p.fcu)}</b>` : ''}
          ${prox ? `<br>Mais próxima: ${esc(prox.c.nome)} (${km(prox.d)})` : ''}`, { sticky: true });
      },
    }).addTo(camadas.ibge);
    camadas.ibge.addTo(mapa);
    leg.innerHTML = legenda; mostrarLegendaTema(legenda);
    if (mapa.getZoom() > 14) enquadrarDistrito(true);
  }
  $('#tema-ibge').addEventListener('change', desenharTemaIBGE);

  $('#btn-estudo').addEventListener('click', async () => {
    const out = $('#estudo-ibge');
    try { await carregarIBGE(); } catch { out.innerHTML = SEM_IBGE; return; }
    const ps = posicionadas();
    if (!ps.length) { out.innerHTML = '<p class="dica">Posicione as congregações no mapa para gerar o estudo.</p>'; return; }
    const R = +$('#raio-acesso').value, ac = acesso();
    const total = ac.reduce((s, x) => s + x.pop, 0);
    const perto = ac.filter((x) => x.prox.d <= R).reduce((s, x) => s + x.pop, 0);
    // Por bairro
    const linhasBairro = bairros.features.map((f) => {
      const p = f.properties, sts = ac.filter((x) => x.f.properties.bairro === p.nome);
      const longe = sts.filter((x) => x.prox.d > R).reduce((s, x) => s + x.pop, 0);
      const n = ps.filter((c) => turf.booleanPointInPolygon(ponto(c), f)).length;
      return { p, n, longe, pctLonge: p.pop ? (100 * longe) / p.pop : 0 };
    }).sort((a, b) => b.longe - a.longe);
    // População na área de influência (setor → congregação mais próxima), somada por área eclesiástica e por setor da igreja
    const porCong = new Map(), porArea = new Map(), porSetor = new Map();
    ac.forEach((x) => {
      const c = x.prox.c;
      porCong.set(c.id, (porCong.get(c.id) || 0) + x.pop);
      porArea.set(c.area, (porArea.get(c.area) || 0) + x.pop);
      const st = setorDe(c) ?? '—'; porSetor.set(st, (porSetor.get(st) || 0) + x.pop);
    });
    const vazios = ac.filter((x) => x.prox.d > R).sort((a, b) => b.pop - a.pop).slice(0, 10);
    ultimoEstudo = { vazios };
    out.innerHTML = `
      <div class="tiles">
        <div class="tile"><span>População da região</span><b>${num(total)}</b></div>
        <div class="tile"><span>Hab. por congregação</span><b>${num(total / ps.length)}</b></div>
        <div class="tile"><span>A até ${km(R)} de uma congregação</span><b>${num((100 * perto) / total, 1)}%</b></div>
        <div class="tile"><span>Mais longe que ${km(R)}</span><b>${num(total - perto)}</b></div>
      </div>
      ${ps.length < congregacoes.length ? `<p class="aviso">Atenção: só ${ps.length} de ${congregacoes.length} congregações estão no mapa. O estudo fica completo quando todas forem posicionadas.</p>` : ''}
      <h4>Onde abrir novos trabalhos: setores mais populosos a mais de ${km(R)}</h4>
      <table><thead><tr><th>Setor censitário</th><th class="n">Hab.</th><th class="n">Dist.</th></tr></thead><tbody>
      ${vazios.map((x, i) => `<tr class="clicavel" data-vazio="${i}"><td>${esc(x.f.properties.bairro)}${x.f.properties.fcu ? `<br><span class="dica">${esc(x.f.properties.fcu)}</span>` : ''}</td><td class="n">${num(x.pop)}</td><td class="n">${km(x.prox.d)}</td></tr>`).join('') || '<tr><td colspan="3">Nenhum: toda a população está perto de uma congregação.</td></tr>'}
      </tbody></table>
      <h4>Por bairro</h4>
      <table><thead><tr><th>Bairro</th><th class="n">Pop.</th><th class="n">Cong.</th><th class="n">Hab./cong.</th><th class="n">Longe</th></tr></thead><tbody>
      ${linhasBairro.map((l) => `<tr><td>${esc(l.p.nome)}<br><span class="dica">renda ${reais(l.p.renda_media)} · ${num(l.p.pct_fcu, 0)}% em comunidades</span></td><td class="n">${num(l.p.pop)}</td><td class="n">${l.n}</td><td class="n">${l.n ? num(l.p.pop / l.n) : '–'}</td><td class="n">${num(l.pctLonge, 0)}%</td></tr>`).join('')}
      </tbody></table>
      <h4>Por setor da igreja: população na área de influência</h4>
      <table><thead><tr><th>Setor</th><th class="n">Cong.</th><th class="n">População</th><th class="n">Hab./cong.</th></tr></thead><tbody>
      ${[...porSetor.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([st, pop]) => { const n = ps.filter((c) => (setorDe(c) ?? '—') === st).length;
        return `<tr><td><span class="bola" style="background:${COR_SETOR[st] || COR_SEM_SETOR}"></span> ${st === '—' ? 'Sem setor' : `Setor ${st}`}</td><td class="n">${n}</td><td class="n">${num(pop)}</td><td class="n">${num(pop / n)}</td></tr>`; }).join('')}
      </tbody></table>
      <h4>Por área: população na área de influência</h4>
      <table><thead><tr><th>Área</th><th class="n">Cong.</th><th class="n">População</th><th class="n">Hab./cong.</th></tr></thead><tbody>
      ${[...porArea.entries()].sort((a, b) => ordemArea(a[0]) - ordemArea(b[0])).map(([a, pop]) => { const n = ps.filter((c) => c.area === a).length;
        return `<tr><td>${esc(a)}</td><td class="n">${n}</td><td class="n">${num(pop)}</td><td class="n">${num(pop / n)}</td></tr>`; }).join('')}
      </tbody></table>`;
    popInfluencia = porCong;
  });
  let ultimoEstudo = null, popInfluencia = null;
  $('#estudo-ibge').addEventListener('click', (e) => {
    const tr = e.target.closest('[data-vazio]'); if (!tr) return;
    const x = ultimoEstudo.vazios[+tr.dataset.vazio];
    nCalculo++; camadas.rota.clearLayers();
    L.geoJSON(x.f, { style: { color: '#d7303a', weight: 3, fillOpacity: 0.1 } }).addTo(camadas.rota);
    L.polyline([[x.lat, x.lng], [x.prox.c.lat, x.prox.c.lng]], { color: '#d7303a', dashArray: '6 6', weight: 2 })
      .bindTooltip(`${km(x.prox.d)} até ${esc(x.prox.c.nome)}`, { permanent: true }).addTo(camadas.rota);
    mapa.fitBounds(L.geoJSON(x.f).getBounds().extend([x.prox.c.lat, x.prox.c.lng]).pad(0.3));
  });

  const camadasEstudo = {
    '#cam-bairros': [camadas.bairros], '#cam-localidades': [camadas.localidades],
    '#cam-territorio-setor': [camadas.territorioSetor, desenharTerritorioSetor],
    '#cam-territorio-area': [camadas.territorioArea, desenharTerritorioArea],
    '#cam-ligacoes': [camadas.ligacoes, desenharLigacoes],
    '#cam-voronoi': [camadas.voronoi, desenharVoronoi],
    '#cam-raios': [camadas.raios, desenharRaios],
  };
  Object.entries(camadasEstudo).forEach(([chk, [camada, desenhar]]) => $(chk).addEventListener('change', (e) => {
    if (e.target.checked) { desenhar?.(); camada.addTo(mapa); if (desenhar && mapa.getZoom() > 14) enquadrarDistrito(true); } else mapa.removeLayer(camada);
  }));
  const legendaTema = L.control({ position: 'bottomleft' });
  legendaTema.onAdd = () => { const d = L.DomUtil.create('div', 'legenda-tema'); d.hidden = true; L.DomEvent.disableClickPropagation(d); return d; };
  legendaTema.addTo(mapa);
  function mostrarLegendaTema(html) { const d = legendaTema.getContainer(); d.innerHTML = html; d.hidden = !html; }
  $('#raio').addEventListener('input', (e) => {
    $('#raio-valor').textContent = `${(e.target.value / 1000).toFixed(e.target.value % 1000 ? 2 : 1).replace('.', ',')} km`;
    if ($('#cam-raios').checked) desenharRaios();
  });

  // ================= IMPORTAR / EXPORTAR =================
  function colunas(linha) {
    const m = {};
    Object.keys(linha).forEach((k) => {
      const n = norm(k);
      if (!m.nome && /^(nome|congrega)/.test(n)) m.nome = k;
      else if (!m.area && /^(area|grupo)/.test(n)) m.area = k;
      else if (!m.sede && /^sede/.test(n)) m.sede = k;
      else if (!m.dirigente && /(dirigente|lider|responsavel)/.test(n)) m.dirigente = k;
      else if (!m.endereco && /(endereco|rua|logradouro)/.test(n)) m.endereco = k;
      else if (!m.localidade && /(localidade|comunidade)/.test(n)) m.localidade = k;
      else if (!m.lat && /^lat/.test(n)) m.lat = k;
      else if (!m.lng && /^(lng|lon)/.test(n)) m.lng = k;
    });
    return m;
  }
  $('#arquivo').addEventListener('click', (e) => { e.target.value = ''; });
  $('#arquivo').addEventListener('change', async (e) => {
    const arq = e.target.files[0]; if (!arq) return;
    const out = $('#resultado-import');
    if (!/\.(xlsx|xls|csv)$/i.test(arq.name)) {
      out.innerHTML = `<p class="msg erro">O arquivo <b>${esc(arq.name)}</b> não é uma planilha. Escolha um arquivo <b>.xlsx</b>, <b>.xls</b> ou <b>.csv</b> (PDF e imagens não podem ser importados).</p>`;
      return;
    }
    try {
      const wb = XLSX.read(await arq.arrayBuffer());
      const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      if (!linhas.length) { out.textContent = 'A planilha está vazia.'; return; }
      const col = colunas(linhas[0]);
      if (!col.nome) { out.innerHTML = `Não encontrei a coluna com o nome da congregação. Colunas lidas: <b>${Object.keys(linhas[0]).map(esc).join(', ')}</b>`; return; }
      let areaAtual = '';
      const lista = [];
      linhas.forEach((l) => {
        const nome = String(l[col.nome]).trim(); if (!nome) return;
        if (col.area && String(l[col.area]).trim()) areaAtual = normalizarArea(l[col.area]);   // área só na 1ª linha do grupo
        const c = { nome, area: ESPECIAIS.find((s) => norm(s) === norm(nome)) || areaAtual };
        if (col.sede) c.sede_area = /^(s|sim|x|1|true|sede)$/i.test(norm(l[col.sede]));
        ['dirigente', 'endereco', 'localidade'].forEach((k) => { if (col[k] && String(l[col[k]]).trim()) c[k] = String(l[col[k]]).trim(); });
        const lat = parseFloat(String(l[col.lat] ?? '').replace(',', '.')), lng = parseFloat(String(l[col.lng] ?? '').replace(',', '.'));
        if (Number.isFinite(lat) && Number.isFinite(lng)) { c.lat = lat; c.lng = lng; c.bairro = bairroDe(c); }
        lista.push(c);
      });
      const rel = relatorioImportacao(lista);
      const invalidas = lista.filter((c) => !areaDe(c.area));
      if (invalidas.length) { out.innerHTML = rel + `<p class="msg erro">Corrija as áreas inválidas antes de importar (${invalidas.length} linha(s)).</p>`; return; }
      // Linhas que não batem com nenhuma congregação existente (mesma área e mesmo nome) viram congregações NOVAS: confirma antes.
      const chave = (c) => `${c.area}|${c.nome}`.toLowerCase();
      const existentes = new Set(congregacoes.map(chave));
      const novas = lista.filter((c) => !existentes.has(chave(c)));
      if (novas.length && !confirm(`${novas.length} linha(s) da planilha não correspondem a nenhuma congregação do mapa e serão INCLUÍDAS como novas:\n\n` +
          novas.slice(0, 15).map((c) => `• ${c.nome} (${c.area})`).join('\n') + (novas.length > 15 ? '\n…' : '') + '\n\nContinuar?')) {
        out.innerHTML = rel + '<p class="msg">Importação cancelada.</p>'; return;
      }
      out.innerHTML = rel + '<p class="dica">Importando…</p>';
      const r = await Dados.importar(lista);
      await recarregar();
      out.innerHTML = rel + `<p class="msg ok">${r.atualizadas} congregação(ões) atualizada(s)${r.incluidas ? `, ${r.incluidas} incluída(s)` : ''}.</p>
        <ul class="relatorio">
          <li>📍 ${r.posicionadas} posicionada(s) agora no mapa</li>
          <li>🔒 ${r.posicoesMantidas} já estavam no mapa e mantiveram a posição</li>
          ${r.enderecosMantidos ? `<li>🔒 ${r.enderecosMantidos} mantiveram o endereço já cadastrado</li>` : ''}
        </ul>`;
    } catch (err) { out.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; }
  });
  function relatorioImportacao(lista) {
    const g = new Set(lista.map((c) => c.area).filter(Boolean));
    const faltando = []; for (let i = 1; i <= N_AREAS; i++) if (!g.has(`Área ${i}`)) faltando.push(i);
    const invalidas = [...g].filter((a) => !areaDe(a));
    const semArea = lista.filter((c) => !c.area);
    const cont = {}; lista.forEach((c) => { const k = norm(c.nome); cont[k] = (cont[k] || 0) + 1; });
    const repetidas = Object.keys(cont).filter((k) => cont[k] > 1).map((k) => lista.find((c) => norm(c.nome) === k).nome);
    const ok = (v) => (v ? '✅' : '⚠️');
    const itens = [
      `${ok(lista.length === TOTAL_ESPERADO)} <b>${lista.length}</b> de ${TOTAL_ESPERADO} congregações`,
      `${ok(!faltando.length)} <b>${N_AREAS - faltando.length}</b> de ${N_AREAS} áreas${faltando.length ? ` – faltam: ${faltando.join(', ')}` : ''}`,
      ...ESPECIAIS.map((e) => `${ok(g.has(e))} ${e}`),
    ];
    if (invalidas.length) itens.push(`⚠️ Áreas não reconhecidas: ${invalidas.map(esc).join(', ')}`);
    if (semArea.length) itens.push(`⚠️ Sem área: ${semArea.map((c) => esc(c.nome)).join(', ')}`);
    if (repetidas.length) itens.push(`ℹ️ Nomes repetidos (ok se forem de áreas diferentes): ${repetidas.map(esc).join(', ')}`);
    return `<ul class="relatorio">${itens.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  }
  function baixar(nome, conteudo, tipo) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo })); a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const CAMPOS_EXPORT = ['nome', 'area', 'setor', 'sede_area', 'bairro', 'localidade', 'dirigente', 'endereco', 'lat', 'lng'];
  const paraExportar = () => congregacoes.slice().sort((a, b) => ordemArea(a.area) - ordemArea(b.area) || (b.sede_area - a.sede_area))
    .map((c) => ({ ...c, setor: setorDe(c) }));
  $('#btn-exportar-json').addEventListener('click', () => baixar('congregacoes.json',
    JSON.stringify(paraExportar().map((c) => Object.fromEntries(CAMPOS_EXPORT.map((k) => [k, c[k] ?? null]))), null, 2), 'application/json'));
  $('#btn-exportar-csv').addEventListener('click', () => {
    const csv = [CAMPOS_EXPORT.join(';'), ...paraExportar().map((c) => CAMPOS_EXPORT.map((k) => {
      let v = c[k] ?? ''; if (k === 'sede_area') v = v ? 'Sim' : '';
      if (typeof v === 'number') v = String(v).replace('.', ',');
      else if (/^[=+\-@\t\r]/.test(String(v))) v = `'${v}`;   // texto que o Excel executaria como fórmula
      return `"${String(v).replace(/"/g, '""')}"`;
    }).join(';'))].join('\n');
    baixar('congregacoes.csv', '﻿' + csv, 'text/csv');
  });
  $('#btn-apagar').addEventListener('click', () => {
    if (!confirm('Apagar tudo o que foi cadastrado neste navegador e recomeçar?')) return;
    Dados.apagarTudo?.(); location.reload();
  });

  // ================= USUÁRIOS (admin) =================
  async function desenharUsuarios() {
    if (!ehAdmin() || Dados.modo !== 'nuvem') return;
    const el = $('#lista-usuarios');
    try {
      const ps = await Dados.perfis();
      const pend = ps.filter((p) => p.papel === 'pendente').length;
      $('#adm-n-pend').textContent = pend || ''; $('#adm-n-pend').hidden = !pend;
      const optsArea = areas.map((a) => `<option>${esc(a.nome)}</option>`).join('');
      el.innerHTML = ps.sort((a, b) => (a.papel !== 'pendente') - (b.papel !== 'pendente')).map((p) => `
        <div class="usuario-item${p.papel === 'pendente' ? ' pendente' : ''}" data-id="${esc(p.id)}">
          <div><b>${esc(p.nome || '(sem nome)')}</b>${p.papel === 'pendente' ? ' <span class="usu-selo">Aguardando aprovação</span>' : ''}<br><span class="dica">${esc(p.email)}</span></div>
          <div class="linha2">
            <select data-campo="papel" aria-label="Papel de ${esc(p.nome || p.email)}" ${p.id === perfil.id ? 'disabled title="Você não pode mudar o próprio papel"' : ''}>
              ${Object.entries(PAPEIS).map(([v, t]) => `<option value="${v}" ${p.papel === v ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
            <select data-campo="area" aria-label="Área de ${esc(p.nome || p.email)}" ${p.papel === 'editor' ? '' : 'hidden'}><option value="">— área —</option>${optsArea}</select>
          </div></div>`).join('') || '<p class="dica">Nenhum usuário.</p>';
      ps.forEach((p) => { const s = el.querySelector(`[data-id="${CSS.escape(p.id)}"] [data-campo=area]`); if (s) s.value = p.area || ''; });
    } catch (err) { el.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; }
  }
  $('#lista-usuarios').addEventListener('change', async (e) => {
    const item = e.target.closest('[data-id]'); const campo = e.target.dataset.campo;
    if (!item || !campo) return;
    const valor = e.target.value || null;
    const nome = item.querySelector('b')?.textContent || 'este usuário';
    const eraAdmin = e.target.querySelector('option[selected]')?.value === 'admin';
    if (campo === 'papel' && (valor === 'admin' || eraAdmin)
        && !confirm(valor === 'admin' ? `Tornar ${nome} Admin? Admin vê e edita tudo, inclusive membros, e aprova usuários.` : `Tirar o papel de Admin de ${nome}?`)) {
      desenharUsuarios(); return;
    }
    if (campo === 'papel') item.querySelector('[data-campo=area]').hidden = valor !== 'editor';
    if (campo === 'papel' && valor === 'editor' && !item.querySelector('[data-campo=area]').value) { avisar('Escolha a área deste editor.'); return; }
    const campos = campo === 'area' ? { area: valor, papel: 'editor' } : { papel: valor, ...(valor === 'editor' ? { area: item.querySelector('[data-campo=area]').value } : {}) };
    try { await Dados.atualizarPerfil(item.dataset.id, campos); avisar('Usuário atualizado.'); desenharUsuarios(); }
    catch (err) { avisar(err.message, 'erro'); desenharUsuarios(); }   // volta a mostrar o que está gravado
  });

  // ================= ADMINISTRAÇÃO =================
  // Um lugar só para o que é do Admin: usuários, importações do Selfmaster e cadastro das congregações.
  async function abrirAdmin(aba) {
    if (!ehAdmin()) { location.hash = '#inicio'; return; }
    const nuvem = Dados.modo === 'nuvem';
    $$('#tela-admin [data-so-nuvem]').forEach((b) => { b.hidden = !nuvem; });
    if (!['usuarios', 'importar', 'congregacoes'].includes(aba) || (!nuvem && aba !== 'congregacoes')) {
      location.replace(`#admin/${nuvem ? 'usuarios' : 'congregacoes'}`); return;
    }
    mostrarTela('#tela-admin'); scrollTo(0, 0);
    $$('#tela-admin [data-adm]').forEach((b) => b.classList.toggle('ativa', b.dataset.adm === aba));
    $$('#tela-admin .adm-sec').forEach((sec) => { sec.hidden = sec.id !== `adm-${aba}`; });
    if (aba === 'usuarios') await desenharUsuarios();
    else if (aba === 'importar') {
      $('#adm-importar > .dica').hidden = !nuvem;
      if (nuvem) await Membros.desenharImportacoes($('#adm-membros'));
    }
  }
  $$('#tela-admin [data-adm]').forEach((b) => b.addEventListener('click', () => { location.hash = `#admin/${b.dataset.adm}`; }));
  $('#adm-btn-conferencia').addEventListener('click', () => $('#rel-btn-importar').click());
  $('#adm-exportar-csv').addEventListener('click', () => $('#btn-exportar-csv').click());
  $('#adm-exportar-json').addEventListener('click', () => $('#btn-exportar-json').click());
  { // move a importação de planilha (dica, arquivo e resultado) do mapa para cá, com os mesmos ouvintes
    const det = $('#det-importar-planilha'), alvo = $('#adm-planilha');
    [...det.children].filter((x) => x.tagName !== 'SUMMARY').forEach((x) => alvo.appendChild(x));
    det.remove();
    const arq = $('#arquivo'), rot = document.createElement('label');   // mesmo botão das outras importações
    rot.className = 'mb-arquivo'; arq.replaceWith(rot); rot.append(arq, Object.assign(document.createElement('span'), { textContent: 'Escolher planilha…' }));
  }

  // ================= GERAL =================
  $$('#abas-principais button').forEach((b) => b.addEventListener('click', () => {
    $$('#abas-principais button, .aba').forEach((x) => x.classList.remove('ativa'));
    b.classList.add('ativa'); $(`#aba-${b.dataset.aba}`).classList.add('ativa');
  }));
  // Recolher/abrir o painel lateral (computador: desliza para a esquerda; celular: desce). Lembra a escolha.
  function painelRecolhido(sim, salvar = true) {
    $('#painel').classList.toggle('oculto', sim);
    $('#painel').dataset.altura = sim ? 'baixo' : 'meio';
    $('#alternar-painel').setAttribute('aria-expanded', String(!sim));
    $('#alternar-painel').title = sim ? 'Mostrar painel' : 'Recolher painel';
    $('#alternar-painel').textContent = innerWidth <= 760 ? '☰' : (sim ? '›' : '‹');
    if (salvar && innerWidth > 760) { try { localStorage.setItem('painel-recolhido', sim ? '1' : '0'); } catch { /* ignora */ } }
  }
  $('#alternar-painel').addEventListener('click', () => painelRecolhido(!$('#painel').classList.contains('oculto')));
  try { if (innerWidth > 760 && localStorage.getItem('painel-recolhido') === '1') painelRecolhido(true, false); else painelRecolhido($('#painel').classList.contains('oculto'), false); } catch { /* ignora */ }

  // No celular, "oculto" é a altura baixa: fica à vista a alça, o título e as abas.
  function alturaPainel(a) {
    painelRecolhido(a === 'baixo', false);
    if (a === 'cheio') $('#painel').dataset.altura = 'cheio';
  }
  function medirEspia() {
    const pn = $('#painel'), ab = $('#abas-principais'), alvo = ab.offsetParent ? ab : $('#painel header');
    $('#app').style.setProperty('--espia', `${alvo.offsetTop + alvo.offsetHeight + 6}px`);
  }
  addEventListener('resize', medirEspia);
  {
    const pn = $('#painel'); let ini = null;
    const topos = () => {
      const app = $('#app').getBoundingClientRect(), esp = parseFloat(getComputedStyle(pn).getPropertyValue('--espia')) || 110;
      return { cheio: app.bottom - pn.offsetHeight, meio: app.bottom - app.height * 0.52, baixo: app.bottom - esp };
    };
    const ciclo = () => alturaPainel({ baixo: 'meio', meio: 'cheio', cheio: 'meio' }[pn.dataset.altura] || 'meio');
    pn.addEventListener('pointerdown', (e) => {
      if (!mqCel.matches || !e.target.closest('.alca, #painel header') || e.target.closest('a, button')) return;
      ini = { y: e.clientY, t: pn.getBoundingClientRect().top, tempo: Date.now(), moveu: false };
    });
    addEventListener('pointermove', (e) => {
      if (!ini) return;
      const dy = e.clientY - ini.y; if (Math.abs(dy) > 6) ini.moveu = true; if (!ini.moveu) return;
      const t = topos(), topo = Math.min(t.baixo, Math.max(t.cheio, ini.t + dy));
      pn.style.transition = 'none'; pn.style.transform = `translateY(${topo - t.cheio}px)`;
    });
    addEventListener('pointerup', (e) => {
      if (!ini) return;
      const i = ini; ini = null; pn.style.transition = ''; pn.style.transform = '';
      if (!i.moveu) { if (e.target.closest('.alca')) ciclo(); return; }
      const t = topos(), v = (e.clientY - i.y) / Math.max(1, Date.now() - i.tempo), alvo = i.t + (e.clientY - i.y) + v * 180;
      alturaPainel(Object.entries(t).sort((a, b) => Math.abs(a[1] - alvo) - Math.abs(b[1] - alvo))[0][0]);
    });
    $('#alca-painel').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ciclo(); } });
    $('#abas-principais').addEventListener('click', () => { if (mqCel.matches && pn.dataset.altura === 'baixo') alturaPainel('meio'); });
  }

  function atualizarTudo() {
    cacheAcesso = null;
    if ($('#tema-ibge').value === 'distancia') desenharTemaIBGE();
    preencherFiltros(); desenharMarcadores(); desenharLista(); desenharPendentes();
    Object.entries(camadasEstudo).forEach(([chk, [, desenhar]]) => { if ($(chk).checked) desenhar?.(); });
  }
  async function recarregar() {
    const d = await Dados.carregar();
    areas = d.areas; congregacoes = d.congregacoes;
    atualizarTudo();
  }

  let appAberto = false;

  // ================= MAPA PARA VISITANTES =================
  // index.html?v=<chave> abre só o mapa, sem login. Os dados vêm de mapa_visitante(chave), que devolve apenas
  // nome, área, setor, sede, bairro e posição — a segurança está no banco; aqui só se esconde o que não se aplica.
  let visitante = false;
  async function abrirVisitante(chave) {
    visitante = true; document.body.classList.add('visitante');
    document.title = 'Mapa das Congregações – AD Distrito Icoaraci';
    perfil = { papel: 'visitante', nome: 'Visitante' };
    aplicarPermissoes();
    if (Dados.modo !== 'nuvem') { mostrarTela('#tela-visita'); return; }
    let d;
    try { d = await Dados.mapaVisitante(chave); }
    catch (e) { mostrarTela('#tela-visita'); if (e.message !== 'LINK_INVALIDO') $('#visita-msg').textContent = e.message; return; }
    areas = d.areas; congregacoes = d.congregacoes;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (!bairros) await carregarGeografia();
    carregarIBGE().catch(() => {});
    atualizarTudo();
    abrirMapa('congregacoes');
    addEventListener('hashchange', () => { history.replaceState(null, '', location.pathname + location.search); abrirMapa('congregacoes'); });
  }

  // Botão "Compartilhar" (admin): cria e desativa links de visitante.
  const linkDe = (chave) => `${location.origin}${location.pathname}?v=${chave}`;
  async function desenharLinks() {
    const alvo = $('#links-lista'), msg = $('#link-msg');
    try {
      const ls = await Dados.mapaLinks();
      alvo.innerHTML = ls.length ? ls.map((l) => `<div class="link-item${l.desativado_em ? ' off' : ''}">
          <div class="link-txt"><b>${esc(l.nome)}</b><small>${l.desativado_em ? `desativado em ${new Date(l.desativado_em).toLocaleDateString('pt-BR')}`
            : `criado em ${new Date(l.criado_em).toLocaleDateString('pt-BR')} · ${l.acessos} ${l.acessos === 1 ? 'acesso' : 'acessos'}`}</small></div>
          ${l.desativado_em ? '' : `<button type="button" data-link-enviar="${esc(l.chave)}" data-nome="${esc(l.nome)}" class="primario">Enviar</button>
            <button type="button" data-link-copiar="${esc(l.chave)}">Copiar</button>
            <button type="button" data-link-desativar="${esc(l.chave)}" class="link-perigo">Desativar</button>`}</div>`).join('')
        : '<p class="dica">Nenhum link criado ainda.</p>';
    } catch (e) {
      alvo.innerHTML = '';
      msg.className = 'msg erro';
      msg.textContent = /mapa_links|schema cache|does not exist/i.test(e.message) ? 'Falta preparar o banco: rode supabase/mapa_visitante.sql no Supabase (uma vez só).' : e.message;
    }
  }
  $('#btn-compartilhar').addEventListener('click', () => { $('#link-msg').textContent = ''; $('#dlg-compartilhar').showModal(); desenharLinks(); });
  $('#link-fechar').addEventListener('click', () => $('#dlg-compartilhar').close());
  $('#link-criar').addEventListener('click', async () => {
    const nome = $('#link-nome').value.trim(), msg = $('#link-msg');
    if (!nome) { msg.className = 'msg erro'; msg.textContent = 'Escreva para quem é o link (ex.: Pastores do campo).'; $('#link-nome').focus(); return; }
    try { await Dados.mapaLinkCriar(nome); $('#link-nome').value = ''; msg.className = 'msg ok'; msg.textContent = 'Link criado. Toque em "Enviar" ou "Copiar".'; await desenharLinks(); }
    catch (e) { msg.className = 'msg erro'; msg.textContent = /mapa_links|schema cache|does not exist/i.test(e.message) ? 'Falta preparar o banco: rode supabase/mapa_visitante.sql no Supabase (uma vez só).' : e.message; }
  });
  $('#links-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const msg = $('#link-msg');
    if (b.dataset.linkCopiar) {
      try { await navigator.clipboard.writeText(linkDe(b.dataset.linkCopiar)); msg.className = 'msg ok'; msg.textContent = 'Link copiado.'; }
      catch { prompt('Copie o link:', linkDe(b.dataset.linkCopiar)); }
    } else if (b.dataset.linkEnviar) {
      const url = linkDe(b.dataset.linkEnviar), texto = 'Mapa das Congregações · Assembleia de Deus Distrito Icoaraci';
      if (navigator.share) { try { await navigator.share({ title: texto, text: texto, url }); } catch { /* cancelou */ } }
      else window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${url}`)}`, '_blank', 'noopener');
    } else if (b.dataset.linkDesativar) {
      if (!confirm('Desativar este link? Quem tiver o link não vai mais conseguir abrir o mapa.')) return;
      try { await Dados.mapaLinkDesativar(b.dataset.linkDesativar); msg.className = 'msg ok'; msg.textContent = 'Link desativado.'; await desenharLinks(); }
      catch (err) { msg.className = 'msg erro'; msg.textContent = err.message; }
    }
  });

  // ================= RELATÓRIO ESPIRITUAL =================
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const STATUS_VALIDOS = ['entregue', 'lancamento_incompleto', 'nao_lancado'];
  const SEM_COBRANCA = 'Manancial de Bênção';   // entrega sozinha: aparece, mas sem alerta nem ranking
  // Ano de referência do relatório: em janeiro ainda vale o ano anterior (o relatório de dezembro vence em 5 de janeiro).
  function anoRef() { const h = new Date(); return h.getMonth() === 0 ? h.getFullYear() - 1 : h.getFullYear(); }
  const rel = { ano: anoRef(), mes: null, mapa: new Map(), conferencia: null, carregadoAno: null, conferidos: new Set() };

  const fimDoMes = (ano, mes) => new Date(ano, mes, 1);                 // 1º dia do mês seguinte (mes 1–12)
  const prazoDe = (ano, mes) => new Date(ano, mes, 5, 23, 59, 59);       // dia 5 do mês seguinte, fim do dia
  const temConferencia = () => rel.mapa.size > 0 || !!rel.conferencia;
  // ok | inc | prazo | atr | fut | nc  (o site decide ⏳/🔴 pela data de hoje)
  // nc = mês que nenhuma conferência importada cobriu ainda: não dá para saber quem entregou, então não conta como atraso.
  function statusRel(area, mes, hoje = new Date()) {
    const r = rel.mapa.get(`${area}|${mes}`);
    if (r && r.status === 'entregue') return 'ok';
    if (r && r.status === 'lancamento_incompleto') return 'inc';
    if (hoje < fimDoMes(rel.ano, mes)) return 'fut';
    if (!r && !rel.conferidos.has(mes)) return 'nc';
    if (hoje <= prazoDe(rel.ano, mes)) return 'prazo';
    return 'atr';
  }
  const mesesDevidos = (area) => (area === SEM_COBRANCA ? [] : [...Array(12).keys()].map((i) => i + 1).filter((m) => statusRel(area, m) === 'atr'));
  function mesPadrao(ano) {
    const hoje = new Date();
    if (ano < hoje.getFullYear()) return 12;
    if (ano > hoje.getFullYear()) return 1;
    for (let m = 12; m >= 1; m--) if (hoje > prazoDe(ano, m)) return m;   // mais recente com prazo vencido
    return 1;
  }
  const responsavelDe = (area) => areaDe(area)?.responsavel || `Supervisor da ${area}`;

  async function carregarRelatorio(ano, forcar) {
    if (!ehAdmin()) return;
    if (!forcar && rel.carregadoAno === ano) return;
    const [linhas, conf] = await Promise.all([Dados.relatorios(ano), Dados.ultimaConferencia(ano)]);
    rel.ano = ano; rel.conferencia = conf; rel.carregadoAno = ano;
    rel.mapa = new Map(linhas.map((l) => [`${l.area}|${l.mes}`, l]));
    rel.conferidos = new Set([...linhas.map((l) => l.mes), ...(Array.isArray(conf?.meses) ? conf.meses.map(Number) : [])]);
  }
  function resumoRelatorio() {
    const cobraveis = areas.filter((a) => a.nome !== SEM_COBRANCA);
    const atrasadas = cobraveis.filter((a) => mesesDevidos(a.nome).length);
    let conferir = 0;
    areas.forEach((a) => { for (let m = 1; m <= 12; m++) if (statusRel(a.nome, m) === 'inc') conferir++; });
    const ult = mesPadrao(rel.ano), hoje = new Date();
    const semConferir = hoje > prazoDe(rel.ano, ult) && areas.every((a) => statusRel(a.nome, ult) === 'nc') ? ult : null;
    return { total: cobraveis.length, atrasadas: atrasadas.length, emDia: cobraveis.length - atrasadas.length, conferir, semConferir };
  }

  async function abrirRelatorio() {
    if (!ehAdmin()) { location.hash = '#inicio'; return; }
    mostrarTela('#tela-relatorio');
    const atual = new Date().getFullYear();
    const anos = []; for (let y = atual; y >= 2025; y--) anos.push(y);
    $('#rel-ano').innerHTML = anos.map((y) => `<option ${y === rel.ano ? 'selected' : ''}>${y}</option>`).join('');
    await carregarRelatorio(rel.ano);
    if (!rel.mes) rel.mes = mesPadrao(rel.ano);
    desenharRelatorio();
  }
  $('#rel-ano').addEventListener('change', async (e) => {
    rel.mes = mesPadrao(+e.target.value);
    await carregarRelatorio(+e.target.value, true); desenharRelatorio();
  });

  function desenharRelatorio() {
    const c = rel.conferencia;
    $('#rel-sub').innerHTML = c
      ? `Última conferência: <b>${new Date(c.gerado_em || c.importado_em).toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</b>${c.origem === 'selfmaster' ? ' (Selfmaster)' : ''} · prazo de entrega: dia 5 do mês seguinte`
      : 'Prazo de entrega: dia 5 do mês seguinte';
    const vazio = !temConferencia();
    $('#rel-vazio').hidden = !vazio; $('#rel-conteudo').hidden = vazio;
    if (vazio) {
      $('#rel-vazio').innerHTML = `<h2>Nenhuma conferência de ${rel.ano} ainda</h2><p>Importe o JSON da conferência no Selfmaster (botão acima) para ver quem entregou, quem está no prazo e quem está atrasado.</p>`;
      return;
    }
    // Faixa de meses
    const n = areas.length;
    $('#rel-meses').innerHTML = MES_ABREV.map((m, i) => {
      const mes = i + 1, st = areas.map((a) => statusRel(a.nome, mes));
      const ok = st.filter((s) => s === 'ok').length, atr = st.filter((s) => s === 'atr').length, fut = st.every((s) => s === 'fut'), nc = st.every((s) => s === 'nc');
      return `<button class="rel-mes ${mes === rel.mes ? 'on' : ''} ${fut || nc ? 'fut' : ''}" data-mes="${mes}" aria-pressed="${mes === rel.mes}">
        <b>${m}</b><small>${fut ? 'em curso' : nc ? 'a conferir' : `${ok}/${n}`}</small>
        <span class="rel-barra"><i style="width:${(ok / n) * 100}%;background:var(--st-ok)"></i><i style="width:${(atr / n) * 100}%;background:var(--terracota)"></i></span></button>`;
    }).join('');
    // Colunas do mês escolhido
    const mes = rel.mes;
    const porStatus = { atr: [], inc: [], prazo: [], ok: [], fut: [], nc: [] };
    const q = norm($('#rel-busca').value);
    const casa = (a) => !q || norm(`${a.nome} setor ${setorDaArea(a.nome) || ''} ${responsavelDe(a.nome)} ` +
      congregacoes.filter((c) => c.area === a.nome).map((c) => c.nome).join(' ')).includes(q);
    const visiveis = areas.filter(casa);
    if (!visiveis.length) { $('#rel-colunas').innerHTML = `<p class="rel-vazio-mes">Nenhuma área encontrada para “${esc($('#rel-busca').value)}”.</p>`; return; }
    visiveis.forEach((a) => porStatus[statusRel(a.nome, mes)].push(a));
    const ordenar = (xs) => xs.sort((x, y) => mesesDevidos(y.nome).length - mesesDevidos(x.nome).length || ordemArea(x.nome) - ordemArea(y.nome));
    if (porStatus.nc.length === visiveis.length) {
      $('#rel-colunas').innerHTML = `<p class="rel-vazio-mes">${MESES[mes - 1]} ainda não foi conferido. Importe a conferência do Selfmaster (botão <b>Importar conferência</b>, acima) para ver quem entregou e quem está atrasado.</p>`;
      return;
    }
    if (porStatus.fut.length === visiveis.length) {
      $('#rel-colunas').innerHTML = `<p class="rel-vazio-mes">${MESES[mes - 1]} ainda não terminou. Os relatórios vencem em <b>5 de ${MESES[mes % 12]}</b>.</p>`;
      return;
    }
    // Só as colunas que têm alguém (Atrasadas sempre aparece: "nenhuma atrasada" também é notícia).
    // Entregues vem fechada quando há muitas: o olho vai direto para quem deve.
    const colunas = [['atr', 'Atrasadas', 'var(--terracota)'], ['inc', 'Conferir lançamento', 'var(--mostarda)'],
                     ['prazo', 'No prazo', '#e0c67a'], ['ok', 'Entregues', 'var(--st-ok)']].filter(([k]) => k === 'atr' || porStatus[k].length);
    const okAberta = rel.okAberta || q || colunas.length === 1 || porStatus.ok.length <= 4;
    $('#rel-colunas').style.setProperty('--ncol', colunas.length);
    $('#rel-colunas').innerHTML = colunas.map(([k, titulo, cor]) => {
      const n = porStatus[k].length;
      const lista = n ? ordenar(porStatus[k]).map((a) => cartaoRel(a, k)).join('') : '<p class="rel-nada">Nenhuma área atrasada neste mês.</p>';
      return `<section class="rel-col" data-k="${k}">
      <h2><span class="rel-pt" style="background:${cor}"></span>${titulo}<span class="rel-q">${n}</span></h2>
      ${k === 'ok' && n ? `<details class="rel-ok"${okAberta ? ' open' : ''}><summary>${okAberta ? 'Esconder' : `Ver as ${n} áreas`}</summary>${lista}</details>` : lista}</section>`;
    }).join('');
  }
  $('#rel-colunas').addEventListener('toggle', (e) => {
    if (!e.target.matches?.('.rel-ok')) return;
    e.target.querySelector('summary').textContent = e.target.open ? 'Esconder' : `Ver as ${e.target.querySelectorAll('.rel-card').length} áreas`;
  }, true);
  // Lembra a escolha da pessoa (abrir/fechar Entregues) ao redesenhar; a abertura automática da busca não conta.
  $('#rel-colunas').addEventListener('click', (e) => { const d = e.target.closest('.rel-ok > summary')?.parentElement; if (d) rel.okAberta = !d.open; });
  function cartaoRel(a, k) {
    const devidos = mesesDevidos(a.nome), mana = a.nome === SEM_COBRANCA;
    const cls = devidos.length >= 6 ? 've' : devidos.length >= 3 ? 'la' : 'am';
    const corTick = { ok: 'var(--st-ok)', atr: 'var(--terracota)', prazo: 'var(--mostarda)', inc: 'var(--mostarda)', fut: 'var(--tick-fut)', nc: 'var(--tick-fut)' };
    const nomeSt = { ok: 'entregue', atr: 'atrasado', prazo: 'no prazo', inc: 'lançamento incompleto', fut: 'mês não encerrado', nc: 'ainda não conferido' };
    const ticks = [...Array(12).keys()].map((i) => { const s = statusRel(a.nome, i + 1);
      return `<button class="rel-tick ${i + 1 === rel.mes ? 'atual' : ''}" data-mes="${i + 1}" style="background:${corTick[s]}" title="${MESES[i]}: ${nomeSt[s]}" aria-label="${MESES[i]}: ${nomeSt[s]}"></button>`; }).join('');
    const acoes = [];
    if (k === 'atr' && !mana) acoes.push('<button data-rel="cobrar" class="rel-btn">Cobrar</button>');
    if (k === 'inc') acoes.push('<button data-rel="ver" class="rel-btn">Ver</button>');
    if (k !== 'ok') acoes.push('<button data-rel="entregue" class="rel-btn leve" title="Marcar à mão como entregue">✓ Entregue</button>');
    else acoes.push('<button data-rel="desmarcar" class="rel-link" title="Desfazer: volta a não lançado">desmarcar</button>');
    return `<article class="rel-card ${mana ? 'mana' : ''}" data-area="${esc(a.nome)}">
      <div class="l1"><b>${esc(a.nome)}</b>${setorDaArea(a.nome) ? `<small>Setor ${setorDaArea(a.nome)}${mana ? ' · sem cobrança' : ''}</small>` : ''}
        ${devidos.length ? `<span class="rel-deve ${cls}" title="Meses atrasados: ${devidos.map((m) => MESES[m - 1]).join(', ')}">deve ${devidos.length}</span>` : ''}</div>
      <div class="rel-tl">${ticks}</div>
      ${congregacaoBuscada(a)}
      <div class="l3"><span>${esc(responsavelDe(a.nome))}</span><span class="rel-acoes">${acoes.join('')}</span></div></article>`;
  }

  $('#rel-busca').addEventListener('input', () => desenharRelatorio());
  // Quando a busca encontra uma congregação (e não a área), mostra qual é no cartão.
  function congregacaoBuscada(a) {
    const q = norm($('#rel-busca').value); if (!q || norm(a.nome).includes(q)) return '';
    const achadas = congregacoes.filter((c) => c.area === a.nome && norm(c.nome).includes(q)).map((c) => c.nome);
    return achadas.length ? `<div class="rel-achou">⌕ ${achadas.map(esc).join(', ')}</div>` : '';
  }
  $('#rel-meses').addEventListener('click', (e) => { const b = e.target.closest('[data-mes]'); if (b) { rel.mes = +b.dataset.mes; desenharRelatorio(); } });
  let relAlvo = null;
  $('#rel-colunas').addEventListener('click', async (e) => {
    const card = e.target.closest('.rel-card'); if (!card) return;
    const area = card.dataset.area;
    const tick = e.target.closest('.rel-tick');
    if (tick) { rel.mes = +tick.dataset.mes; desenharRelatorio(); return; }
    const acao = e.target.closest('[data-rel]')?.dataset.rel; if (!acao) return;
    relAlvo = area;
    if (acao === 'cobrar') abrirCobranca(area);
    else if (acao === 'ver') abrirConferir(area);
    else if (acao === 'entregue') await marcarRel(area, rel.mes, true);
    else if (acao === 'desmarcar') await marcarRel(area, rel.mes, false);
  });
  async function marcarRel(area, mes, entregue) {
    try {
      if (entregue) await Dados.gravarRelatorios([{ area, ano: rel.ano, mes, status: 'entregue', origem: 'manual', lancadas: null, faltando: null }]);
      else await Dados.removerRelatorio(area, rel.ano, mes);
      await carregarRelatorio(rel.ano, true); desenharRelatorio();
      avisar(`${area} · ${MESES[mes - 1]}: ${entregue ? 'marcado como entregue' : 'desmarcado'}.`);
    } catch (err) { avisar(err.message, 'erro'); }
  }

  // ----- Cobrança -----
  function textoCobranca(area) {
    const meses = mesesDevidos(area).map((m) => MESES[m - 1]);
    const lista = meses.length > 1 ? `${meses.slice(0, -1).join(', ')} e ${meses[meses.length - 1]}` : meses[0];
    const congs = congregacoes.filter((c) => c.area === area).map((c) => c.nome).sort((x, y) => x.localeCompare(y, 'pt-BR'));
    return `A paz do Senhor, ${responsavelDe(area)}!\n\nA secretaria do Distrito Icoaraci ainda não recebeu os Relatórios Espirituais da ${area} referentes a: ${lista} de ${rel.ano}.\n\n` +
      `Lembramos que o relatório deve ser entregue impresso, com todas as congregações da área (${congs.join(', ')}), até o dia 5 do mês seguinte.\n\nDeus abençoe!\nSecretaria · Distrito Icoaraci`;
  }
  function abrirCobranca(area) {
    $('#cob-area').textContent = area; $('#cob-texto').value = textoCobranca(area); $('#cob-msg').textContent = '';
    atualizarWhatsApp(); $('#dlg-cobranca').showModal();
  }
  function atualizarWhatsApp() { $('#cob-whatsapp').href = `https://wa.me/?text=${encodeURIComponent($('#cob-texto').value)}`; }
  $('#cob-texto').addEventListener('input', atualizarWhatsApp);
  $('#cob-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#cob-texto').value); $('#cob-msg').className = 'msg ok'; $('#cob-msg').textContent = 'Mensagem copiada.'; }
    catch { $('#cob-texto').select(); $('#cob-msg').className = 'msg'; $('#cob-msg').textContent = 'Texto selecionado: use Ctrl+C para copiar.'; }
  });
  $('#cob-fechar').addEventListener('click', () => $('#dlg-cobranca').close());

  // ----- Conferir lançamento incompleto -----
  function abrirConferir(area) {
    const r = rel.mapa.get(`${area}|${rel.mes}`) || {};
    $('#conf-titulo').textContent = `${area} · ${MESES[rel.mes - 1]} de ${rel.ano}`;
    const li = (xs) => (xs && xs.length ? `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="dica">—</p>');
    $('#conf-detalhe').innerHTML = `<div class="conf-cols"><div><h3>Lançadas</h3>${li(r.lancadas)}</div><div><h3>Faltando lançar</h3>${li(r.faltando)}</div></div>`;
    $('#dlg-conferir').showModal();
  }
  $('#conf-fechar').addEventListener('click', () => $('#dlg-conferir').close());
  $('#conf-entregue').addEventListener('click', async () => { $('#dlg-conferir').close(); await marcarRel(relAlvo, rel.mes, true); });

  // ----- Importar conferência (JSON) -----
  // Contrato: { gerado_em, origem, ano, meses_conferidos, registros: [{ area, mes, status, lancadas?, faltando? }], nao_reconhecidas }
  function lerConferencia(txt) {
    let j;
    try { j = JSON.parse(txt); } catch { throw new Error('O texto não é um JSON válido.'); }
    if (ehBaseMembros(txt)) throw new Error(AVISO_BASE);
    const ano = Number(j.ano);
    if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) throw new Error('Campo "ano" ausente ou inválido.');
    if (!Array.isArray(j.registros)) throw new Error('Campo "registros" ausente: deve ser uma lista.');
    const nomes = new Set(areas.map((a) => a.nome)), validos = [], ignorados = [];
    j.registros.forEach((r, i) => {
      const mes = Number(r.mes), motivo =
        !nomes.has(r.area) ? `área "${r.area}" não existe` : !(mes >= 1 && mes <= 12) ? `mês "${r.mes}" inválido` :
        !STATUS_VALIDOS.includes(r.status) ? `status "${r.status}" inválido` : null;
      if (motivo) ignorados.push(`registro ${i + 1}: ${motivo}`);
      else validos.push({ area: r.area, ano, mes, status: r.status, origem: j.origem === 'manual' ? 'manual' : 'selfmaster',
        lancadas: Array.isArray(r.lancadas) ? r.lancadas.map(String) : null, faltando: Array.isArray(r.faltando) ? r.faltando.map(String) : null });
    });
    // repetidos: vale o último
    const unicos = [...new Map(validos.map((v) => [`${v.area}|${v.mes}`, v])).values()];
    return { ano, registros: unicos, ignorados, gerado_em: j.gerado_em || null, origem: j.origem || 'selfmaster',
      meses: Array.isArray(j.meses_conferidos) ? j.meses_conferidos.map(Number).filter((m) => m >= 1 && m <= 12) : [...new Set(unicos.map((v) => v.mes))],
      nao_reconhecidas: Array.isArray(j.nao_reconhecidas) ? j.nao_reconhecidas.map(String) : [],
      // Opcional: membros e congregados por congregação (colunas do Selfmaster), do mês mais recente lançado
      membros: Array.isArray(j.membros) ? j.membros.filter((m) => m && m.congregacao && Number.isFinite(+m.membros)) : [] };
  }
  $('#rel-btn-importar').addEventListener('click', () => { $('#imp-resultado').innerHTML = ''; $('#dlg-importar').showModal(); });
  $('#imp-fechar').addEventListener('click', () => $('#dlg-importar').close());
  // A base de membros também vem do Selfmaster e é fácil escolher o arquivo errado aqui: avisa e não mostra os dados pessoais na caixa.
  const ehBaseMembros = (txt) => /"(codigo|cpf|datanascimento|foto_salva)"\s*:/.test(txt.slice(0, 20000)) && !/"meses_conferidos"\s*:/.test(txt.slice(0, 20000));
  const AVISO_BASE = 'Este arquivo é a base de membros, não a conferência do Relatório Espiritual. Feche esta janela e use o cartão "Importar base do Selfmaster", em Administração › Importações.';
  $('#imp-arquivo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const txt = await f.text();
    if (ehBaseMembros(txt)) { e.target.value = ''; $('#imp-texto').value = ''; $('#imp-resultado').innerHTML = `<p class="msg erro">${AVISO_BASE}</p>`; return; }
    $('#imp-resultado').innerHTML = ''; $('#imp-texto').value = txt;
  });
  $('#imp-enviar').addEventListener('click', async () => {
    const out = $('#imp-resultado'), btn = $('#imp-enviar');
    try {
      const c = lerConferencia($('#imp-texto').value);
      if (!c.registros.length) throw new Error('Nenhum registro válido para gravar.' + (c.ignorados.length ? ` (${c.ignorados.length} ignorado(s))` : ''));
      btn.disabled = true; out.innerHTML = '<p class="dica">Gravando…</p>';
      await Dados.gravarRelatorios(c.registros);
      await Dados.registrarConferencia({ ano: c.ano, gerado_em: c.gerado_em, origem: c.origem, meses: c.meses, registros: c.registros.length, nao_reconhecidas: c.nao_reconhecidas });
      let memAtualizadas = 0; const memSemPar = [];
      for (const m of c.membros) {
        const alvo = congregacoes.find((x) => norm(x.nome) === norm(m.congregacao) && (!m.area || x.area === m.area));
        if (!alvo) { memSemPar.push(m.congregacao); continue; }
        const ref = Number(m.mes) >= 1 && Number(m.mes) <= 12 ? `${MES_ABREV[m.mes - 1]}/${c.ano}` : null;
        const salva = await Dados.salvar({ ...alvo, membros: Math.round(+m.membros), congregados: Number.isFinite(+m.congregados) ? Math.round(+m.congregados) : null, membros_ref: ref });
        const i = congregacoes.findIndex((x) => x.id === salva.id); if (i >= 0) congregacoes[i] = salva;
        memAtualizadas++;
      }
      rel.ano = c.ano; rel.mes = mesPadrao(c.ano);
      await carregarRelatorio(c.ano, true);
      $('#rel-ano').value = String(c.ano);
      desenharRelatorio();
      const cont = (s) => c.registros.filter((r) => r.status === s).length;
      out.innerHTML = `<p class="msg ok"><b>${c.registros.length}</b> registro(s) gravado(s) em ${c.ano} · meses ${c.meses.map((m) => MES_ABREV[m - 1]).join(', ')}.</p>
        <ul class="relatorio"><li>✓ ${cont('entregue')} entregue(s)</li><li>! ${cont('lancamento_incompleto')} lançamento(s) incompleto(s)</li><li>✕ ${cont('nao_lancado')} não lançado(s)</li>
        ${c.ignorados.length ? `<li>⚠️ ${c.ignorados.length} ignorado(s): ${c.ignorados.slice(0, 6).map(esc).join('; ')}${c.ignorados.length > 6 ? '…' : ''}</li>` : ''}
        ${c.membros.length ? `<li>👥 Membros e congregados atualizados em ${memAtualizadas} congregação(ões)${memSemPar.length ? ` · sem correspondência: ${memSemPar.slice(0, 6).map(esc).join(', ')}` : ''}</li>` : ''}
        ${c.nao_reconhecidas.length ? `<li>⚠️ Nomes do Selfmaster não reconhecidos (congregação nova, renomeada ou erro de digitação): <b>${c.nao_reconhecidas.map(esc).join(', ')}</b></li>` : ''}</ul>`;
    } catch (err) { out.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; }
    btn.disabled = false;
  });

  // ================= TELA INICIAL E NAVEGAÇÃO =================
  const ICONES = {
    rel: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13l2 2 4-4"/>',
    mapa: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
    usuarios: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
    membros: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c3 .2 5.5 2.6 5.5 5.8"/>',
    crianca: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/><path d="M12 13v4"/>',
    pend: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M8 3v4M16 3v4M8 14h4"/>',
  };
  const icone = (k) => `<svg class="ini-ic" viewBox="0 0 24 24" aria-hidden="true">${ICONES[k]}</svg>`;
  let pendentesCache = 0, mapaJaAberto = false;

  async function contarPendentes() {
    if (!ehAdmin() || Dados.modo !== 'nuvem') return 0;
    try { pendentesCache = (await Dados.perfis()).filter((p) => p.papel === 'pendente').length; } catch { /* mantém */ }
    return pendentesCache;
  }
  function desenharInicio() {
    // primeiro nome, sem título (Pr., Pra., Ir., Diác., Ev., Presb., Miss., Dc.)
    const TITULO = /^(pr|pra|pastor|pastora|ir|irm[ãa]o?|irm[ãa]|di[áa]c|di[áa]cono|dc|ev|evang|presb|presb[íi]tero|miss|mission[áa]ri[oa]|dr|dra|sr|sra)\.?$/i;
    const primeiro = (perfil.nome || '').split(/\s+/).find((w) => w && !TITULO.test(w)) || (perfil.nome ? '' : (perfil.email || '').split('@')[0]);
    const h = new Date().getHours();
    $('#ini-ola').textContent = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${primeiro && Dados.modo !== 'local' ? `, ${primeiro}` : ''}`;
    const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#ini-data').textContent = `${data.charAt(0).toUpperCase()}${data.slice(1)} · o que vamos cuidar hoje?`;

    const total = congregacoes.length, noMapa = posicionadas().length;
    const minhasFora = congregacoes.filter((c) => podeEditar(c) && !temPos(c)).length;
    const semSede = areas.filter((a) => !ESPECIAIS.includes(a.nome) && !sedeDa(a.nome)).length;
    const itens = [];
    if (pendentesCache) itens.push(['#ACA183', `${pendentesCache} ${pendentesCache === 1 ? 'usuário aguardando' : 'usuários aguardando'} aprovação`, 'Aprovar', '#admin/usuarios']);
    if (minhasFora) itens.push(['#FEFFC5', `${minhasFora} ${minhasFora === 1 ? 'congregação' : 'congregações'} ${papel() === 'editor' ? `da ${perfil.area} ` : ''}fora do mapa`, 'Posicionar', '#cadastro']);
    if (ehAdmin() && semSede) itens.push(['#F08A5D', `${semSede} ${semSede === 1 ? 'área' : 'áreas'} sem sede definida`, 'Ver', '#mapa']);
    const relAtual = ehAdmin() && rel.carregadoAno === anoRef();
    const rr = relAtual && temConferencia() ? resumoRelatorio() : null;
    if (rr && rr.atrasadas) itens.unshift(['#FF5A3C', `${rr.atrasadas} ${rr.atrasadas === 1 ? 'área com Relatório Espiritual atrasado' : 'áreas com Relatório Espiritual atrasado'}`, 'Cobrar', '#relatorio']);
    if (rr && rr.conferir) itens.splice(rr.atrasadas ? 1 : 0, 0, ['#FEFFC5', `${rr.conferir} ${rr.conferir === 1 ? 'lançamento' : 'lançamentos'} do Relatório Espiritual para conferir`, 'Conferir', '#relatorio']);
    if (rr && rr.semConferir) itens.splice(rr.atrasadas ? 1 : 0, 0, ['#F08A5D', `Relatório Espiritual de ${MESES[rr.semConferir - 1]}: conferência ainda não importada`, 'Importar', '#relatorio']);
    if (relAtual && !temConferencia()) itens.push(['#F08A5D', 'Relatório Espiritual: nenhuma conferência importada este ano', 'Importar', '#relatorio']);
    const podeMembros = Dados.modo === 'nuvem' && ['admin', 'editor'].includes(papel());
    const rm = podeMembros ? Membros.resumo() : null;
    if (rm && ehAdmin()) {
      if (!rm.total) itens.push(['#D9CFAF', 'Base de membros ainda não importada do Selfmaster', 'Importar', '#membros/triagem']);
      else if (rm.revisar) itens.push(['#D9CFAF', `${rm.revisar.toLocaleString('pt-BR')} fichas de membros para revisar`, 'Triagem', '#membros/triagem']);
    }
    $('#ini-hoje').innerHTML = itens.length
      ? itens.map(([cor, txt, acao, rota]) => `<li${cor === '#FF5A3C' ? ' class="urgente"' : ''}><span class="ini-bola" style="background:${cor}"></span><span class="ini-txt">${esc(txt)}</span><a href="${rota}">${acao} ›</a></li>`).join('')
      : '<li class="ini-ok">✨ Tudo em dia por aqui.</li>';

    const cartoes = [
      podeMembros && { k: 'membros', cor: '#245B63', titulo: 'Membros', rota: '#membros',
        sub: rm && rm.total ? `<b>${rm.ativos.toLocaleString('pt-BR')}</b> ativos · ficha, histórico e funções` : 'Ficha, histórico e funções' },
      ehAdmin() ? { k: 'rel', cor: '#587D78', titulo: 'Relatório Espiritual', rota: '#relatorio',
        sub: rr ? `<b>${rr.emDia} de ${rr.total}</b> áreas em dia${rr.atrasadas ? ` · <b>${rr.atrasadas}</b> com atraso` : ''}` : 'Entregas por área, atrasos e cobrança' }
        : null,
      { k: 'mapa', cor: '#8C8A5E', titulo: 'Mapa das Congregações', sub: `<b>${noMapa} de ${total}</b> no mapa · estudo IBGE`, rota: '#mapa' },
      ehAdmin() && { k: 'usuarios', cor: '#4A5759', titulo: 'Administração',
        sub: pendentesCache ? `<b>${pendentesCache}</b> ${pendentesCache === 1 ? 'usuário aguardando' : 'usuários aguardando'} aprovação` : 'Usuários, importações e cadastro', rota: '#admin' },
      { k: 'crianca', cor: '#587D78', titulo: 'Apresentação de crianças', sub: 'Agenda e registros', breve: true },
      { k: 'pend', cor: '#8C8A5E', titulo: 'Envelopes e cartas', sub: 'Envelopes, cartas de recomendação e prazos', breve: true },
    ].filter(Boolean);
    $('#ini-grade').innerHTML = cartoes.map((c) => {
      const corpo = `<div class="ini-lin"><span class="ini-icbox" style="background:${c.cor}">${icone(c.k)}</span>${c.breve ? '<span class="etq-breve">Em breve</span>' : ''}</div>
        <h3>${c.titulo}</h3><p>${c.sub}</p>`;
      return c.breve ? `<div class="ini-card breve" aria-disabled="true">${corpo}</div>` : `<a class="ini-card" href="${c.rota}" data-ir="${c.rota.slice(1)}">${corpo}</a>`;
    }).join('');
  }

  // No computador o painel fica por cima do mapa: enquadramentos deixam espaço para ele.
  // No celular desconta a busca no topo e a parte do painel que cobre o mapa embaixo.
  const folgaPainel = () => {
    const pn = $('#painel'), cel = innerWidth <= 760, aberto = !pn.classList.contains('oculto');
    const baixo = cel ? Math.max(0, $('#mapa').getBoundingClientRect().bottom - pn.getBoundingClientRect().top) : 0;
    return { paddingTopLeft: [!cel && aberto ? 370 : 10, cel ? 70 : 10], paddingBottomRight: [10, baixo + 10] };
  };
  // Enquadra as congregações (no celular, o "miolo": sem as 10% mais afastadas de cada lado) na parte livre do mapa.
  function enquadrarDistrito(animar = false) {
    const todas = posicionadas();
    if (todas.length <= 3) { if (bairros) mapa.fitBounds(L.geoJSON(bairros).getBounds(), { ...folgaPainel(), animate: animar }); return; }
    let cs = todas;
    if (innerWidth <= 760) {
      const corte = (v) => { const o = v.slice().sort((x, y) => x - y), k = Math.floor(o.length * 0.1); return [o[k], o[o.length - 1 - k]]; };
      const [la0, la1] = corte(todas.map((c) => c.lat)), [ln0, ln1] = corte(todas.map((c) => c.lng));
      cs = todas.filter((c) => c.lat >= la0 && c.lat <= la1 && c.lng >= ln0 && c.lng <= ln1);
      if (cs.length < 3) cs = todas;
    }
    const snap = mapa.options.zoomSnap; mapa.options.zoomSnap = 0.25;   // enquadra sem arredondar o zoom para baixo
    mapa.fitBounds(L.latLngBounds(cs.map((c) => [c.lat, c.lng])).pad(0.05), { ...folgaPainel(), animate: animar });
    mapa.options.zoomSnap = snap;
  }
  function abrirMapa(aba) {
    mostrarTela('#app');
    mapa.invalidateSize(); medirEspia();
    if (!mapaJaAberto && (posicionadas().length || bairros)) { enquadrarDistrito(false); mapaJaAberto = true; }
    const botao = aba && $(`#abas-principais [data-aba="${aba}"]`);
    if (botao && !botao.hidden) botao.click();
  }
  async function navegar() {
    if (!perfil || perfil.papel === 'pendente' || !appAberto) return;
    const rota = location.hash.replace('#', '');
    if (rota === 'mapa') abrirMapa('congregacoes');
    else if (rota === 'cadastro') abrirMapa('cadastro');
    else if (rota === 'usuarios') location.replace('#admin/usuarios');   // endereço antigo
    else if (rota === 'admin' || rota.startsWith('admin/')) await abrirAdmin(rota.split('/')[1]);
    else if (rota === 'relatorio') await abrirRelatorio();
    else if (rota === 'membros' || rota.startsWith('membros/')) { mostrarTela('#tela-membros'); scrollTo(0, 0); await Membros.abrir(rota); }
    else {
      mostrarTela('#tela-inicio'); desenharInicio();
      await Promise.all([contarPendentes(), carregarRelatorio(anoRef()).catch(() => {}),
        Dados.modo === 'nuvem' && ['admin', 'editor'].includes(papel()) ? Membros.carregarResumo() : null]);
      desenharInicio();
    }
  }
  window.addEventListener('hashchange', navegar);

  async function abrirApp() {
    perfil = await Dados.meuPerfil();
    if (!perfil) { mostrarTela('#tela-login'); return; }
    if (perfil.papel === 'pendente') { $('#pendente-email').textContent = perfil.email; mostrarTela('#tela-pendente'); return; }
    if (appAberto) { navegar(); return; }
    appAberto = true;
    vigiarInatividade();
    Membros.iniciar({ avisar, getCongregacoes: () => congregacoes, getAreas: () => areas, getPerfil: () => perfil, setorDaArea, COR_SETOR });
    const nome = perfil.nome || perfil.email;
    $('#ini-nome').textContent = nome;
    $('#ini-avatar').textContent = (Dados.modo === 'local' ? 'L' : (() => { const ps = nome.split(/\s+/).filter((p) => p && !/^(d[aeo]s?|e)$/i.test(p)); return (ps[0]?.[0] || '') + (ps.length > 1 ? ps[ps.length - 1][0] : ''); })()).toUpperCase();
    $('#ini-papel').textContent = Dados.modo === 'local' ? 'local' : PAPEIS[perfil.papel] + (perfil.papel === 'editor' && perfil.area ? ` · ${perfil.area}` : '');
    $('#ini-aviso-local').hidden = Dados.modo !== 'local';
    mostrarTela('#tela-inicio');
    $('#usuario-nome').textContent = perfil.nome || perfil.email;
    $('#usuario-papel').textContent = Dados.modo === 'local' ? 'local' : PAPEIS[perfil.papel] + (perfil.papel === 'editor' && perfil.area ? ` · ${perfil.area}` : '');
    $('#aviso-local').hidden = Dados.modo !== 'local';
    if (Dados.modo === 'local') $$('.btn-sair').forEach((b) => { b.hidden = true; });
    aplicarPermissoes();
    if (!bairros) await carregarGeografia();
    carregarIBGE().catch(() => {});
    await recarregar();
    desenharUsuarios();
    if (ehAdmin()) carregarRelatorio(anoRef()).catch(() => {});   // para a ficha mostrar a situação do relatório
    await navegar();
    // Tempo real: alterações de outras pessoas aparecem sem recarregar.
    Dados.aoMudar(({ eventType, new: nova, old }) => {
      if (eventType === 'DELETE') congregacoes = congregacoes.filter((c) => c.id !== old.id);
      else { const i = congregacoes.findIndex((c) => c.id === nova.id); if (i >= 0) congregacoes[i] = nova; else congregacoes.push(nova); }
      atualizarTudo();
      if (!$('#tela-inicio').hidden) desenharInicio();
    });
  }

  (async () => {
    Dados.aoAutenticar((evento) => { if (evento === 'PASSWORD_RECOVERY') mostrarTela('#tela-nova-senha'); });
    try {
      const chaveVisita = new URLSearchParams(location.search).get('v');
      if (chaveVisita) { await abrirVisitante(chaveVisita); return; }
      const sessao = await Dados.iniciar();
      if (/type=recovery/.test(location.hash)) return;   // aguarda o evento PASSWORD_RECOVERY
      if (sessao && Dados.modo === 'nuvem' && expirou()) { await sairPorInatividade(); return; }
      if (sessao) await abrirApp(); else mostrarTela('#tela-login');
    } catch (err) {
      mostrarTela('#tela-login'); $('#login-msg').className = 'msg erro'; $('#login-msg').textContent = err.message;
      if (/Sem conexão/.test(err.message)) {
        $('#login-msg').textContent += ' O app abre sozinho quando a internet voltar.';
        addEventListener('online', () => location.reload(), { once: true });
      }
    }
  })();
})();
