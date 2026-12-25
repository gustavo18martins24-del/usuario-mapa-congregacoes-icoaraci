// Segurança: põe código HTML/JS em TODOS os campos de texto (congregações, áreas, usuários, membros, relatório)
// e percorre as telas. Nada pode ser executado. Uso: servir o projeto e rodar: node testes/injecao.js [pasta-das-capturas]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const raiz = path.resolve(__dirname, '..');
const BASE = process.env.BASE || 'http://localhost:8080/';
const e = JSON.parse(fs.readFileSync(path.join(raiz, 'data/estrutura.json')));
const P = (k) => `<img src=x onerror="(window.__x=window.__x||[]).push('${k}')"><svg onload="(window.__x=window.__x||[]).push('${k}s')">'"&`;
let n = 0;
const estado = {
  sessao: null,
  usuarios: [{ id: 'a', email: 'adm@t', senha: 'segredo1' }, { id: 'p', email: 'pend@t', senha: 'segredo1' }],
  perfis: [{ id: 'a', email: 'adm@t', nome: 'Admin ' + P('perfil-admin'), papel: 'admin' }, { id: 'p', email: 'pend@t', nome: P('perfil-pendente'), papel: 'pendente' }],
  areas: e.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: P('responsavel'), ordem: i })),
  congregacoes: e.areas.flatMap((a) => a.congregacoes.map((nome) => ({ id: `c${++n}`, nome: n === 5 ? `Igreja ${P('nome-cong')}` : nome, area: a.nome, sede_area: nome === a.sede,
    lat: -1.27 - (n % 12) * 0.006, lng: -48.49 + Math.floor(n / 12) * 0.006, dirigente: P('dirigente'), bairro: P('bairro'), localidade: P('localidade'), endereco: P('endereco'), observacoes: P('obs') }))),
};
const base = { registros: [
  { codigo: '1', nome: P('m-nome'), mae: P('m-mae'), pai: P('m-pai'), profissao: P('m-prof'), congregacao: P('m-cong-origem'), situacao: P('m-sit'), tipopessoa: 'MEMBRO',
    cargo: P('m-cargo'), departamento: P('m-depto'), endereco: P('m-end'), bairro: P('m-bairro'), fonezap: '91988887777', email: 'x@y', naturalidade: P('m-nat'),
    datanascimento: '01/01/1980', databatismo: '01/01/2000', localbatismo: P('m-localbat'), diacono: '01/01/2005' },
  { codigo: '2', nome: 'Pessoa Dois', congregacao: 'BETANIA', situacao: 'ATIVO', tipopessoa: 'MEMBRO', datanascimento: '01/01/1980' },
] };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'injecao-')); const arq = path.join(dir, 'base.json'); fs.writeFileSync(arq, JSON.stringify(base));
const ano = new Date().getFullYear();
const conf = { origem: 'selfmaster', ano, meses_conferidos: [1], registros: [{ area: 'Área 12', mes: 1, status: 'lancamento_incompleto', lancadas: [P('rel-lancada')], faltando: [P('rel-faltando')] },
  { area: 'Área 7', mes: 1, status: 'nao_lancado' }], nao_reconhecidas: [P('rel-naorec')] };

(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://x.supabase.co',supabaseAnonKey:'k'};", contentType: 'text/javascript' }));
  await ctx.addInitScript((s) => { if (!localStorage.getItem('supabase-simulado')) localStorage.setItem('supabase-simulado', s); }, JSON.stringify(estado));
  const p = await ctx.newPage(); p.setDefaultTimeout(4000); const erros = []; p.on('pageerror', (x) => erros.push(x.message)); p.on('dialog', (d) => d.accept());
  const ir = async (r) => { await p.evaluate((x) => { location.hash = x; }, r); await p.waitForTimeout(1000); };
  const clicarTudo = async (sel) => { for (const el of await p.$$(sel)) { if (await el.isVisible()) { await el.click().catch(() => {}); await p.waitForTimeout(250); } } };
  await p.goto(BASE); await p.fill('#login-email', 'adm@t'); await p.fill('#login-senha', 'segredo1'); await p.click('#btn-login'); await p.waitForTimeout(2000);
  await ir('#admin/importar'); await p.setInputFiles('#mb-arquivo', arq);
  await p.waitForFunction(() => /Pronto|Não foi possível/.test(document.querySelector('#mb-imp-txt')?.textContent || ''), null, { timeout: 15000 });
  console.log('importação:', await p.textContent('#mb-imp-txt'));
  await p.waitForTimeout(3000);
  await ir('#membros/triagem'); await clicarTudo('[data-pend]'); await ir('#membros/triagem');
  // ficha com todas as abas
  await ir('#membros/1');
  for (const a of ['dados', 'igreja', 'historico', 'funcoes', 'alteracoes']) { await p.click(`[data-aba=${a}]`).catch(() => {}); await p.waitForTimeout(300); }
  await p.click('#mb-editar').catch(() => {}); await p.waitForTimeout(400);
  await p.fill('#mb-dlg [name=observacoes]', P('m-obs-editada')).catch(() => {});
  await p.click('#mb-dlg button[type=submit]').catch(() => {}); await p.waitForTimeout(800);
  for (const a of ['alteracoes', 'historico']) { await p.click(`[data-aba=${a}]`).catch(() => {}); await p.waitForTimeout(300); }
  await ir('#membros'); await p.click('#mb-filtros-btn').catch(() => {}); await p.waitForTimeout(300);
  await p.fill('#mb-q', P('busca')); await p.waitForTimeout(800); await p.fill('#mb-q', '');
  // relatório
  await ir('#relatorio');
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', JSON.stringify(conf)); await p.click('#imp-enviar'); await p.waitForTimeout(800); await p.click('#imp-fechar').catch(() => {});
  await clicarTudo('.rel-mes'); await p.click('.rel-mes[data-mes="1"]').catch(() => {});
  await clicarTudo('[data-rel=ver]'); await p.keyboard.press('Escape');
  await p.click('.rel-card [data-rel=cobrar]').catch(() => {}); await p.waitForTimeout(300); await p.click('#cob-fechar').catch(() => {});
  await p.fill('#rel-busca', P('relbusca')).catch(() => {}); await p.waitForTimeout(400);
  // usuários, início
  await ir('#admin/usuarios'); await ir('#admin/importar'); await ir('#admin/congregacoes'); await ir('#inicio');
  // mapa: lista, ficha da congregação (todas as abas), análise, cadastro
  await ir('#mapa'); await p.waitForTimeout(1500);
  await p.$$eval('#lista details', (ds) => ds.forEach((d) => { d.open = true; }));
  for (const li of (await p.$$('#lista li[data-id]')).slice(0, 6)) { await li.click().catch(() => {}); await p.waitForTimeout(900); await clicarTudo('.popup-ficha [data-fx]'); }
  await p.fill('#busca', 'Igreja'); await p.waitForTimeout(400);
  await p.$$eval('#lista details', (ds) => ds.forEach((d) => { d.open = true; }));
  await p.locator('#lista li[data-id]').first().click().catch(() => {}); await p.waitForTimeout(900); await clicarTudo('.popup-ficha [data-fx]');
  if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'injecao-popup.png') });
  await p.click('#abas-principais [data-aba=analise]'); await p.$$eval('#aba-analise details', (ds) => ds.forEach((d) => { d.open = true; }));
  await clicarTudo('#btn-sedes, #btn-vizinhos, #btn-estudo'); await p.waitForTimeout(1500);
  await p.click('#abas-principais [data-aba=cadastro]'); await p.waitForTimeout(800);
  await p.$$eval('#aba-cadastro details', (ds) => ds.forEach((d) => { d.open = true; }));
  await p.locator('#so-pendentes').uncheck().catch(() => {}); await p.waitForTimeout(600);
  // passar o mouse nos marcadores (tooltips)
  for (const m of (await p.$$('.leaflet-marker-icon')).slice(0, 15)) { await m.hover().catch(() => {}); await p.waitForTimeout(80); }
  // impressão
  const [nova] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), p.click('.botao-imprimir').catch(() => {})]);
  let xImp = [];
  if (nova) { await nova.waitForTimeout(4000); xImp = await nova.evaluate(() => window.__x || []); await nova.close(); }
  // pendente
  const x = await p.evaluate(() => window.__x || []);
  await ir('#inicio'); await p.locator('.btn-sair:visible').first().click().catch(() => {}); await p.waitForTimeout(500);
  await p.goto(BASE); await p.fill('#login-email', 'pend@t'); await p.fill('#login-senha', 'segredo1'); await p.click('#btn-login'); await p.waitForTimeout(1500);
  const xp = await p.evaluate(() => window.__x || []);
  const exec = [...new Set([...x, ...xImp, ...xp])];
  console.log(`${exec.length ? '❌' : '✅'} nenhum código injetado foi executado${exec.length ? ': ' + exec.join(', ') : ''}`);
  console.log(`${erros.length ? '❌' : '✅'} sem erros de JavaScript ${erros.join(' | ')}`);
  await b.close();
  if (exec.length || erros.length) { console.log('\nINJEÇÃO: FALHOU'); process.exit(1); }
  console.log('\nINJEÇÃO: TODOS OS TESTES PASSARAM');
})();
