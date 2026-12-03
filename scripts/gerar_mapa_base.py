"""Gera os dados do "Mapa da Secretaria" (mapa base vetorial com nomes oficiais de ruas).

Saídas:
  data/ruas_ibge_eixos.geojson – eixo aproximado de cada rua (média das duas calçadas da Base de Faces de
                                 Logradouros do IBGE, Censo 2022) com o nome oficial, acentuado
  data/area_estudo.geojson     – contorno dos 12 bairros (onde os nomes do OSM são trocados pelos do IBGE)

Acentos: o IBGE grava os nomes sem acento. Recuperamos palavra a palavra a partir dos nomes de ruas do
OpenStreetMap vistos na auditoria (cache do Nominatim) e de um pequeno dicionário de palavras comuns.

Uso: python3 scripts/gerar_mapa_base.py <faces_de_logradouros_belem.shp> [cache_reverso.json] [cache_confirmacao.json]
"""
import json, os, re, sys, unicodedata
import geopandas as gpd
import numpy as np
from shapely.geometry import LineString, MultiLineString
from shapely.ops import unary_union

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MINUSCULAS = {"de", "da", "do", "das", "dos", "e"}
ACENTOS_BASE = {"SAO": "São", "JOAO": "João", "JOSE": "José", "ANTONIO": "Antônio", "CONCEICAO": "Conceição",
                "MARIA": "Maria", "NAZARE": "Nazaré", "BELEM": "Belém", "PARA": "Pará", "TAPANA": "Tapanã",
                "GUAJARA": "Guajará", "JESUS": "Jesus", "LUIS": "Luís", "VITORIA": "Vitória", "FATIMA": "Fátima",
                "JULIO": "Júlio", "CEZAR": "Cezar", "BENEDITO": "Benedito", "ESPERANCA": "Esperança", "UNIAO": "União",
                "PASSAGEM": "Passagem", "TRAVESSA": "Travessa", "AVENIDA": "Avenida", "RODOVIA": "Rodovia",
                "PRACA": "Praça", "JARDIM": "Jardim", "SEBASTIAO": "Sebastião", "ESTEVAO": "Estevão", "LIBERDADE": "Liberdade",
                "CRISTOVAO": "Cristóvão", "ANDRE": "André", "INES": "Inês", "LUCIA": "Lúcia", "GONCALVES": "Gonçalves",
                "CUPUACU": "Cupuaçu", "ACAI": "Açaí", "MARACUJA": "Maracujá", "JAMBU": "Jambu", "CAJU": "Caju", "BACABA": "Bacaba",
                "ORQUIDEAS": "Orquídeas", "ORQUIDEA": "Orquídea", "CANAA": "Canaã", "GALILEIA": "Galileia", "JERUSALEM": "Jerusalém",
                "BELEM": "Belém", "MAE": "Mãe", "IRMA": "Irmã", "IRMAS": "Irmãs", "ESPIRITO": "Espírito", "PROGRESSO": "Progresso",
                "PRINCIPE": "Príncipe", "REPUBLICA": "República", "INDEPENDENCIA": "Independência", "MARCO": "Marco",
                "AMAZONIA": "Amazônia", "PARAISO": "Paraíso", "AGUA": "Água", "AGUAS": "Águas", "PORTUGUES": "Português",
                "FLORENCIO": "Florêncio", "GETULIO": "Getúlio", "TANCREDO": "Tancredo", "ALACID": "Alacid", "DIDIO": "Dídio",
                "MARIO": "Mário", "PLACIDO": "Plácido", "CANDIDO": "Cândido", "ROMULO": "Rômulo", "VINICIUS": "Vinícius",
                "LAURO": "Lauro", "AURELIO": "Aurélio", "EMILIO": "Emílio", "CECILIA": "Cecília", "AMELIA": "Amélia",
                "SAUDE": "Saúde", "INDIO": "Índio", "INDIOS": "Índios", "ACUCENA": "Açucena", "BOTANICO": "Botânico",
                "PANTANAL": "Pantanal", "BRASILIA": "Brasília", "PIAUI": "Piauí", "AMAPA": "Amapá", "PARANA": "Paraná",
                "MARANHAO": "Maranhão", "CEARA": "Ceará", "GOIAS": "Goiás", "ITAPUA": "Itapuã", "TUPINAMBAS": "Tupinambás",
                "TAMOIOS": "Tamoios", "GUARANI": "Guarani", "PAJE": "Pajé", "SABIA": "Sabiá", "BEM": "Bem", "TE": "Te",
                "VITORIA": "Vitória", "GLORIA": "Glória", "MAGALHAES": "Magalhães", "GUIMARAES": "Guimarães", "SIMOES": "Simões"}


def sem_acento(s):
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()


def dicionario_acentos(caches):
    """Grafia acentuada só entra se aparecer em >= 3 nomes do OSM e for mais comum que a forma sem acento
    (evita copiar erros de digitação do OSM, como "Âguas" ou "Marços")."""
    from collections import Counter, defaultdict
    formas = defaultdict(Counter)
    nomes = set()
    for arq in caches:
        if arq and os.path.exists(arq):
            for v in json.load(open(arq, encoding="utf-8")).values():
                nomes.update(n for n in (v.get("osm_rua"), v.get("nome_osm")) if n)
    for nome in nomes:
        for w in set(re.findall(r"[\wÀ-ÿ']+", nome)):
            if len(w) > 2:
                formas[sem_acento(w).upper()][w[0].upper() + w[1:].lower()] += 1
    d = dict(ACENTOS_BASE)
    for chave, cont in formas.items():
        if chave in d:
            continue
        forma, n = cont.most_common(1)[0]
        sem = cont.get(chave.capitalize(), 0)
        if forma != sem_acento(forma) and n >= 2 and n > sem:
            d[chave] = forma
    return d


def bonito(nome, acentos):
    ws = []
    for i, w in enumerate(nome.split()):
        base = w.upper()
        if i and w.lower() in MINUSCULAS:
            ws.append(w.lower())
        elif base in acentos:
            ws.append(acentos[base])
        else:
            ws.append(w.capitalize())
    return " ".join(ws)


def eixo(geoms):
    """Eixo aproximado: amostra as calçadas a cada 8 m, projeta no eixo principal e faz a média por trechos de 25 m."""
    pts = []
    for g in geoms:
        k = max(2, int(g.length / 8))
        pts += [g.interpolate(i / (k - 1), normalized=True).coords[0] for i in range(k)]
    P = np.array(pts)
    if len(P) < 4:
        return None
    c = P.mean(0); Q = P - c
    _, v = np.linalg.eigh(np.cov(Q.T)); t = Q @ v[:, -1]
    o = np.argsort(t); t, P = t[o], P[o]
    partes = []
    for bl in np.split(np.arange(len(t)), np.where(np.diff(t) > 60)[0] + 1):   # ruas em pedaços
        tt, pp = t[bl], P[bl]
        if tt[-1] - tt[0] < 40:
            continue
        bins = np.arange(tt[0], tt[-1] + 25, 25); linha = []
        for i in range(len(bins) - 1):
            m = (tt >= bins[i]) & (tt < bins[i + 1])
            if m.any():
                linha.append(pp[m].mean(0))
        if len(linha) >= 2:
            partes.append(LineString(linha).simplify(2))
    if not partes:
        return None
    return MultiLineString(partes) if len(partes) > 1 else partes[0]


def main(faces, *caches):
    acentos = dicionario_acentos(caches)
    st = json.load(open(os.path.join(RAIZ, "data/ibge_setores.geojson"), encoding="utf-8"))
    bairro = {f["properties"]["cod"]: f["properties"]["bairro"] for f in st["features"]}
    g = gpd.read_file(faces)
    g["s"] = g.CD_SETOR.str[:15]
    a = g[g.s.isin(bairro) & g.NM_LOG.notna()].copy()
    a["bairro"] = a.s.map(bairro)
    a["nome"] = (a.NM_TIP_LOG.fillna("") + " " + a.NM_TIT_LOG.fillna("") + " " + a.NM_LOG.fillna("")).str.split().str.join(" ")
    a = a[~a.nome.str.upper().str.contains("SEM DENOMINACAO")].to_crs(31982)
    feats = []
    for (n, b), grp in a.groupby(["nome", "bairro"]):
        geom = eixo(list(grp.geometry))
        if geom is not None:
            feats.append({"n": bonito(n, acentos), "b": b, "geometry": geom})
    d = gpd.GeoDataFrame(feats, crs=31982).to_crs(4326)
    d.to_file(os.path.join(RAIZ, "data/ruas_ibge_eixos.geojson"), driver="GeoJSON", COORDINATE_PRECISION=6)
    bairros = gpd.read_file(os.path.join(RAIZ, "data/ibge_bairros.geojson"))
    area = unary_union(bairros.geometry).buffer(0.0003).simplify(0.00005)
    json.dump({"type": "Feature", "properties": {"nome": "Área de estudo (12 bairros)"},
               "geometry": json.loads(gpd.GeoSeries([area]).to_json())["features"][0]["geometry"]},
              open(os.path.join(RAIZ, "data/area_estudo.geojson"), "w"))
    print(len(d), "ruas ·", round(os.path.getsize(os.path.join(RAIZ, "data/ruas_ibge_eixos.geojson")) / 1024), "KB")
    print("exemplos:", ", ".join(sorted(d.n.sample(8, random_state=1))))


if __name__ == "__main__":
    main(*sys.argv[1:])
