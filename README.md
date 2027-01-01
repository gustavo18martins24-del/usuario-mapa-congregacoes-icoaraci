# Mapa das Congregações – Distrito Icoaraci (Belém-PA)

Mapa interativo das **95 congregações** do distrito, com login para pastores e líderes e ferramentas de estudo geográfico.

## Estrutura do distrito
- **5 setores** (cores do Demonstrativo de Áreas 2026: 1 roxo, 2 verde, 3 azul, 4 vermelho, 5 amarelo)
- **33 áreas numeradas**, cada uma com uma **sede**, mais o **Templo Central** e o **Manancial de Bênção** como grupos à parte
- Fonte: *Demonstrativo de Áreas – Ano/2026*, em `data/estrutura.json`

## Funcionalidades
- **Mapa base "Mapa da Secretaria" (padrão):** mapa vetorial gratuito (OpenStreetMap via OpenFreeMap, desenhado com MapLibre) com vias destacadas, pontos de referência e, nos 12 bairros, os **nomes oficiais das ruas** da Base de Faces de Logradouros do IBGE (Censo 2022). Alternativas no botão de camadas: ruas do OpenStreetMap e satélite. Sem suporte a WebGL, o site usa o OpenStreetMap automaticamente.
- **Bairros:** **limites oficiais dos 12 bairros** da área de estudo (IBGE, Censo 2022): os 9 bairros de Icoaraci, mais Tapanã, Parque Verde e Pratinha
- **Localidades:** Tapajós (Tapanã) e Eduardo Angelim (Parque Guajará)
- **Estudo demográfico (IBGE, Censo 2022)**, com base em 477 setores censitários e 308.474 habitantes:
  - mapas temáticos de densidade, renda média do responsável, favelas e comunidades urbanas e distância até a congregação mais próxima
  - percentual da população perto de uma congregação (500 m / 1 km / 1,5 km) e habitantes por congregação, por bairro, por área e por setor da igreja
  - lista dos setores mais populosos longe de qualquer congregação, como candidatos a novos trabalhos
  - população na área de influência de cada congregação
- **Congregações:** cores por setor ou por área, sedes com ★, busca e filtros (setor, área, só sedes)
- **Distâncias:** linha reta (geodésica) e pelas ruas, de carro e a pé, com índice de sinuosidade
- **Sedes:** distância média e máxima até a sede da área e alerta de congregações mais perto da sede de outra área
- **Territórios:** de cada setor e de cada área, ligações congregação → sede, áreas de influência (Voronoi), raio de alcance e cobertura por bairro
- **Cadastro:** posicionar por clique (com aviso quando o ponto cai fora dos bairros), arrastar para ajustar, editar dados, importar e exportar planilha
- **Login e permissões:** cada pessoa só altera o que lhe cabe, todas as alterações ficam no histórico e aparecem para todos na hora

| Papel    | O que pode fazer |
|----------|------------------|
| Pendente | Nada: aguarda aprovação |
| Leitor   | Ver mapa, listas e análises |
| Editor   | Além de ver, posicionar e editar as congregações **da sua área** |
| Admin    | Tudo, mais importar planilha, excluir e aprovar usuários |

## Ficha da congregação e impressão
- **Ficha** (clique no ícone): Setor, Área e Sede/Congregação; supervisor com foto (o admin troca clicando na foto); abas **Ficha** (bairro, endereço, situação do Relatório Espiritual da área, população da área de influência), **Membros** (membros e congregados do Selfmaster) e **Análise** (membros por mil habitantes do bairro e da área de influência, IBGE 2022).
- Membros e congregados entram pela mesma importação da conferência (JSON), no campo opcional `"membros": [{"congregacao": "Nome", "area": "Área 9", "membros": 45, "congregados": 12, "mes": 10}]`.
- **Imprimir** (botão no mapa): modelos *Técnico* (título, legenda, escala numérica e gráfica, norte, SIRGAS 2000, fontes, data) e *Apresentação – Icoaraci*; todo o distrito, um setor ou uma área; escala digitável (ex.: 1:10.000), A4/A3, retrato/paisagem; "Salvar como PDF" no navegador, em tamanho real (100%).
- Banco: rode `supabase/atualizacao_ficha.sql` (colunas de membros/congregados, foto do supervisor e Manancial no Setor 5).

## Relatório Espiritual (admin)
- Visão por mês: as áreas aparecem em colunas (Atrasadas, Conferir lançamento, No prazo e Entregues), com a linha do tempo do ano e o selo "deve X" (amarelo 1–2, laranja 3–5, vermelho 6+).
- Prazo de entrega: dia 5 do mês seguinte. O site decide sozinho "no prazo" ou "atrasado" pela data de hoje. "Lançamento incompleto" **não** conta como atraso.
- O Manancial de Bênção aparece, mas sem cobrança.
- Botão **Cobrar**: abre a mensagem pronta para o supervisor (copiar ou WhatsApp).
- **Importar conferência (JSON)**: grava ou substitui por área + ano + mês. Contrato:
  ```json
  { "gerado_em": "2026-12-06T09:00:00-03:00", "origem": "selfmaster", "ano": 2026,
    "meses_conferidos": [1,2,3,4,5,6,7,8,9,10,11],
    "registros": [ { "area": "Área 9", "mes": 10, "status": "entregue" },
                   { "area": "Área 12", "mes": 10, "status": "lancamento_incompleto", "lancadas": ["..."], "faltando": ["..."] },
                   { "area": "Área 5", "mes": 10, "status": "nao_lancado" } ],
    "nao_reconhecidas": ["NOME DO SELFMASTER QUE NÃO CASOU"] }
  ```
  `area` deve ser igual a `areas.nome`. A lista de congregações por área fica publicada em `data/estrutura.json`, e os apelidos do Selfmaster em `data/apelidos_selfmaster.json`.
- Banco: rode `supabase/relatorio_espiritual.sql` no SQL Editor (depois do `schema.sql`).

### Membros e fotos
- Banco: rode `supabase/membros.sql` e depois `supabase/fotos_membros.sql` no SQL Editor. Os dois podem ser rodados de novo.
- A base do Selfmaster é importada em **Administração › Importações**. O arquivo é lido no navegador do admin e vai direto para o banco.
- As fotos são baixadas no computador da secretaria pelo `baixar_fotos.py`, que fica fora do repositório. Depois, a pasta `fotos_membros` é enviada em Administração › Importações (pelo computador).
  - O navegador reduz cada foto e guarda `m/<codigo>.jpg` (até 600 px) e `p/<codigo>.jpg` (112 px) no balde **privado** `fotos-membros`.
  - Quem vê a ficha vê a foto, por um link que vale 1 hora.
- **LGPD:** base, fotos originais e chaves ficam fora do GitHub (`dados_privados/` e `.env` estão no `.gitignore`).

### Mapa para visitantes
- Banco: rode `supabase/mapa_visitante.sql` no SQL Editor (uma vez; pode rodar de novo).
- No mapa, o admin toca em **Compartilhar**, dá um nome ao link (ex.: "Pastores do distrito") e envia. O link é `…/?v=<chave>`.
- Quem abre o link vê só o mapa, sem login: nome, área, setor, sede, bairro, endereço, dirigente, supervisor da área e posição das congregações, e "Como chegar".
  Não vê observações, números de membros, população dos bairros, fotos nem as outras telas. Os dados vêm da função `mapa_visitante`, que só responde com uma chave ativa.
- Um link pode ser desativado na mesma janela; a partir daí ele não abre mais. A janela mostra quantas vezes cada link foi aberto.

## Como colocar no ar

### 1. Banco de dados (Supabase, gratuito)
1. Crie uma conta em **supabase.com** e um projeto (*New project*). Escolha a região **South America (São Paulo)**.
2. Em **SQL Editor**, rode nesta ordem:
   1. `supabase/schema.sql`: tabelas, regras de segurança e histórico
   2. `supabase/seed.sql`: setores, áreas e as 96 congregações
   3. `seed_responsaveis.sql`: responsáveis das áreas. Esse arquivo é entregue à parte e **não fica no GitHub**.
3. Em **Authentication → URL Configuration**, coloque o endereço do site em *Site URL*.
4. Em **Project Settings → API**, copie a *Project URL* e a *anon public key* para `js/config.js`.
5. Abra o site, crie sua conta e, no SQL Editor, torne-se administrador:
   ```sql
   update public.perfis set papel = 'admin' where email = 'seu-email@exemplo.com';
   ```
6. A partir daí, aprove os demais usuários na aba **Usuários** do próprio site.

Sem `js/config.js` preenchido, o site funciona em **modo local**: sem login, com os dados salvos só no navegador.

### 2. Site (GitHub Pages)
No repositório: **Settings → Pages → Source: Deploy from a branch → main / (root)**.

## Desenvolvimento
```bash
python3 -m http.server 8080
```

```bash
PGHOST=... PGUSER=postgres supabase/testes/rodar.sh
```

```bash
node testes/interface-online.js
```

```bash
node testes/relatorio-espiritual.js
```

```bash
node testes/membros.js
```

```bash
node testes/injecao.js
```

```bash
node testes/visitante.js
```

O primeiro comando serve o site. O segundo roda os testes das regras do banco num PostgreSQL local. Os demais rodam os testes de interface com o Supabase simulado e pessoas fictícias: login e permissões, Relatório Espiritual, Membros (incluindo fotos), segurança contra código injetado nos campos de texto e o mapa para visitantes.

- `scripts/gerar_mapa_base.py`: gera `data/ruas_ibge_eixos.geojson` (eixo e nome oficial de cada rua) e `data/area_estudo.geojson`
- `scripts/auditar_ruas.py`: compara os nomes do OpenStreetMap com o CNEFE 2022 (relatório de ruas divergentes)
- `scripts/preparar_ibge.py`: baixa e processa a malha e os agregados do Censo 2022 em `data/ibge_*.geojson`. A lista de bairros da área de estudo fica no início do script.
- `scripts/gerar_seed.py`: gera `supabase/seed.sql` a partir de `data/estrutura.json`

Mapa base © colaboradores do OpenStreetMap (ODbL).
