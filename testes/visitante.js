// Teste do mapa para visitantes: o admin cria um link em "Compartilhar"; quem abre o link vê só o mapa, sem login.
// Uso: servir a pasta do projeto em http://localhost:8080 e rodar: node testes/visitante.js [pasta-para-capturas]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const raiz = path.resolve(__dirname, '..');
const BASE = process.env.BASE || 'http://localhost:8080/';
const SAIDA = process.argv[2] || path.join(raiz, 'testes');
const estrutura = JSON.parse(fs.readFileSync(path.join(raiz, 'data/estrutura.json')));
let n = 0;
const rnd = (() => { let x = 7; return () => ((x = (x * 16807) % 2147483647) / 2147483647); })();
const estadoInicial = {
  sessao: null,
  usuarios: [{ id: 'u-admin', email: 'admin@teste', senha: 'segredo1' }, { id: 'u-leitor', email: 'leitor@teste', senha: 'segredo2' }],
  perfis: [{ id: 'u-admin', email: 'admin@teste', nome: 'Pr. Administrador', papel: 'admin', area: null, criado_em: '2026-01-01' },
           { id: 'u-leitor', email: 'leitor@teste', nome: 'Leitor', papel: 'leitor', area: null, criado_em: '2026-01-02' }],
  areas: estrutura.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: `Supervisor Secreto ${i}`, ordem: i })),
  congregacoes: estrutura.areas.flatMap((a, i) => a.congregacoes.map((nome) => ({ id: `c${++n}`, nome, area: a.nome, sede_area: nome === a.sede,
    lat: -1.282 - (i % 6) * 0.0075 - rnd() * 0.004, lng: -48.482 + Math.floor(i / 6) * 0.0068 + rnd() * 0.003,
    dirigente: `Dirigente Secreto ${n}`, endereco: `Rua Secreta ${n}`, observacoes: 'obs secreta', membros: 50, congregados: 10 }))),
};
estadoInicial.congregacoes[0].dirigente = 'Pr. Supervisor Secreto 0';   // Templo Central: supervisor também cadastrado como dirigente
const falhas = [];
const confere = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) falhas.push(msg); };
const preparar = async (ctx, estado) => {
  await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://simulado.supabase.co',supabaseAnonKey:'anon'};", contentType: 'text/javascript' }));
  await ctx.addInitScript((e) => { if (!localStorage.getItem('supabase-simulado')) localStorage.setItem('supabase-simulado', e); }, JSON.stringify(estado));
};

(async () => {
  const b = await chromium.launch();
  // ---- Admin cria o link ----
  const ctxA = await b.newContext({ viewport: { width: 1300, height: 820 } }); await preparar(ctxA, estadoInicial);
  const p = await ctxA.newPage(); const erros = []; p.on('pageerror', (e) => erros.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(BASE); await p.fill('#login-email', 'admin@teste'); await p.fill('#login-senha', 'segredo1'); await p.click('#btn-login');
  await p.waitForSelector('#tela-inicio:not([hidden])');
  await p.evaluate(() => { location.hash = '#mapa'; }); await p.waitForSelector('#app:not([hidden])');
  confere(await p.isVisible('#btn-compartilhar'), 'admin vê o botão Compartilhar no mapa');
  await p.click('#btn-compartilhar'); await p.waitForSelector('#dlg-compartilhar[open]');
  await p.click('#link-criar');
  confere(/Escreva para quem/.test(await p.textContent('#link-msg')), 'pede o nome do link');
  await p.fill('#link-nome', 'Pastores do campo'); await p.click('#link-criar'); await p.waitForSelector('.link-item');
  confere((await p.textContent('.link-item')).includes('Pastores do campo') && await p.locator('[data-link-enviar]').count() === 1, 'link criado aparece com Enviar e Copiar');
  await p.screenshot({ path: path.join(SAIDA, 'v1-compartilhar.png') });
  const estado = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')));
  const chave = estado.mapa_links[0].chave;
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copiado = t; } }, configurable: true }));
  await p.click(`[data-link-copiar="${chave}"]`); await p.waitForTimeout(200);
  confere((await p.evaluate(() => window.__copiado || '')).endsWith(`/mapa.html?v=${chave}`), 'link copiado aponta para mapa.html (título da prévia)');
  confere(/^[0-9a-f]{32}$/.test(chave), 'chave longa e aleatória');
  await p.click('#link-fechar');

  // ---- Leitor não vê o botão ----
  const ctxL = await b.newContext({ viewport: { width: 1300, height: 820 } }); await preparar(ctxL, { ...estado, sessao: null });
  const pl = await ctxL.newPage();
  await pl.goto(BASE); await pl.fill('#login-email', 'leitor@teste'); await pl.fill('#login-senha', 'segredo2'); await pl.click('#btn-login');
  await pl.waitForSelector('#tela-inicio:not([hidden])'); await pl.evaluate(() => { location.hash = '#mapa'; }); await pl.waitForSelector('#app:not([hidden])');
  confere(!(await pl.isVisible('#btn-compartilhar')), 'leitor não vê o botão Compartilhar');
  await ctxL.close();

  // ---- Visitante (sem login, celular) ----
  const visitar = async (url, opts = {}) => {
    const st = JSON.parse(JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado'))))); st.sessao = null;
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...opts }); await preparar(ctx, st);
    const pv = await ctx.newPage(); pv.on('pageerror', (e) => erros.push(e.message));
    await pv.goto(url); await pv.waitForTimeout(2500);
    return [ctx, pv];
  };
  // O link enviado é mapa.html?v=… (título da prévia no WhatsApp); ele leva ao mapa com a mesma chave.
  let [ctxV, v] = await visitar(`${BASE}mapa.html?v=${chave}`, { deviceScaleFactor: 2 });
  confere(new URL(v.url()).search === `?v=${chave}` && !v.url().includes('mapa.html'), 'mapa.html leva ao mapa com a chave');
  confere(await v.title() === 'Mapa virtual da AD Icoaraci', 'aba do visitante se chama "Mapa virtual da AD Icoaraci"');
  confere(await v.isVisible('#app') && !(await v.isVisible('#tela-login')), 'link abre o mapa direto, sem login');
  confere(await v.locator('.leaflet-marker-icon').count() > 50, 'visitante vê as congregações no mapa');
  confere(!(await v.isVisible('.voltar-inicio')) && !(await v.isVisible('#abas-principais')) && !(await v.isVisible('#btn-compartilhar')), 'sem Início, sem abas Análise/Cadastro, sem Compartilhar');
  confere(await v.locator('.troca-base, .botao-imprimir, .botao-distrito').evaluateAll((els) => els.length > 0 && els.every((e) => !e.offsetParent)), 'sem Satélite, Imprimir e Distrito para o visitante');
  await v.screenshot({ path: path.join(SAIDA, 'v2-visitante-celular.png') });
  const html = await v.content();
  confere(!/obs secreta/.test(html) && /Supervisor Secreto/.test(html), 'lista mostra o supervisor da área; observações não aparecem');
  // abre uma ficha
  await v.$$eval('#lista details', (ds) => ds.forEach((d) => { d.open = true; }));
  await v.locator('#lista li[data-id]').nth(3).click(); await v.waitForTimeout(1500);
  await v.waitForSelector('.leaflet-popup .ficha', { timeout: 8000 });
  const pop = await v.textContent('.leaflet-popup .ficha');
  confere(pop.includes('Como chegar') && /Supervisor Secreto/.test(pop) && /Dirigente Secreto/.test(pop) && /Rua Secreta/.test(pop),
    'ficha da congregação: supervisor, dirigente, endereço e Como chegar');
  confere(!(await v.locator('.leaflet-popup [data-fx=membros], .leaflet-popup [data-fx=analise], .leaflet-popup [data-editar], .leaflet-popup [data-foto-area]').count()) && !/hab\.|membros/.test(pop),
    'ficha sem membros, população, análise nem Editar');
  await v.screenshot({ path: path.join(SAIDA, 'v3-visitante-ficha.png') });
  // fichas longe umas das outras: o mapa voa e a ficha tem de abrir inteira (antes abria no meio do voo, cortada no topo)
  const ids = await v.$$eval('#lista li[data-id]', (ls) => ls.map((l) => l.dataset.id));
  let inteiras = 0;
  for (const id of [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1], ids[5]]) {
    await v.evaluate((i) => document.querySelector(`#lista li[data-id="${i}"]`).click(), id); await v.waitForTimeout(2500);
    const bb = await v.locator('.leaflet-popup').boundingBox(), tela = v.viewportSize();
    if (bb && bb.y >= 40 && bb.x >= 0 && bb.x + bb.width <= tela.width && bb.y + bb.height <= tela.height) inteiras++;
  }
  await v.evaluate((i) => document.querySelector(`#lista li[data-id="${i}"]`).click(), ids[5]); await v.waitForTimeout(1500);
  confere(await v.locator('.leaflet-popup .ficha').count() === 1, 'tocar de novo na mesma congregação reabre a ficha');
  confere(inteiras === 4, `ficha abre inteira na tela, fora dos botões do mapa (${inteiras} de 4)`);
  await v.locator('.leaflet-popup-close-button').click().catch(() => {});
  await v.locator('#lista li[data-id="c1"]').click(); await v.waitForTimeout(1500);
  const popTC = await v.textContent('.leaflet-popup .ficha');
  confere(popTC.includes('Supervisor Secreto 0') && !popTC.includes('Dirigente'), 'supervisor cadastrado também como dirigente não aparece duas vezes');
  // tentar ir para outras telas
  for (const rota of ['#inicio', '#membros', '#relatorio', '#admin']) {
    await v.evaluate((r) => { location.hash = r; }, rota); await v.waitForTimeout(300);
    confere(await v.isVisible('#app') && !(await v.isVisible('#tela-inicio')) && !(await v.isVisible('#tela-membros')) && !(await v.isVisible('#tela-relatorio')) && !(await v.isVisible('#tela-admin')),
      `visitante digitando ${rota} continua só no mapa`);
  }
  await ctxV.close();

  // link falso
  [ctxV, v] = await visitar(`${BASE}?v=naoexiste`);
  confere(await v.isVisible('#tela-visita') && !(await v.isVisible('#app')), 'link falso: tela de link indisponível');
  await ctxV.close();

  // ---- Admin desativa; o link para de abrir ----
  await p.click('#btn-compartilhar'); await p.waitForSelector('[data-link-desativar]');
  await p.click('[data-link-desativar]'); await p.waitForSelector('.link-item.off');
  confere((await p.textContent('.link-item')).includes('desativado'), 'admin desativa o link');
  [ctxV, v] = await visitar(`${BASE}?v=${chave}`);
  confere(await v.isVisible('#tela-visita') && !(await v.isVisible('#app')), 'link desativado não abre mais');
  await ctxV.close();

  confere(!erros.length, `sem erros de JavaScript${erros.length ? ': ' + erros.join(' | ') : ''}`);
  await b.close();
  if (falhas.length) { console.log(`\n${falhas.length} FALHA(S)`); process.exit(1); }
  console.log('\nVISITANTE (INTERFACE): TODOS OS TESTES PASSARAM');
})();
