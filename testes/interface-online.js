// Teste de interface do modo online (login, papéis e permissões) com o Supabase simulado.
// Uso: servir a pasta do projeto em http://localhost:8080 e rodar: node testes/interface-online.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const raiz = path.resolve(__dirname, '..');
const BASE = 'http://localhost:8080/';
const estrutura = JSON.parse(fs.readFileSync(path.join(raiz, 'data/estrutura.json')));
let n = 0;
const estadoInicial = {
  sessao: null,
  usuarios: [{ id: 'u-admin', email: 'admin@teste', senha: 'segredo1' }, { id: 'u-novo', email: 'lider@teste', senha: 'segredo2' }],
  perfis: [{ id: 'u-admin', email: 'admin@teste', nome: 'Pr. Administrador', papel: 'admin', area: null, criado_em: '2026-01-01' },
           { id: 'u-novo', email: 'lider@teste', nome: 'Líder da Área 6', papel: 'pendente', area: null, criado_em: '2026-01-02' }],
  areas: estrutura.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: `Responsável ${a.nome}`, ordem: i })),
  congregacoes: estrutura.areas.flatMap((a) => a.congregacoes.map((nome) => ({ id: `c${++n}`, nome, area: a.nome, sede_area: nome === a.sede, lat: null, lng: null }))),
};
const falhas = [];
const confere = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) falhas.push(msg); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 820 } });
  await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://simulado.supabase.co',supabaseAnonKey:'anon'};", contentType: 'text/javascript' }));
  await ctx.addInitScript((e) => { if (!localStorage.getItem('supabase-simulado')) localStorage.setItem('supabase-simulado', JSON.stringify(e)); }, estadoInicial);
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  p.on('dialog', (d) => d.accept());
  const entrar = async (email, senha) => {
    await p.goto(BASE); await p.waitForSelector('#tela-login:not([hidden])');
    await p.fill('#login-email', email); await p.fill('#login-senha', senha); await p.click('#btn-login');
  };
  const sair = async () => {   // "Sair" fica no Início
    if (!(await p.locator('.btn-sair:visible').count())) { await p.evaluate(() => { location.hash = '#inicio'; }); await p.waitForSelector('#tela-inicio:not([hidden])'); }
    await p.locator('.btn-sair:visible').first().click(); await p.waitForTimeout(500);
  };

  await p.goto(BASE); await p.waitForTimeout(800);
  confere(await p.isVisible('#tela-login') && !(await p.isVisible('#app')), 'sem login: só a tela de login aparece');

  await entrar('admin@teste', 'errada'); await p.waitForTimeout(400);
  confere((await p.textContent('#login-msg')).includes('incorretos'), 'senha errada: mensagem em português');

  await entrar('lider@teste', 'segredo2'); await p.waitForTimeout(800);
  confere(await p.isVisible('#tela-pendente'), 'usuário pendente vê "Aguardando aprovação"');
  await sair();

  // Admin aprova o líder como editor da Área 6
  await entrar('admin@teste', 'segredo1'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(1500);
  confere((await p.textContent('#ini-hoje')).includes('1 usuário aguardando aprovação'), 'início do admin: "Para hoje" mostra o usuário pendente');
  confere(await p.locator('#ini-grade a[data-ir=admin]').count() === 1 && (await p.textContent('#ini-grade a[data-ir=admin]')).includes('Administração'), 'início do admin tem o cartão Administração');
  await p.click('#ini-grade a[data-ir=mapa]'); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(500);
  confere((await p.textContent('#usuario-papel')).includes('Admin'), 'admin logado');
  confere(await p.locator('[data-aba=usuarios]').count() === 0, 'painel do mapa não tem mais a aba Usuários');
  await p.goto(p.url().replace(/#.*$/, '') + '#inicio'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(800);
  await p.click('#ini-grade a[data-ir=admin]'); await p.waitForSelector('#tela-admin:not([hidden])'); await p.waitForTimeout(600);
  confere(await p.isHidden('#app') && p.url().endsWith('#admin/usuarios'), 'Administração abre em tela própria, na aba Usuários');
  confere((await p.textContent('#adm-n-pend')) === '1' && (await p.textContent('.usuario-item.pendente')).includes('Aguardando aprovação'), 'aba Usuários mostra 1 pendente');
  await p.click('[data-adm=importar]'); await p.waitForTimeout(700);
  confere(await p.isVisible('#adm-btn-conferencia') && await p.isHidden('#lista-usuarios'), 'aba Importações: conferência do Relatório');
  await p.click('[data-adm=congregacoes]'); await p.waitForTimeout(300);
  confere(await p.locator('#adm-planilha #arquivo').count() === 1 && await p.locator('#aba-cadastro #arquivo').count() === 0, 'importar planilha saiu do mapa e está em Administração › Congregações');
  await p.click('[data-adm=usuarios]'); await p.waitForTimeout(500);
  await p.evaluate(() => { location.hash = '#usuarios'; }); await p.waitForTimeout(500);
  confere(p.url().endsWith('#admin/usuarios'), 'endereço antigo #usuarios leva à Administração');
  const item = p.locator('.usuario-item', { hasText: 'lider@teste' });
  await item.locator('[data-campo=papel]').selectOption('editor');
  await item.locator('[data-campo=area]').selectOption('Área 6'); await p.waitForTimeout(500);
  const est = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).perfis.find((x) => x.email === 'lider@teste'));
  confere(est.papel === 'editor' && est.area === 'Área 6', 'admin aprovou o líder como editor da Área 6');
  // Tornar alguém Admin pede confirmação (aqui recusada: nada muda)
  p.removeAllListeners('dialog'); p.once('dialog', (d) => d.dismiss());
  await item.locator('[data-campo=papel]').selectOption('admin'); await p.waitForTimeout(500);
  p.on('dialog', (d) => d.accept());
  confere((await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).perfis.find((x) => x.email === 'lider@teste').papel)) === 'editor', 'tornar Admin pede confirmação (recusada: continua editor)');
  // Sai sozinho depois de 30 minutos sem uso
  await p.evaluate(() => localStorage.setItem('secretaria-ultima-atividade', String(Date.now() - 31 * 60 * 1000)));
  await p.reload(); await p.waitForTimeout(1500);
  confere(await p.isVisible('#tela-login') && (await p.textContent('#login-msg')).includes('30 minutos sem uso'), 'reabrir depois de 30 min parado: volta ao login com aviso');
  await entrar('admin@teste', 'segredo1'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(800);
  await p.goto(p.url().replace(/#.*$/, '') + '#admin/usuarios'); await p.waitForSelector('#tela-admin:not([hidden])'); await p.waitForTimeout(600);

  await p.click('#tela-admin .voltar-inicio'); await p.waitForSelector('#tela-inicio:not([hidden])');
  await p.click('#ini-grade a[data-ir=mapa]'); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(500);
  // Admin posiciona Templo Central e define sede da Área 4
  await p.click('[data-aba=cadastro]');
  await p.locator('#pendentes li', { hasText: 'Templo Central' }).locator('[data-acao=posicionar]').click();
  await p.mouse.click(860, 330); await p.waitForTimeout(500);
  await p.locator('#pendentes li', { hasText: 'Macedônia' }).locator('[data-acao=editar]').click();
  await p.check('#form-congregacao [name=sede_area]'); await p.click('#dlg-salvar'); await p.waitForTimeout(500);
  const s1 = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).congregacoes);
  confere(s1.find((c) => c.nome === 'Templo Central').lat != null, 'admin posicionou o Templo Central');
  confere(s1.find((c) => c.nome === 'Macedônia').sede_area && !s1.find((c) => c.nome === 'Maranata').sede_area, 'admin trocou a sede da Área 4 (Maranata → Macedônia)');
  await sair();

  // Editor da Área 6: só edita a própria área
  await entrar('lider@teste', 'segredo2'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(1500);
  confere((await p.textContent('#ini-hoje')).includes('da Área 6 fora do mapa'), 'início do editor: "Para hoje" mostra as da sua área');
  confere(await p.locator('#ini-grade a[data-ir=admin]').count() === 0, 'editor não vê o cartão Administração');
  await p.click('#ini-grade a[data-ir=mapa]'); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(500);
  confere((await p.textContent('#usuario-papel')).includes('Editor · Área 6'), 'editor logado com a área no cabeçalho');
  await p.goto(p.url().replace(/#.*$/, '') + '#usuarios'); await p.waitForTimeout(800);
  confere(await p.isHidden('#tela-admin'), 'editor não abre a Administração nem pelo endereço');
  await p.click('#ini-grade a[data-ir=mapa]'); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(500);
  await p.click('[data-aba=cadastro]');
  const nomesCadastro = await p.locator('#pendentes li .nome').allTextContents();
  confere(nomesCadastro.length === 4 && nomesCadastro.every((t) => /Betânia|Rio de Água Viva|Porta da Vitória|Alfa/.test(t)), `Cadastro do editor lista só a Área 6 (${nomesCadastro.join(', ')})`);
  confere((await p.textContent('#progresso')).includes('da Área 6'), 'progresso mostra a área do editor');
  confere(!(await p.isVisible('#arquivo')), 'editor não vê a importação de planilha');
  await p.locator('#pendentes li', { hasText: 'Betânia' }).locator('[data-acao=posicionar]').click();
  await p.mouse.click(900, 470); await p.waitForTimeout(500);
  await p.click('[data-aba=congregacoes]');
  confere(await p.locator('#lista li', { hasText: 'Maranata' }).locator('[data-acao=editar]').count() === 0, 'editor não tem botão de editar em outra área');
  confere(await p.locator('#lista li', { hasText: 'Alfa' }).locator('[data-acao=editar]').count() === 1, 'editor tem botão de editar na própria área');
  const s2 = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).congregacoes.find((c) => c.nome === 'Betânia'));
  confere(s2.lat != null && s2.bairro, `editor posicionou Betânia (bairro: ${s2.bairro})`);
  await p.screenshot({ path: path.join(process.argv[2] || '.', '10-editor.png') });
  await sair();

  // Leitor: só visualiza
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('supabase-simulado')); s.perfis.find((x) => x.email === 'lider@teste').papel = 'leitor'; localStorage.setItem('supabase-simulado', JSON.stringify(s)); });
  await entrar('lider@teste', 'segredo2'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(1200);
  await p.click('#ini-grade a[data-ir=mapa]'); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(500);
  confere(!(await p.isVisible('[data-aba=cadastro]')) && await p.locator('#lista [data-acao=editar]').count() === 0, 'leitor não vê Cadastro nem botões de edição');
  confere((await p.textContent('#lista')).includes('Responsável Área 6'), 'leitor vê o responsável de cada área');
  await sair();

  // Criar conta nova
  await p.goto(BASE); await p.click('[data-modo=cadastrar]');
  await p.fill('#login-nome', 'Ev. Novo'); await p.fill('#login-email', 'novo@teste'); await p.fill('#login-senha', 'abcdef');
  confere(await p.evaluate(() => !document.querySelector('#login-senha').checkValidity()), 'conta nova: senha de 6 caracteres é recusada (mínimo 10)');
  await p.fill('#login-senha', 'abcdefghij'); await p.click('#btn-login');
  await p.waitForTimeout(800);
  confere(await p.isVisible('#tela-pendente'), 'conta criada fica aguardando aprovação');

  // Sem internet: o app instalado ainda abre (telas e código guardados pelo service worker).
  await p.goto(BASE); await p.waitForTimeout(1500);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await p.reload().catch(() => {}); await p.waitForTimeout(1500);
  confere(await p.locator('#tela-login, #tela-inicio').first().count() === 1 && (await p.title()).includes('Distrito Icoaraci'), 'sem internet o app ainda abre');
  await ctx.setOffline(false);
  confere(erros.length === 0, `sem erros de JavaScript ${erros.join(' | ')}`);

  // Celular: o mapa abre no "miolo" das congregações, acima do painel (não o distrito inteiro)
  {
    let k = 0; const longe = [[-1.255, -48.44], [-1.36, -48.49]];
    const est = { ...estadoInicial, sessao: null, congregacoes: estadoInicial.congregacoes.map((c, i) => ({ ...c,
      lat: longe[i] ? longe[i][0] : -1.29 - ((++k * 37) % 23) * 0.001, lng: longe[i] ? longe[i][1] : -48.475 + ((k * 53) % 19) * 0.001 })) };
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await cx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
    await cx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://simulado.supabase.co',supabaseAnonKey:'anon'};", contentType: 'text/javascript' }));
    await cx.addInitScript((e) => { localStorage.setItem('supabase-simulado', JSON.stringify(e)); }, est);
    const q = await cx.newPage(); const errC = []; q.on('pageerror', (e) => errC.push(e.message));
    await q.goto(BASE); await q.fill('#login-email', 'admin@teste'); await q.fill('#login-senha', 'segredo1'); await q.click('#btn-login');
    await q.waitForSelector('#tela-inicio:not([hidden])'); await q.evaluate(() => { location.hash = '#mapa'; }); await q.waitForTimeout(2500);
    const r = await q.evaluate(() => {
      const mapa = document.querySelector('#mapa').getBoundingClientRect(), painel = document.querySelector('#painel').getBoundingClientRect();
      const vis = [...document.querySelectorAll('.leaflet-marker-icon .marcador')].map((m) => m.getBoundingClientRect())
        .filter((x) => x.bottom > mapa.top && x.bottom < Math.min(mapa.bottom, painel.top) && x.left > -5 && x.right < innerWidth + 5).length;
      const xs = [...document.querySelectorAll('.leaflet-marker-icon .marcador')].map((m) => m.getBoundingClientRect().left);
      return { vis, largura: Math.round(Math.max(...xs) - Math.min(...xs)) };
    });
    confere(r.vis >= 50, `celular: o mapa abre com a maioria das congregações à vista acima do painel (${r.vis} de ${est.congregacoes.length})`);
    confere(r.largura > 260, `celular: o mapa abre perto, com as congregações ocupando a largura da tela (${r.largura}px de 390)`);
    confere(errC.length === 0, `celular: sem erros de JavaScript ${errC.join(' | ')}`);
    await cx.close();
  }
  await b.close();
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nTODOS OS TESTES DE INTERFACE PASSARAM');
  process.exit(falhas.length ? 1 : 0);
})();
