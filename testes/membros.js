// Teste de interface do cadastro de membros com o Supabase simulado e pessoas FICTÍCIAS.
// Uso: servir a pasta do projeto em http://localhost:8080 e rodar: node testes/membros.js [pasta-das-capturas]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const raiz = path.resolve(__dirname, '..');
const BASE = 'http://localhost:8080/';
const SAIDA = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'membros-'));
const estrutura = JSON.parse(fs.readFileSync(path.join(raiz, 'data/estrutura.json')));
let n = 0;
const estadoInicial = {
  sessao: null,
  usuarios: [{ id: 'u-admin', email: 'admin@teste', senha: 'segredo1' }, { id: 'u-ed', email: 'ed6@teste', senha: 'segredo2' }, { id: 'u-lei', email: 'leitor@teste', senha: 'segredo3' }],
  perfis: [{ id: 'u-admin', email: 'admin@teste', nome: 'Pr. Administrador', papel: 'admin', area: null, criado_em: '2026-01-01' },
           { id: 'u-ed', email: 'ed6@teste', nome: 'Líder da Área 6', papel: 'editor', area: 'Área 6', criado_em: '2026-01-02' },
           { id: 'u-lei', email: 'leitor@teste', nome: 'Leitor', papel: 'leitor', area: null, criado_em: '2026-01-03' }],
  areas: estrutura.areas.map((a, i) => ({ nome: a.nome, setor: a.setor, responsavel: `Responsável ${a.nome}`, ordem: i })),
  congregacoes: estrutura.areas.flatMap((a) => a.congregacoes.map((nome) => ({ id: `c${++n}`, nome, area: a.nome, sede_area: nome === a.sede, lat: null, lng: null }))),
};
// Base no formato do Selfmaster (pessoas inventadas).
const reg = (o) => ({ codigo: '0', nome: '', datanascimento: '', sexo: 'FEMININO', cpf: '', congregacao: 'BETANIA', situacao: 'ATIVO', tipopessoa: 'MEMBRO', cargo: '', departamento: '', ...o });
const base = { origem: 'teste', registros: [
  reg({ codigo: '101', nome: 'João Fictício da Silva', sexo: 'MASCULINO', datanascimento: '10/02/1980', cpf: '529.982.247-25', cargo: 'DIACONO', diacono: '05/05/2010', databatismo: '01/01/2000', localbatismo: 'Templo Central', fonezap: '(91) 98888-7777', mae: 'Maria Inventada' }),
  reg({ codigo: '102', nome: 'Ana Exemplo Souza', datanascimento: '30/05/1901', congregacao: 'MARANATA', departamento: 'MULHERES' }),
  reg({ codigo: '103', nome: 'Pedro Teste Lima', sexo: 'MASCULINO', datanascimento: '01/01/1990', congregacao: 'NOME ANTIGO', tipopessoa: 'CONGREGADO' }),
  reg({ codigo: '104', nome: 'Rita Modelo Alves', datanascimento: '02/03/1975', congregacao: 'NOME ANTIGO', situacao: 'DESCONHECIDO' }),
  reg({ codigo: '105', nome: 'Carlos Demo Reis', sexo: 'MASCULINO', datanascimento: '01/01/1970', cpf: '111.444.777-35', congregacao: 'ALFA' }),
  reg({ codigo: '106', nome: 'Carla Demo Reis', datanascimento: '05/06/1972', cpf: '111.444.777-35', congregacao: 'RIO DE AGUA VIVA', situacao: 'MUDANÇA' }),
  reg({ codigo: '107', nome: 'ÁGAPE Antiga', datanascimento: '05/06/1972', congregacao: 'ÁGAPE' }),
] };
const arqBase = path.join(SAIDA, 'base-ficticia.json');
fs.writeFileSync(arqBase, JSON.stringify(base));

const falhas = [];
const confere = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) falhas.push(msg); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 860 } });
  await ctx.route('**/vendor/supabase.js', (r) => r.fulfill({ path: path.join(__dirname, 'supabase-simulado.js'), contentType: 'text/javascript' }));
  await ctx.route('**/js/config.js', (r) => r.fulfill({ body: "window.CONFIG={supabaseUrl:'https://simulado.supabase.co',supabaseAnonKey:'anon'};", contentType: 'text/javascript' }));
  await ctx.addInitScript((e) => { if (!localStorage.getItem('supabase-simulado')) localStorage.setItem('supabase-simulado', JSON.stringify(e)); }, estadoInicial);
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  p.on('dialog', (d) => d.accept());
  const estado = () => p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado')));
  const entrar = async (email, senha) => {
    await p.goto(BASE); await p.waitForSelector('#tela-login:not([hidden])');
    await p.fill('#login-email', email); await p.fill('#login-senha', senha); await p.click('#btn-login');
    await p.waitForSelector('#tela-inicio:not([hidden])'); await p.waitForTimeout(1200);
  };
  const sair = async () => { await p.goto(BASE + '#inicio'); await p.waitForTimeout(400); await p.locator('.btn-sair:visible').first().click(); await p.waitForTimeout(500); };
  const ir = async (rota) => { await p.evaluate((r) => { location.hash = r; }, rota); await p.waitForTimeout(700); };
  const buscar = async (t) => { await p.fill('#mb-q', t); await p.waitForTimeout(700); };
  const nomesLista = () => p.$$eval('.mb-linha .mb-pessoa b', (xs) => xs.map((x) => x.textContent));

  // ---------- Admin ----------
  await entrar('admin@teste', 'segredo1');
  const ordem = await p.$$eval('#ini-grade .ini-card h3', (xs) => xs.map((x) => x.textContent));
  confere(ordem[0] === 'Membros' && ordem[1] === 'Relatório Espiritual' && ordem[2] === 'Mapa das Congregações', `início: ordem Membros, Relatório, Mapa (${ordem.slice(0, 4).join(', ')})`);
  confere(!(await p.textContent('#ini-grade')).includes('Cadastro e transferências'), 'cartão "Membros – Em breve" saiu');
  confere((await p.textContent('#ini-hoje')).includes('Base de membros ainda não importada'), '"Para hoje" avisa que falta importar a base');

  await p.click('#ini-grade a[data-ir=membros]'); await p.waitForSelector('#tela-membros:not([hidden])'); await p.waitForTimeout(600);
  confere(await p.isVisible('#mb-q') && await p.isHidden('#mb-filtros'), 'lista: só a busca e o botão Filtros (painel fechado)');
  confere((await p.textContent('#mb-lista')).includes('ainda não foi importada'), 'lista vazia leva à importação');

  // Importação no navegador (Administração › Importações)
  await ir('#admin/importar');
  await p.setInputFiles('#mb-arquivo', arqBase);
  await p.waitForFunction(() => /Pronto|Não foi possível/.test(document.querySelector('#mb-imp-txt')?.textContent || ''), null, { timeout: 15000 });
  const txtImp = await p.textContent('#mb-imp-txt');
  confere(txtImp.includes('Pronto: 7 fichas, 1 funções e 1 eventos'), `importação: ${txtImp}`);
  let s = await estado();
  const m = (c) => s.membros.find((x) => x.codigo === c);
  const betania = s.congregacoes.find((c) => c.nome === 'Betânia').id;
  confere(m(101).congregacao_id === betania && m(101).cargo === 'DIÁCONO' && m(101).cpf === '52998224725' && m(101).data_nascimento === '1980-02-10', 'ficha normalizada (congregação sem acento casou, cargo, CPF, data ISO)');
  confere(m(102).revisar.includes('nascimento_suspeito') && m(104).revisar.includes('situacao_desconhecida') && m(105).revisar.includes('cpf_repetido'), 'pendências de triagem marcadas');
  confere(m(107).congregacao_id === null && m(107).revisar.includes('congregacao_nao_reconhecida'), 'congregação retirada (Ágape) fica para triagem');
  confere(s.membros_alteracoes.length === 0, 'importação não conta como alteração feita no app');

  await p.waitForTimeout(2800);   // a área de importações se redesenha sozinha
  confere((await p.textContent('#adm-membros')).includes('60') || (await p.textContent('#adm-membros')).includes('fichas'), 'Importações mostra os números depois de importar');
  await ir('#membros/triagem');
  confere((await p.textContent('#tela-membros')).includes('NOME ANTIGO'), 'triagem lista congregação não reconhecida');
  await p.screenshot({ path: path.join(SAIDA, 'm1-triagem.png') });

  // Lista, busca e filtros
  await ir('#membros');
  confere((await p.textContent('#mb-resumo')).includes('5 fichas'), `lista abre com os ativos (${await p.textContent('#mb-resumo')})`);
  await buscar('joao');
  confere((await nomesLista()).join() === 'João Fictício da Silva', 'busca sem acento: "joao" acha João');
  await buscar('101');
  confere((await nomesLista()).join() === 'João Fictício da Silva', 'busca pelo código');
  await buscar('529.982.247-25');
  confere((await nomesLista()).join() === 'João Fictício da Silva', 'busca pelo CPF');
  await buscar('maria inventada');
  confere((await nomesLista()).join() === 'João Fictício da Silva', 'busca pelo nome da mãe');
  await buscar('');
  await p.click('#mb-filtros-btn');
  confere(await p.isVisible('#mb-filtros') && await p.locator('#mb-filtros select').count() === 8, 'todos os filtros num só painel (8)');
  await p.selectOption('[data-f=situacao]', ''); await p.waitForTimeout(500);
  confere((await p.textContent('#mb-resumo')).includes('7 fichas') && (await p.textContent('#mb-nfiltros')) === '1', 'filtro situação "todas" + contador no botão');
  await p.selectOption('[data-f=area]', 'Área 6'); await p.waitForTimeout(500);
  confere((await nomesLista()).sort().join() === 'Carla Demo Reis,Carlos Demo Reis,João Fictício da Silva', 'filtro por área');
  confere((await p.textContent('#mb-chips')).includes('Área 6'), 'filtro valendo aparece como etiqueta abaixo da busca');
  const idCong = (nome) => estadoInicial.congregacoes.find((c) => c.nome === nome).id;
  await p.selectOption('[data-f=cong]', idCong('Betânia')); await p.waitForTimeout(600);
  confere((await nomesLista()).join() === 'João Fictício da Silva' && await p.inputValue('[data-f=cong]') === idCong('Betânia'), `filtro por congregação (${(await nomesLista()).join()})`);
  await p.selectOption('[data-f=situacao]', 'ATIVO'); await p.waitForTimeout(500);
  const dicaF = await p.textContent('#mb-dica-filtro');
  confere(await p.isVisible('#mb-dica-filtro') && dicaF.includes('só fichas ativas') && /ainda não est(á|ão) ligadas?/.test(dicaF), `filtro de congregação explica quem não aparece ("${dicaF.replace(/\s+/g, ' ').slice(0, 90)}…")`);
  await p.click('#mb-ver-todas'); await p.waitForTimeout(600);
  confere(await p.inputValue('[data-f=situacao]') === '' && !(await p.textContent('#mb-dica-filtro')).includes('só fichas ativas'), '"Ver todas as situações" tira o filtro de ativos');
  await p.selectOption('[data-f=cong]', ''); await p.waitForTimeout(500);
  await p.click('#mb-chips [data-tirar=area]'); await p.waitForTimeout(500);
  confere(await p.inputValue('[data-f=area]') === '' && !(await p.textContent('#mb-chips')).includes('Área 6'), '× na etiqueta tira o filtro');
  confere(await p.isHidden('#mb-dica-filtro'), 'sem filtro de lugar, sem explicação');
  // Respostas lentas não desenham por cima da tela atual
  await p.evaluate(() => { location.hash = '#membros/101'; setTimeout(() => { location.hash = '#membros'; }, 5); }); await p.waitForTimeout(1200);
  confere(await p.isVisible('#mb-q') && !(await p.isVisible('#mb-editar')), 'abrir ficha e voltar rápido: fica na lista');
  await p.evaluate(() => { location.hash = '#membros/triagem'; setTimeout(() => { location.hash = '#membros/101'; }, 5); }); await p.waitForTimeout(1200);
  confere(await p.isVisible('#mb-editar') && !(await p.isVisible('#mb-arquivo')), 'triagem e ficha em seguida: fica na ficha');
  await p.evaluate(() => { location.hash = '#membros/0101'; }); await p.waitForTimeout(900);
  confere(p.url().endsWith('#membros/101') && await p.isVisible('#mb-editar'), 'endereço com zero à esquerda abre a ficha');
  await p.evaluate(() => { location.hash = '#membros'; }); await p.waitForTimeout(700);
  await p.selectOption('[data-f=area]', 'Área 6'); await p.waitForTimeout(500);
  await p.selectOption('[data-f=revisar]', 'cpf_repetido'); await p.waitForTimeout(500);
  confere((await nomesLista()).length === 2, 'filtro por pendência');
  await p.click('#mb-limpar'); await p.waitForTimeout(500);
  confere((await p.textContent('#mb-resumo')).includes('5 fichas'), 'limpar volta ao padrão');
  await p.screenshot({ path: path.join(SAIDA, 'm2-lista.png') });

  // Ficha
  await p.click('.mb-linha:has-text("João Fictício")'); await p.waitForTimeout(800);
  confere((await p.textContent('.mb-cod')).includes('Código 101'), 'ficha mostra o código travado');
  confere((await p.textContent('#mb-aba')).includes('***.982.247-**'), 'CPF aparece mascarado');
  await p.click('#mb-cpf-ver');
  confere((await p.textContent('#mb-cpf')) === '529.982.247-25', '"mostrar" revela o CPF');
  confere(await p.locator('.mb-zap').count() === 1, 'link do WhatsApp');
  await p.screenshot({ path: path.join(SAIDA, 'm3-ficha.png') });
  await p.click('[data-aba=historico]');
  confere((await p.textContent('#mb-aba')).includes('Batismo nas águas'), 'histórico vindo do Selfmaster');
  await p.click('[data-aba=funcoes]');
  confere((await p.textContent('#mb-aba')).includes('DIÁCONO'), 'função vinda do Selfmaster');

  // Ficha limpa: vazios numa linha só; lápis edita só aquele bloco
  await p.click('[data-aba=dados]'); await p.waitForTimeout(200);
  confere(!(await p.textContent('#mb-aba')).includes('—') && (await p.textContent('#mb-aba')).includes('Sem dados:'), 'ficha não mostra traços: campos vazios ficam em "Sem dados"');
  await p.click('[data-editar-grupo=documentos]'); await p.waitForSelector('#mb-dlg[open]');
  confere(await p.locator('#mb-dlg [name=cpf]').count() === 1 && await p.locator('#mb-dlg [name=nome]').count() === 0, 'lápis de Documentos abre só os documentos');
  await p.fill('#mb-dlg [name=rg]', '1234567'); await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(800);
  s = await estado();
  confere(s.membros.find((x) => x.codigo === 101).rg === '1234567' && s.membros_alteracoes.filter((a) => a.codigo === 101).map((a) => a.campo).join() === 'rg', 'salvar um bloco grava só o que mudou (RG)');
  await p.click('[data-editar-grupo=documentos]'); await p.waitForSelector('#mb-dlg[open]');
  await p.fill('#mb-dlg [name=rg]', ''); await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(800);
  s = await estado();
  await p.evaluate(() => { const e = JSON.parse(localStorage.getItem('supabase-simulado')); e.membros_alteracoes = []; localStorage.setItem('supabase-simulado', JSON.stringify(e)); });
  await p.reload(); await p.waitForTimeout(1500);

  // Editar: transferir e mudar situação
  await p.click('#mb-editar'); await p.waitForSelector('#mb-dlg[open]');
  const portaVitoria = s.congregacoes.find((c) => c.nome === 'Porta da Vitória').id;
  await p.selectOption('#mb-dlg [name=congregacao_id]', portaVitoria);
  await p.fill('#mb-dlg [name=profissao]', 'Professor');
  const cpfAntes = await p.inputValue('#mb-dlg [name=cpf]');
  await p.fill('#mb-dlg [name=cpf]', '529.982.247-26');   // um dígito trocado
  await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(400);
  confere(await p.isVisible('#mb-dlg[open]') && (await p.textContent('#mb-dlg-msg')).includes('CPF inválido'), 'CPF com dígito errado não é salvo');
  await p.fill('#mb-dlg [name=cpf]', cpfAntes);
  await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(900);
  s = await estado();
  const alt = s.membros_alteracoes.filter((a) => a.codigo === 101).map((a) => a.campo).sort();
  confere(alt.join() === 'congregacao_id,profissao', `só os campos mudados vão para o log (${alt.join()})`);
  confere(s.membros_historico.some((h) => h.codigo === 101 && h.tipo === 'TRANSFERÊNCIA'), 'transferência entra no histórico');
  await p.click('[data-aba=alteracoes]');
  confere((await p.textContent('#mb-aba')).includes('Porta da Vitória') && (await p.textContent('#mb-aba')).includes('Pr. Administrador'), 'aba Alterações mostra quem mudou e o quê');

  // Funções: encerrar a do Selfmaster e adicionar a nova
  await p.click('[data-aba=funcoes]');
  await p.click('[data-acao=encerrar]'); await p.waitForSelector('#mb-dlg[open]');
  await p.fill('#mb-dlg [name=fim]', '2024-12-31'); await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(700);
  await p.click('#mb-fn-nova'); await p.waitForSelector('#mb-dlg[open]');
  await p.selectOption('#mb-dlg [name=funcao]', 'PRESBÍTERO'); await p.fill('#mb-dlg [name=inicio]', '2025-01-05');
  await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(700);
  s = await estado();
  const fns = s.membros_funcoes.filter((f) => f.codigo === 101);
  confere(fns.length === 2 && fns.find((f) => f.funcao === 'DIÁCONO').fim === '2024-12-31' && fns.find((f) => f.funcao === 'PRESBÍTERO' && !f.fim), 'diácono encerrado e presbítero atual');
  confere((await p.textContent('#mb-aba')).includes('PRESBÍTERO'), 'aba Funções atualizada');

  // Registrar evento
  await p.click('[data-aba=historico]'); await p.click('#mb-ev-abrir');
  await p.fill('#mb-ev-form [name=data]', '2025-03-01'); await p.selectOption('#mb-ev-form [name=tipo]', 'OUTRO');
  await p.fill('#mb-ev-form [name=descricao]', 'Consagrado na convenção'); await p.click('#mb-ev-form button[type=submit]'); await p.waitForTimeout(700);
  confere((await p.textContent('#mb-aba')).includes('Consagrado na convenção'), 'evento registrado no histórico');

  // Pendência resolvida
  await ir('#membros/102');
  await p.click('[data-resolver=nascimento_suspeito]'); await p.waitForTimeout(700);
  s = await estado();
  confere(!m(102).revisar.includes('nascimento_suspeito'), 'botão "Resolvido" tira a pendência');

  // Triagem: ligar nome antigo
  await ir('#membros/triagem'); await p.waitForTimeout(400);
  const linhaTri = p.locator('.mb-tri tr', { hasText: 'NOME ANTIGO' });
  await linhaTri.locator('select').selectOption(betania); await linhaTri.locator('button').click(); await p.waitForTimeout(900);
  s = await estado();
  confere(m(103).congregacao_id === betania && m(104).congregacao_id === betania && !m(103).revisar.includes('congregacao_nao_reconhecida'), 'ligar “NOME ANTIGO” → Betânia move as 2 fichas');

  // Nova ficha
  await ir('#membros'); await p.click('#mb-nova'); await p.waitForSelector('#mb-dlg[open]');
  await p.fill('#mb-dlg [name=nome]', 'Novo Membro Teste'); await p.selectOption('#mb-dlg [name=congregacao_id]', betania);
  await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(900);
  confere((await p.textContent('.mb-cod')).includes('Código 23357'), 'ficha nova recebe o código 23357');

  // Reimportar não desfaz o que foi editado
  await ir('#admin/importar');
  await p.setInputFiles('#mb-arquivo', arqBase);
  await p.waitForFunction(() => /Pronto|Não foi possível/.test(document.querySelector('#mb-imp-txt')?.textContent || ''), null, { timeout: 15000 });
  confere((await p.textContent('#mb-imp-txt')).includes('mantidas como estão'), 'reimportação avisa que fichas editadas foram mantidas');
  s = await estado();
  confere(m(101).congregacao_id === portaVitoria && m(101).profissao === 'Professor' && s.membros.length === 8, 'reimportação não sobrescreve nem duplica');
  confere(m(103).congregacao_id === betania, 'ligação da triagem vale para a reimportação');

  // Desfazer ligação: fichas não editadas voltam para "não reconhecida"; editadas ficam; nome volta para a lista
  const editadas = [103, 104].filter((c) => m(c).atualizado_por).length;
  await ir('#membros/triagem'); await p.waitForTimeout(500);
  const linhaLig = p.locator('#mb-ligacoes tr', { hasText: 'NOME ANTIGO' });
  confere(await linhaLig.count() === 1 && (await linhaLig.textContent()).includes('Betânia'), 'triagem lista a ligação feita (NOME ANTIGO → Betânia)');
  await linhaLig.locator('[data-desfazer]').click(); await p.waitForSelector('#mb-dlg[open]');
  const txtDlg = await p.textContent('#mb-dlg');
  confere(txtDlg.includes(`${2 - editadas} ficha`) && (!editadas || txtDlg.includes('editada')), `confirmação mostra quantas voltam e quantas ficam (${editadas} editada[s])`);
  await p.screenshot({ path: path.join(SAIDA, 'm3b-desfazer.png') });
  await p.click('#mb-dlg button[type=submit]'); await p.waitForTimeout(900);
  s = await estado();
  const voltaram = [103, 104].filter((c) => m(c).congregacao_id === null && m(c).revisar.includes('congregacao_nao_reconhecida')).length;
  confere(voltaram === 2 - editadas && !('NOME ANTIGO' in s.membros_mapa), 'desfazer devolve as fichas não editadas e apaga a ligação');
  confere(!s.membros_historico.some((h) => [103, 104].includes(h.codigo) && h.tipo === 'TRANSFERÊNCIA' && h.criado_em > new Date(Date.now() - 5000).toISOString()), 'desfazer não vira transferência');
  confere((await p.textContent('.mb-aviso-ok')).includes('Ligação desfeita') && await p.locator('.mb-tri tr.mb-voltou', { hasText: 'NOME ANTIGO' }).count() === 1, 'aviso no topo e nome de volta (destacado) na lista');
  await p.screenshot({ path: path.join(SAIDA, 'm3c-desfeito.png') });
  // liga de novo, para o resto do teste seguir igual
  const linhaTri2 = p.locator('.mb-tri tr', { hasText: 'NOME ANTIGO' });
  await p.waitForLoadState('networkidle'); await p.waitForTimeout(300);
  for (let t = 0; t < 3 && await linhaTri2.locator('button[disabled]').count(); t++) { await linhaTri2.locator('select').selectOption(betania); await p.waitForTimeout(200); }
  await linhaTri2.locator('button').click(); await p.waitForTimeout(900);
  s = await estado();
  confere(m(103).congregacao_id === betania && m(104).congregacao_id === betania, 'ligar de novo depois de desfazer');

  // ---------- Fotos (imagens geradas aqui: quadrados coloridos, nenhuma pessoa real) ----------
  const jpeg = async (cor, w, h) => Buffer.from(await p.evaluate(([c, w2, h2]) => {
    const cv = document.createElement('canvas'); cv.width = w2; cv.height = h2; const g = cv.getContext('2d');
    g.fillStyle = c; g.fillRect(0, 0, w2, h2); g.fillStyle = '#fff'; g.beginPath(); g.arc(w2 / 2, h2 * 0.4, w2 / 5, 0, 7); g.fill();
    return cv.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [cor, w, h]), 'base64');
  const pastaFotos = path.join(SAIDA, 'fotos_membros');
  fs.rmSync(pastaFotos, { recursive: true, force: true }); fs.mkdirSync(pastaFotos);
  fs.writeFileSync(path.join(pastaFotos, '101.jpg'), await jpeg('#700306', 900, 1200));   // grande: precisa ser reduzida
  fs.writeFileSync(path.join(pastaFotos, '102.jpg'), await jpeg('#59718A', 300, 400));
  fs.writeFileSync(path.join(pastaFotos, '105.jpg'), await jpeg('#7E9A7E', 400, 400));
  fs.writeFileSync(path.join(pastaFotos, '104.jpg'), Buffer.from('isto não é uma imagem'));   // quebrada, como no Selfmaster
  fs.writeFileSync(path.join(pastaFotos, '999999.jpg'), await jpeg('#ACA183', 100, 100));      // sem ficha
  fs.writeFileSync(path.join(pastaFotos, 'relatorio.txt'), 'ignorar');
  fs.writeFileSync(path.join(pastaFotos, '106.JPG'), await jpeg('#3E6B8A', 300, 300));   // extensão em maiúsculas, como vem do Selfmaster
  await ir('#admin/importar'); await p.waitForTimeout(700);
  confere((await p.textContent('#mb-fotos-estat')).includes('fichas com foto'), 'Importações mostra o cartão de fotos com os números');
  const editadoAntes = Object.fromEntries((await estado()).membros.map((x) => [x.codigo, x.atualizado_por]));
  await p.evaluate(() => localStorage.setItem('secretaria-ultima-atividade', String(Date.now() - 29 * 60000)));   // quase 30 min parado
  await p.setInputFiles('#mb-fotos-pasta', pastaFotos);
  await p.waitForFunction(() => /Pronto|Parado|Não foi possível/.test(document.querySelector('#mb-fotos-txt')?.textContent || ''), null, { timeout: 30000 });
  const txtFotos = await p.textContent('#mb-fotos-txt');
  const ativ = await p.evaluate(() => Date.now() - +localStorage.getItem('secretaria-ultima-atividade'));
  confere(ativ < 60000, `envio de fotos conta como uso: não sai por inatividade no meio (última atividade há ${Math.round(ativ / 1000)} s)`);
  s = await estado();
  confere(/4\s+fotos enviadas/.test(txtFotos) && txtFotos.includes('1 sem ficha') && txtFotos.includes('1 com problema'), `envio da pasta: 4 enviadas, 1 sem ficha, 1 quebrada (${txtFotos.replace(/\s+/g, ' ').slice(0, 140)})`);
  confere([101, 102, 105, 106].every((c) => m(c).foto_em && m(c).foto_origem === 'selfmaster') && !m(104).foto_em, 'fichas marcadas com foto (e a quebrada não)');
  confere([101, 102, 105].every((c) => m(c).atualizado_por === editadoAntes[c]), 'envio em massa não conta como edição');
  const fotosGuardadas = await p.evaluate(() => JSON.parse(localStorage.getItem('supabase-simulado-fotos')));
  const dim = await p.evaluate((u) => new Promise((ok2) => { const i = new Image(); i.onload = () => ok2([i.width, i.height]); i.onerror = () => ok2([0, 0]); i.src = u || ''; }), fotosGuardadas['m/101.jpg']);
  const dimP = await p.evaluate((u) => new Promise((ok2) => { const i = new Image(); i.onload = () => ok2([i.width, i.height]); i.onerror = () => ok2([0, 0]); i.src = u || ''; }), fotosGuardadas['p/101.jpg']);
  confere(dim[0] === 450 && dim[1] === 600 && dimP[0] === 112 && dimP[1] === 112, `fotos reduzidas no aparelho: média ${dim.join('×')}, pequena ${dimP.join('×')}`);
  await p.waitForFunction(() => /\b4\s*fichas com foto/.test(document.querySelector('#mb-fotos-estat')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  confere(/\b4\s*fichas com foto/.test(await p.textContent('#mb-fotos-estat')), `números de fotos atualizados (${(await p.textContent('#mb-fotos-estat')).replace(/\s+/g, ' ')})`);
  await p.screenshot({ path: path.join(SAIDA, 'm6-fotos-triagem.png') });
  await p.setInputFiles('#mb-fotos-pasta', pastaFotos);
  await p.waitForFunction(() => /Pronto|Não foi possível/.test(document.querySelector('#mb-fotos-txt')?.textContent || ''), null, { timeout: 30000 });
  confere((await p.textContent('#mb-fotos-txt')).includes('4 já estavam no app'), 'escolher a pasta de novo pula o que já subiu');
  // lista e ficha
  await ir('#membros'); await p.waitForTimeout(900);
  confere(await p.locator('.mb-linha:has-text("João Fictício") .mb-av img.ok').count() === 1, 'lista mostra a miniatura da foto');
  confere(await p.locator('.mb-linha:has-text("Rita Modelo") .mb-av img').count() === 0, 'sem foto: continuam as iniciais');
  await ir('#membros/101'); await p.waitForTimeout(900);
  confere(await p.locator('#mb-foto-ver img.ok').count() === 1 && (await p.textContent('.mb-topo-ficha')).includes('Foto: Selfmaster'), 'ficha mostra a foto e a origem');
  await p.screenshot({ path: path.join(SAIDA, 'm7-ficha-foto.png') });
  await p.click('#mb-foto-ver'); await p.waitForSelector('#mb-dlg[open] .mb-foto-grande img');
  confere(true, 'tocar na foto amplia');
  await p.click('#mb-dlg [data-fechar]');
  await p.click('#mb-foto-tirar'); await p.waitForTimeout(900);
  s = await estado();
  confere(!m(101).foto_em && s.membros_alteracoes.some((a) => a.codigo === 101 && a.campo === 'foto' && a.depois === 'foto removida'), 'remover a foto (fica nas Alterações)');
  await p.setInputFiles('#mb-foto-arq', { name: 'nova.jpg', mimeType: 'image/jpeg', buffer: await jpeg('#BF200A', 640, 480) });
  await p.waitForTimeout(1200);
  s = await estado();
  confere(m(101).foto_em && m(101).foto_origem === 'app' && (await p.textContent('.mb-topo-ficha')).includes('enviada no app'), 'pôr foto nova pela ficha');

  // Celular
  await p.setViewportSize({ width: 390, height: 844 });
  await ir('#membros'); await p.waitForTimeout(500);
  const larg = await p.evaluate(() => document.documentElement.scrollWidth);
  confere(larg <= 392, `celular: sem rolagem lateral (${larg}px)`);
  await ir('#membros/triagem'); await p.waitForTimeout(600);
  const bt = await p.locator('#mb-ligacoes [data-desfazer]').first().boundingBox();
  const larg2 = await p.evaluate(() => document.documentElement.scrollWidth);
  confere(bt && bt.x + bt.width <= 390 && larg2 <= 392, `celular: botão Desfazer à vista na triagem (${bt && Math.round(bt.x + bt.width)}px)`);
  await p.screenshot({ path: path.join(SAIDA, 'm4b-triagem-celular.png'), fullPage: true });
  await ir('#membros'); await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(SAIDA, 'm4-celular.png') });
  await ir('#membros/101'); await p.screenshot({ path: path.join(SAIDA, 'm5-ficha-celular.png'), fullPage: true });
  await p.setViewportSize({ width: 1300, height: 860 });
  await sair();

  // ---------- Editor da Área 6 ----------
  await entrar('ed6@teste', 'segredo2');
  confere((await p.$$eval('#ini-grade .ini-card h3', (xs) => xs.map((x) => x.textContent)))[0] === 'Membros', 'editor vê o cartão Membros primeiro');
  await ir('#membros'); await p.selectOption('[data-f=situacao]', '').catch(async () => { await p.click('#mb-filtros-btn'); await p.selectOption('[data-f=situacao]', ''); });
  await p.waitForTimeout(600);
  const nomesEd = await nomesLista();
  confere(nomesEd.length && !nomesEd.includes('Ana Exemplo Souza') && nomesEd.includes('Carlos Demo Reis'), `editor só vê a Área 6 (${nomesEd.join(', ')})`);
  confere(await p.locator('#mb-ir-triagem').count() === 0 && await p.locator('[data-f=area]').count() === 0, 'editor não tem Triagem nem filtro de área');
  confere(await p.locator('.mb-linha:has-text("João Fictício") .mb-av img.ok').count() === 1, 'editor vê a foto de quem é da área dele');
  const linkFora = await p.evaluate(async () => (await window.supabase.createClient().storage.from('fotos-membros').createSignedUrls(['m/102.jpg'], 60)).data[0].signedUrl);
  confere(!linkFora, 'editor não consegue link da foto de outra área');
  await ir('#membros/101'); await p.waitForTimeout(700);
  confere(await p.locator('#mb-foto-arq').count() === 1, 'editor pode trocar a foto na ficha da área dele');
  await ir('#membros/102');
  confere((await p.textContent('#tela-membros')).includes('fora da sua área'), 'editor não abre ficha de outra área pelo endereço');
  await ir('#membros/triagem');
  confere(!(await p.isVisible('#mb-pend-chips')) && !(await p.isVisible('.mb-tri')), 'editor não abre a triagem');
  await ir('#admin/importar');
  confere(await p.isHidden('#tela-admin') && await p.locator('#mb-arquivo').count() === 0, 'editor não abre a importação');
  await sair();

  // ---------- Leitor ----------
  await entrar('leitor@teste', 'segredo3');
  confere(await p.locator('#ini-grade a[data-ir=membros]').count() === 0, 'leitor não vê o cartão Membros');
  await ir('#membros');
  confere((await p.textContent('#tela-membros')).includes('não inclui o cadastro de membros'), 'leitor não vê membros pelo endereço');

  const pendCpf = await p.evaluate(() => Membros._normalizar([{ codigo: '1', nome: 'A', cpf: '529.982.247-26', congregacao: 'BETANIA', situacao: 'ATIVO' },
    { codigo: '2', nome: 'B', cpf: '529.982.247-25', congregacao: 'BETANIA', situacao: 'ATIVO' }], {}).membros.map((x) => [x.cpf, x.revisar.includes('cpf_digito')]));
  confere(pendCpf[0][0] === '52998224726' && pendCpf[0][1] && !pendCpf[1][1], 'importação: CPF com dígito errado é mantido e marcado para conferir');
  confere(erros.length === 0, `sem erros de JavaScript ${erros.join(' | ')}`);
  await b.close();
  console.log(`capturas em ${SAIDA}`);
  console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nMEMBROS (INTERFACE): TODOS OS TESTES PASSARAM');
  process.exit(falhas.length ? 1 : 0);
})();
