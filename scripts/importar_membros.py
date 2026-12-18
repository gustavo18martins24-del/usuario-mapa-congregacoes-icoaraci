#!/usr/bin/env python3
"""Prepara a base de membros extraída do Selfmaster para o banco do app (sistema reserva).

LGPD: o arquivo de entrada e todas as saídas ficam em dados_privados/ (no .gitignore). Nada daqui vai para o GitHub.

Uso:
  python3 -I scripts/importar_membros.py dados_privados/base_membros/membros_adi_consolidado.json

Gera em dados_privados/carga/:
  membros.json, funcoes.json, historico.json  – linhas já normalizadas (datas ISO, S/N → booleano, textos limpos)
  relatorio.json                              – totais, pendências de triagem e congregações não reconhecidas
A carga em si (upsert por código, sem duplicar) é feita por carregar_membros.sql (local) ou pela API do Supabase.
"""
import collections, datetime, json, re, sys, unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / 'dados_privados' / 'carga'
HOJE = datetime.date.today()


def norm(s):
    return re.sub(r'\s+', ' ', unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().upper()).strip()


def texto(v):
    v = re.sub(r'\s+', ' ', str(v if v is not None else '')).strip()
    return v or None


def data(v):
    v = texto(v)
    if not v:
        return None, False
    try:
        d = datetime.datetime.strptime(v[:10], '%d/%m/%Y').date()
    except ValueError:
        return None, True
    if d.year < 1880 or d > HOJE:
        return None, True
    return d.isoformat(), False


def sim(v):
    return (texto(v) or '').upper() in ('S', 'SIM')


FUNCOES = {'auxiliar': 'AUXILIAR', 'diacono': 'DIÁCONO', 'presbitero': 'PRESBÍTERO', 'evangelista_local': 'EVANGELISTA LOCAL',
           'evangelista': 'EVANGELISTA', 'pastor': 'PASTOR'}
CARGOS = {'DIACONO': 'DIÁCONO', 'PRESBITERO': 'PRESBÍTERO', 'EV. LOCAL': 'EVANGELISTA LOCAL', 'MISSIONARIO(A)': 'MISSIONÁRIO(A)'}


def main(entrada):
    base = json.load(open(entrada, encoding='utf-8'))
    regs = base['registros'] if isinstance(base, dict) else base
    est = json.load(open(RAIZ / 'data' / 'estrutura.json', encoding='utf-8'))
    apel = json.load(open(RAIZ / 'data' / 'apelidos_selfmaster.json', encoding='utf-8'))
    nossas = {norm(c): c for a in est['areas'] for c in a['congregacoes']}
    for k, v in apel.items():
        if not k.startswith('_') and v:
            nossas[norm(k)] = v

    cpfs = collections.Counter(re.sub(r'\D', '', r.get('cpf') or '') for r in regs)
    pares = collections.Counter((norm(r.get('nome')), r.get('datanascimento')) for r in regs)
    membros, funcoes, historico = [], [], []
    datas_invalidas = collections.Counter()
    nao_casou = collections.Counter()
    pend = collections.Counter()

    for r in regs:
        cod = int(str(r['codigo']).strip())
        rev = []
        d = {}
        for campo, destino in [('datanascimento', 'data_nascimento'), ('dataconversao', 'data_conversao'),
                               ('datarecebimento', 'data_recebimento'), ('databatismo', 'data_batismo'),
                               ('databatismoespsanto', 'data_batismo_es'), ('probatorio_inicia', 'probatorio_inicio'),
                               ('probatorio_fim', 'probatorio_fim'), ('datainclusao', 'selfmaster_inclusao'),
                               ('dataatualizacao', 'selfmaster_atualizacao')]:
            d[destino], ruim = data(r.get(campo))
            if ruim:
                datas_invalidas[campo] += 1
        if (r.get('datanascimento') or '').strip() == '30/05/1901' or (d['data_nascimento'] or '9') < '1900':
            rev.append('nascimento_suspeito')
        if d['data_batismo'] and d['data_nascimento'] and d['data_batismo'] < d['data_nascimento']:
            rev.append('batismo_antes_do_nascimento')

        cong_txt = texto(r.get('congregacao'))
        cong = nossas.get(norm(cong_txt)) if cong_txt else None
        if not cong:
            rev.append('congregacao_nao_reconhecida')
            nao_casou[cong_txt or '(vazio)'] += 1
        situacao = texto(r.get('situacao')) or 'DESCONHECIDO'
        if situacao == 'DESCONHECIDO':
            rev.append('situacao_desconhecida')

        cpf = re.sub(r'\D', '', r.get('cpf') or '') or None
        if cpf and (len(cpf) != 11 or len(set(cpf)) == 1):
            rev.append('cpf_invalido')
            cpf = None
        elif cpf and cpfs[cpf] > 1:
            rev.append('cpf_repetido')
        if pares[(norm(r.get('nome')), r.get('datanascimento'))] > 1:
            rev.append('possivel_duplicado')
        for x in rev:
            pend[x] += 1

        filhos = texto(r.get('qtdfilhos'))
        cargo = texto(r.get('cargo'))
        tiporec = (texto(r.get('tiporecebimento')) or '').upper() or None
        membros.append({
            'codigo': cod, 'nome': texto(r.get('nome')), 'data_nascimento': d['data_nascimento'],
            'sexo': texto(r.get('sexo')), 'estado_civil': texto(r.get('estadocivil')), 'tipo_sanguineo': texto(r.get('tiposanguineo')),
            'naturalidade': texto(r.get('naturalidade')), 'uf': texto(r.get('uf')), 'grau_instrucao': texto(r.get('grauinstrucao')),
            'formacao': texto(r.get('formacao')), 'profissao': texto(r.get('profissao')), 'rg': texto(r.get('rg')), 'cpf': cpf,
            'titulo_eleitoral': texto(r.get('tituloeleitoral')), 'zona': texto(r.get('zona')), 'secao': texto(r.get('secao')),
            'endereco': texto(r.get('endereco')), 'numero': texto(r.get('numero')), 'bairro': texto(r.get('bairro')),
            'cidade': texto(r.get('cidade')), 'cep': texto(r.get('cep')), 'telefone': texto(r.get('telefone')),
            'whatsapp': texto(r.get('fonezap')), 'email': texto(r.get('email')), 'mae': texto(r.get('mae')), 'pai': texto(r.get('pai')),
            'conjuge': texto(r.get('conjuge')), 'qtd_filhos': int(filhos) if filhos and filhos.isdigit() and int(filhos) <= 40 else None,
            'tipo': texto(r.get('tipopessoa')) or 'MEMBRO', 'situacao': situacao,
            'congregacao_nome': cong, 'congregacao_origem': cong_txt,
            'registro': texto(r.get('registro')), 'livro': texto(r.get('livro')), 'pagina': texto(r.get('pagina')),
            'cargo': CARGOS.get(cargo, cargo), 'departamento': texto(r.get('departamento')),
            'dizimista': sim(r.get('dizimista')), 'missoes': sim(r.get('missoes')), 'aluno_ebd': sim(r.get('alunoebd')),
            'ajuda_social': sim(r.get('prec_ajuda_social')),
            'data_conversao': d['data_conversao'], 'local_conversao': texto(r.get('localconversao')),
            'data_recebimento': d['data_recebimento'], 'tipo_recebimento': tiporec if tiporec in ('BATISMO', 'ACLAMAÇÃO', 'CARTA DE MUDANÇA') else None,
            'local_origem': texto(r.get('localorigem')), 'data_batismo': d['data_batismo'], 'local_batismo': texto(r.get('localbatismo')),
            'data_batismo_es': d['data_batismo_es'], 'local_batismo_es': texto(r.get('localbatismoespsanto')),
            'teologia': sim(r.get('teologia')), 'local_teologia': texto(r.get('local_teologia')),
            'probatorio': sim(r.get('probatorio')), 'probatorio_inicio': d['probatorio_inicio'], 'probatorio_fim': d['probatorio_fim'],
            'numero_comieadepa': texto(r.get('comieadepa')), 'numero_cgadb': texto(r.get('cgadb')),
            'foto_arquivo': texto(r.get('foto_salva')), 'revisar': rev, 'selfmaster_usuario': texto(r.get('usuario')),
            'selfmaster_inclusao': d['selfmaster_inclusao'], 'selfmaster_atualizacao': d['selfmaster_atualizacao'],
        })
        # Funções: no Selfmaster cada ministério é uma data de consagração.
        for campo, funcao in FUNCOES.items():
            ini, _ = data(r.get(campo))
            if ini:
                funcoes.append({'codigo': cod, 'funcao': funcao, 'inicio': ini, 'origem': 'selfmaster'})
        # Histórico na igreja a partir das datas da ficha.
        for tipo, dt, local in [('CONVERSÃO', d['data_conversao'], r.get('localconversao')),
                                ('BATISMO NAS ÁGUAS', d['data_batismo'], r.get('localbatismo')),
                                ('BATISMO NO ESPÍRITO SANTO', d['data_batismo_es'], r.get('localbatismoespsanto')),
                                ('RECEBIMENTO', d['data_recebimento'], r.get('localorigem'))]:
            if dt:
                historico.append({'codigo': cod, 'data': dt, 'tipo': tipo, 'local': texto(local), 'origem': 'selfmaster',
                                  'descricao': ('Recebido por ' + tiporec.lower()) if tipo == 'RECEBIMENTO' and tiporec else None})

    SAIDA.mkdir(parents=True, exist_ok=True)
    for nome, dados in [('membros', membros), ('funcoes', funcoes), ('historico', historico)]:
        json.dump(dados, open(SAIDA / f'{nome}.json', 'w', encoding='utf-8'), ensure_ascii=False)
    rel = {'fichas': len(membros), 'funcoes': len(funcoes), 'eventos_historico': len(historico),
           'datas_invalidas_viraram_vazio': dict(datas_invalidas), 'pendencias_triagem': dict(pend.most_common()),
           'congregacoes_nao_reconhecidas': dict(nao_casou.most_common()),
           'fichas_com_congregacao_reconhecida': sum(1 for m in membros if m['congregacao_nome'])}
    json.dump(rel, open(SAIDA / 'relatorio.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in rel.items() if k != 'congregacoes_nao_reconhecidas'}, ensure_ascii=False, indent=1))
    print('congregações não reconhecidas:', len(nao_casou), 'nomes /', sum(nao_casou.values()), 'fichas')


if __name__ == '__main__':
    main(sys.argv[1])
