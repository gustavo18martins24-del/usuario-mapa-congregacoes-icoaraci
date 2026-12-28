// Teste de ponta a ponta do Relatório Espiritual (Supabase simulado).
// Uso: servir o projeto em http://localhost:8081 e rodar: node testes/relatorio-espiritual.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const raiz = path.resolve(__dirname, '..');
const BASE = process.env.BASE || 'http://localhost:8081/';
const e = JSON.parse(fs.readFileSync(path.join(raiz, 'data/estrutura.json')));
let n = 0;
const estado = {
  sessao: null,
  usuarios: [{ id: 'a', email: 'adm@t', senha: 'segredo1' }, { id: 'b', email: 'edi@t', senha: 'segredo1' }],
  perfis: [{ id: 'a', email: 'adm@t', nome: 'Gustavo Martins', papel: 'admin' }, { id: 'b', email: 'edi@t', nome: 'Editor', papel: 'editor', area: 'Área 9' }],
  areas: e.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: a.nome === 'Área 14' ? 'Pr. Leandro Couto de Souza' : null, ordem: i })),
  congregacoes: e.areas.flatMap((a) => a.congregacoes.map((nome) => ({ id: `c${++n}`, nome, area: a.nome, sede_area: nome === a.sede, lat: null, lng: null }))),
};
// Conferência de 2025 (ano encerrado: status independentes da data de hoje)
const reg = [];
e.areas.forEach((a) => { for (let m = 1; m <= 12; m++) {
  let st = 'entregue';
  if (a.nome === 'Área 14' && [1, 3, 4, 5, 6, 7, 8, 9].includes(m)) st = 'nao_lancado';
  if (a.nome === 'Área 9' && [10].includes(m)) st = 'nao_lancado';
  if (a.nome === 'Manancial de Bênção' && m === 10) st = 'nao_lancado';
  reg.push({ area: a.nome, mes: m, status: st });
} });
reg.push({ area: 'Área 12', mes: 10, status: 'lancamento_incompleto', lancadas: ['Porta de Jerusalém'], faltando: ['Vale do Louvor', 'Castelo Forte'] });
reg.push({ area: 'Área 99', mes: 1, status: 'entregue' });
const conf2025 = { gerado_em: '2026-01-06T09:00:00-03:00', origem: 'selfmaster', ano: 2025, meses_conferidos: [...Array(12).keys()].map((i) => i + 1), registros: reg, nao_reconhecidas: ['IGREJA NOVA X'] };
const hojeT = new Date();
const anoAtual = hojeT.getMonth() === 0 ? hojeT.getFullYear() - 1 : hojeT.getFullYear();   // em janeiro o app ainda olha o ano anterior
// mês mais recente com prazo (dia 5 do mês seguinte) vencido, no ano de referência
let ultVencido = 1; for (let m = 12; m >= 1; m--) if (hojeT > new Date(anoAtual, m, 5, 23, 59, 59)) { ultVencido = m; break; }
const MESES_T = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const confAtual = { origem: 'selfmaster', ano: anoAtual, meses_conferidos: [1], registros: [{ area: 'Área 7', mes: 1, status: 'nao_lancado' }, { area: 'Área 1', mes: 1, status: 'entregue' }], nao_reconhecidas: [] };

const falhas = []; const confere = (ok, msg) => { console.log(`${ok ? '✅' : '❌'} ${msg}`); if (!ok) falhas.push(msg); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://x.supabase.co',supabaseAnonKey:'k'};", contentType: 'text/javascript' }));
  await ctx.addInitScript((s) => { if (!localStorage.getItem('supabase-simulado')) localStorage.setItem('supabase-simulado', JSON.stringify(s)); }, estado);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const p = await ctx.newPage(); const erros = []; p.on('pageerror', (x) => erros.push(x.message));
  const entrar = async (email) => { await p.goto(BASE); await p.waitForSelector('#tela-login:not([hidden]), #tela-inicio:not([hidden])');
    if (await p.isVisible('#tela-inicio')) { await p.locator('.btn-sair:visible').first().click(); await p.waitForTimeout(400); await p.goto(BASE); }
    await p.fill('#login-email', email); await p.fill('#login-senha', 'segredo1'); await p.click('#btn-login'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(800); };

  await entrar('adm@t');
  confere((await p.textContent('#ini-hoje')).includes('nenhuma conferência importada'), 'início sem conferência: pede para importar');
  await p.click('#ini-grade a[data-ir=relatorio]'); await p.waitForSelector('#tela-relatorio:not([hidden])');
  confere(await p.isVisible('#rel-vazio'), 'tela vazia antes da primeira importação');
  // importar 2025
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', JSON.stringify(conf2025)); await p.click('#imp-enviar'); await p.waitForTimeout(800);
  const res = await p.innerText('#imp-resultado');
  confere(/gravado/.test(res) && res.includes('Área 99') && res.includes('IGREJA NOVA X'), 'resumo: gravados, área inválida ignorada e nome não reconhecido');
  await p.click('#imp-fechar');
  confere(await p.$eval('.rel-mes.on b', (x) => x.textContent) === 'dez', 'ano encerrado abre em dezembro');
  await p.click('.rel-mes[data-mes="10"]'); await p.waitForTimeout(200);
  const COL = { 1: 'atr', 2: 'inc', 3: 'prazo', 4: 'ok' };
  const col = async (i) => p.$$eval(`.rel-col[data-k=${COL[i]}] .rel-card`, (cs) => cs.map((c) => c.dataset.area));
  const atr = await col(1), inc = await col(2), ok = await col(4);
  confere(await p.locator('.rel-col[data-k=prazo]').count() === 0, 'coluna vazia ("No prazo") não aparece');
  confere(!(await p.$eval('.rel-ok', (d) => d.open)) && (await p.textContent('.rel-ok summary')).includes('Ver as 32 áreas'), 'Entregues vem fechada ("Ver as 32 áreas")');
  await p.click('.rel-ok summary'); await p.waitForTimeout(150);
  confere(await p.isVisible('.rel-card[data-area="Área 1"]'), 'abrir Entregues mostra as áreas');
  await p.click('.rel-ok summary'); await p.waitForTimeout(150);
  confere(atr.includes('Área 9') && atr.includes('Manancial de Bênção') && atr.length === 2, `outubro: atrasadas = Área 9 e Manancial (${atr.join(', ')})`);
  confere(inc.length === 1 && inc[0] === 'Área 12', 'outubro: Área 12 em "conferir lançamento"');
  confere(ok.length === 32, `outubro: 32 entregues (${ok.length})`);
  confere(await p.locator('.rel-card[data-area="Manancial de Bênção"] [data-rel=cobrar]').count() === 0, 'Manancial sem botão Cobrar');
  confere((await p.textContent('.rel-card[data-area="Área 14"] .rel-deve')).trim() === 'deve 8', 'Área 14 deve 8 meses (incompleto não conta)');
  confere((await p.getAttribute('.rel-card[data-area="Área 14"] .rel-deve', 'class')).includes(' ve'), 'Área 14 com selo vermelho (6+)');
  // cobrança
  await p.click('.rel-mes[data-mes="1"]'); await p.waitForTimeout(200);
  await p.click('.rel-card[data-area="Área 14"] [data-rel=cobrar]');
  const txt = await p.inputValue('#cob-texto');
  confere(txt.includes('Pr. Leandro Couto de Souza') && txt.includes('janeiro, março, abril, maio, junho, julho, agosto e setembro de 2025') && txt.includes('Céu de Luz'), 'mensagem de cobrança com supervisor, meses e congregações');
  confere((await p.getAttribute('#cob-whatsapp', 'href')).startsWith('https://wa.me/?text='), 'link do WhatsApp com a mensagem');
  await p.click('#cob-copiar'); await p.waitForTimeout(200); confere((await p.textContent('#cob-msg')).length > 0, 'copiar dá retorno');
  await p.click('#cob-fechar');
  // conferir
  await p.click('.rel-mes[data-mes="10"]'); await p.click('.rel-card[data-area="Área 12"] [data-rel=ver]');
  confere((await p.textContent('#conf-detalhe')).includes('Castelo Forte'), 'conferir mostra as congregações faltando');
  await p.click('#conf-entregue'); await p.waitForTimeout(500);
  confere((await col(4)).includes('Área 12'), 'marcar à mão: Área 12 vai para Entregues');
  await p.click('.rel-col[data-k=ok] .rel-ok summary'); await p.waitForTimeout(150);
  await p.click('.rel-card[data-area="Área 12"] [data-rel=desmarcar]'); await p.waitForTimeout(500);
  confere((await col(1)).includes('Área 12'), 'desmarcar: Área 12 volta a atrasada');
  // reimportar substitui (upsert)
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', JSON.stringify(conf2025)); await p.click('#imp-enviar'); await p.waitForTimeout(800); await p.click('#imp-fechar');
  const s1 = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).relatorios_espirituais.length);
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', JSON.stringify(conf2025)); await p.click('#imp-enviar'); await p.waitForTimeout(800); await p.click('#imp-fechar');
  const s2 = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')).relatorios_espirituais.length);
  confere(s1 === s2, `reimportar não duplica (${s1} → ${s2})`);
  // ano atual → Para hoje
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', JSON.stringify(confAtual)); await p.click('#imp-enviar'); await p.waitForTimeout(800); await p.click('#imp-fechar');
  await p.click('.voltar-inicio'); await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(600);
  const hoje = await p.textContent('#ini-hoje');
  confere(/áreas? com Relatório Espiritual atrasado/.test(hoje), 'início: "Para hoje" mostra áreas com relatório atrasado');
  confere((await p.textContent('#ini-grade a[data-ir=relatorio]')).includes('áreas em dia'), 'cartão do relatório com o resumo do ano');
  // Meses que a conferência não cobriu: não viram atraso
  if (ultVencido > 1) {
    confere(hoje.includes(`de ${MESES_T[ultVencido - 1]}: conferência ainda não importada`), `início avisa que ${MESES_T[ultVencido - 1]} ainda não foi conferido`);
    await p.goto(BASE + '#relatorio'); await p.waitForSelector('#tela-relatorio:not([hidden])'); await p.waitForTimeout(500);
    await p.click(`.rel-mes[data-mes="${ultVencido}"]`); await p.waitForTimeout(300);
    confere((await p.textContent('#rel-colunas')).includes('ainda não foi conferido') && (await p.textContent(`.rel-mes[data-mes="${ultVencido}"]`)).includes('a conferir'), 'mês não conferido: aviso em vez de 33 áreas atrasadas');
    await p.click('.rel-mes[data-mes="1"]'); await p.waitForTimeout(300);
    const deve7 = (await p.textContent('.rel-card[data-area="Área 7"] .rel-deve').catch(() => '')).trim();
    confere(deve7 === 'deve 1', `Área 7 deve só janeiro, o único mês conferido (${deve7})`);
  }
  await p.screenshot({ path: path.join(process.argv[2] || '.', 'teste-rel-inicio.png') });
  // busca
  await p.goto(BASE + '#relatorio'); await p.waitForSelector('#tela-relatorio:not([hidden])'); await p.selectOption('#rel-ano', '2025'); await p.waitForTimeout(400);
  await p.fill('#rel-busca', 'shekinah'); await p.waitForTimeout(200);
  let vis = await p.$$eval('.rel-card', (cs) => cs.map((c) => c.dataset.area));
  confere(vis.length === 1 && vis[0] === 'Área 2' && (await p.textContent('.rel-achou')).includes('Shekinah'), `busca por congregação mostra a área (${vis.join(', ')})`);
  await p.fill('#rel-busca', 'leandro'); await p.waitForTimeout(200);
  vis = await p.$$eval('.rel-card', (cs) => cs.map((c) => c.dataset.area));
  confere(vis.length === 1 && vis[0] === 'Área 14', 'busca por supervisor');
  await p.fill('#rel-busca', 'zzzz'); await p.waitForTimeout(200);
  confere((await p.textContent('#rel-colunas')).includes('Nenhuma área encontrada'), 'busca sem resultado: mensagem');
  await p.fill('#rel-busca', '');
  // JSON inválido
  await p.goto(BASE + '#relatorio'); await p.waitForSelector('#tela-relatorio:not([hidden])');
  await p.click('#rel-btn-importar'); await p.fill('#imp-texto', '{ isso não é json'); await p.click('#imp-enviar'); await p.waitForTimeout(300);
  confere((await p.textContent('#imp-resultado')).includes('não é um JSON válido'), 'JSON inválido: mensagem clara');
  // base de membros escolhida aqui por engano: avisa e não mostra os dados pessoais na caixa
  await p.setInputFiles('#imp-arquivo', { name: 'membros_adi_consolidado.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ registros: [{ codigo: '1', nome: 'Pessoa Fictícia', cpf: '52998224725', foto_salva: 'x.jpeg' }] })) });
  await p.waitForTimeout(400);
  confere((await p.textContent('#imp-resultado')).includes('Importar base do Selfmaster') && (await p.inputValue('#imp-texto')) === '',
    'base de membros na conferência: aviso para usar o cartão certo, sem mostrar os dados');
  await p.click('#imp-fechar');
  // editor não acessa
  await entrar('edi@t');
  confere(await p.locator('#ini-grade a[data-ir=relatorio]').count() === 0, 'editor não vê o cartão do relatório');
  await p.goto(BASE + '#relatorio'); await p.waitForTimeout(1200);
  confere(!(await p.isVisible('#tela-relatorio')), 'editor não abre #relatorio pelo endereço');
  confere(erros.length === 0, `sem erros de JavaScript ${erros.join(' | ')}`);
  await b.close();
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nRELATÓRIO ESPIRITUAL: TODOS OS TESTES PASSARAM');
  process.exit(falhas.length ? 1 : 0);
})();
