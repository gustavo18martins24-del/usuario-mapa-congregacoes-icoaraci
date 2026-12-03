"""Auditoria dos nomes de ruas do OpenStreetMap contra o CNEFE 2022 (IBGE).

Para cada rua do CNEFE nos bairros de estudo (data/ibge_setores.geojson), pega o endereço mais central
dela (coordenada original do recenseador) e pergunta ao OSM (Nominatim, geocodificação reversa) qual é
a rua naquele ponto. Compara os dois nomes e classifica.

Uso:
  python3 scripts/auditar_ruas.py consultar <cnefe.csv> <cache.json>   # demorado: 1 consulta a cada 1,5 s, retomável
  python3 scripts/auditar_ruas.py confirmar <cnefe.csv> <cache.json> <cache2.json>   # 2ª passada nas suspeitas
  python3 scripts/auditar_ruas.py relatorio <cnefe.csv> <cache.json> <saida.xlsx> [cache2.json]
"""
import csv, json, os, re, statistics, sys, time, unicodedata, urllib.parse, urllib.request
from difflib import SequenceMatcher

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "auditoria-nomes-de-ruas/1.0 (mapa de congregacoes)"}
TIPOS = {"RUA": "RUA", "R": "RUA", "TRAVESSA": "TRAVESSA", "TV": "TRAVESSA", "TRAV": "TRAVESSA", "PASSAGEM": "PASSAGEM",
         "PAS": "PASSAGEM", "PSG": "PASSAGEM", "PASS": "PASSAGEM", "ALAMEDA": "ALAMEDA", "AL": "ALAMEDA", "AVENIDA": "AVENIDA",
         "AV": "AVENIDA", "ESTRADA": "ESTRADA", "EST": "ESTRADA", "RODOVIA": "RODOVIA", "ROD": "RODOVIA", "VILA": "VILA",
         "VIELA": "VIELA", "CONJUNTO": "CONJUNTO", "CONJ": "CONJUNTO", "BECO": "BECO", "RAMAL": "RAMAL", "VIA": "VIA",
         "QUADRA": "QUADRA", "LARGO": "LARGO", "PRACA": "PRACA", "ESTRADA VELHA": "ESTRADA"}
PALAVRAS_VAZIAS = {"DE", "DA", "DO", "DAS", "DOS", "E"}
# Números por extenso e ordinais -> algarismos ("QUINZE DE AGOSTO" = "15 DE AGOSTO", "PRIMEIRA" = "1")
UNIDADES = {"UM": 1, "UMA": 1, "DOIS": 2, "DUAS": 2, "TRES": 3, "QUATRO": 4, "CINCO": 5, "SEIS": 6, "SETE": 7, "OITO": 8, "NOVE": 9}
ESPECIAIS = {"DEZ": 10, "ONZE": 11, "DOZE": 12, "TREZE": 13, "QUATORZE": 14, "CATORZE": 14, "QUINZE": 15, "DEZESSEIS": 16,
             "DEZESSETE": 17, "DEZOITO": 18, "DEZENOVE": 19, "VINTE": 20, "TRINTA": 30, "QUARENTA": 40, "CINQUENTA": 50}
ORDINAIS = {"PRIMEIRA": 1, "PRIMEIRO": 1, "SEGUNDA": 2, "SEGUNDO": 2, "TERCEIRA": 3, "TERCEIRO": 3, "QUARTA": 4, "QUARTO": 4,
            "QUINTA": 5, "QUINTO": 5, "SEXTA": 6, "SEXTO": 6, "SETIMA": 7, "SETIMO": 7, "OITAVA": 8, "OITAVO": 8,
            "NONA": 9, "NONO": 9, "DECIMA": 10, "DECIMO": 10}
SEM_NOME = re.compile(r"\bSEM (DENOMINACAO|NOME)\b|^S N$|^SN\b")


def numeros(s):
    ws, out, i = s.split(), [], 0
    while i < len(ws):
        w = ws[i]
        if w in ORDINAIS:
            out.append(str(ORDINAIS[w])); i += 1; continue
        if w in ESPECIAIS or w in UNIDADES:
            v = ESPECIAIS.get(w, UNIDADES.get(w))
            if v >= 20 and i + 2 < len(ws) and ws[i + 1] == "E" and ws[i + 2] in UNIDADES:   # VINTE E CINCO
                v += UNIDADES[ws[i + 2]]; i += 2
            out.append(str(v)); i += 1; continue
        out.append(re.sub(r"^(\d+)(A|O)$", r"\1", w)); i += 1        # 1A, 2O -> 1, 2
    return " ".join(out)


def norm(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def separar(nome):
    """'TRAVESSA MOURA CARVALHO' -> ('TRAVESSA', 'MOURA CARVALHO')"""
    n = norm(nome); partes = n.split(" ")
    if partes and partes[0] in TIPOS:
        return TIPOS[partes[0]], " ".join(partes[1:])
    return "", n


def nucleo(s):
    s = numeros(s)
    s = re.sub(r"\b(PRESIDENTE|PRES|GOVERNADOR|GOV|DOUTOR|DR|PADRE|PE|CORONEL|CEL|SENADOR|SEN|DEPUTADO|DEP|SAO|SANTA|SANTO|NOSSA SENHORA|NS)\b", " ", s)
    s = re.sub(r"\bLL\b", "L", s).replace("LL", "L").replace("TH", "T").replace("Y", "I").replace("PH", "F")
    return " ".join(w for w in s.split() if w not in PALAVRAS_VAZIAS)


def similaridade(a, b):
    na, nb = nucleo(a), nucleo(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    return SequenceMatcher(None, na, nb).ratio()


def ler_cnefe(caminho):
    st = json.load(open(os.path.join(RAIZ, "data/ibge_setores.geojson"), encoding="utf-8"))
    bairro_do_setor = {f["properties"]["cod"]: f["properties"]["bairro"] for f in st["features"]}
    ruas = {}
    with open(caminho, encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter=";"):
            b = bairro_do_setor.get(r["COD_SETOR"][:15])
            if not b:
                continue
            nome = " ".join(x for x in (r["NOM_TIPO_SEGLOGR"], r["NOM_TITULO_SEGLOGR"], r["NOM_SEGLOGR"]) if x).strip()
            if not r["NOM_SEGLOGR"].strip():
                continue
            ru = ruas.setdefault(f"{nome}|{b}", {"nome": nome, "bairro": b, "pontos": [], "enderecos": 0})
            ru["enderecos"] += 1
            if r["NV_GEO_COORD"] == "1":
                ru["pontos"].append((float(r["LATITUDE"]), float(r["LONGITUDE"])))
    return ruas


def distancia_m(lat, lng, geo):
    """Distância (m) do endereço até o traçado devolvido pelo OSM; None se não houver linha."""
    if not geo or geo.get("type") not in ("LineString", "MultiLineString", "Polygon", "MultiPolygon"):
        return None
    from shapely.geometry import Point, shape
    import math
    k = 111_320; kx = k * math.cos(math.radians(lat))
    g = shape(geo)
    from shapely import transform as _t
    g2 = _t(g, lambda c: (c - [lng, lat]) * [kx, k])
    return round(g2.distance(Point(0, 0)), 1)


def ponto_central(pontos):
    """Endereço real mais próximo da mediana (fica sobre a rua, não no meio de uma quadra)."""
    mlat, mlng = statistics.median(p[0] for p in pontos), statistics.median(p[1] for p in pontos)
    return min(pontos, key=lambda p: (p[0] - mlat) ** 2 + (p[1] - mlng) ** 2)


def consultar(cnefe, cache_arq):
    ruas = ler_cnefe(cnefe)
    cache = json.load(open(cache_arq)) if os.path.exists(cache_arq) else {}
    faltam = [k for k, r in ruas.items() if k not in cache and r["pontos"]]
    print(f"{len(ruas)} ruas · {len(cache)} já consultadas · {len(faltam)} a consultar", flush=True)
    for i, k in enumerate(faltam, 1):
        lat, lng = ponto_central(ruas[k]["pontos"])
        url = "https://nominatim.openstreetmap.org/reverse?" + urllib.parse.urlencode(
            {"lat": lat, "lon": lng, "format": "jsonv2", "zoom": 17, "addressdetails": 1, "namedetails": 1,
             "polygon_geojson": 1, "polygon_threshold": 0.00001})
        for tentativa in range(4):
            try:
                res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
                break
            except Exception as e:  # noqa: BLE001
                res = {"erro": str(e)}
                time.sleep(20 * (tentativa + 1))
        cache[k] = {"lat": lat, "lng": lng, "osm_rua": (res.get("address") or {}).get("road"),
                    "osm_tipo": f"{res.get('category')}/{res.get('type')}", "osm_id": f"{res.get('osm_type')}/{res.get('osm_id')}",
                    "osm_lat": res.get("lat"), "osm_lng": res.get("lon"), "erro": res.get("erro"),
                    "dist_m": distancia_m(lat, lng, res.get("geojson"))}
        if i % 25 == 0 or i == len(faltam):
            json.dump(cache, open(cache_arq, "w"), ensure_ascii=False)
            print(f"{i}/{len(faltam)}", flush=True)
        time.sleep(1.5)


def classificar(r, c):
    """Classe de uma rua pela 1ª consulta: (classe, similaridade, distância até a via, nome no OSM)."""
    tipo_i, nome_i = separar(r["nome"])
    osm = c["osm_rua"]
    dist = c.get("dist_m")
    if c.get("erro"):
        return "erro na consulta", 0, dist, osm
    if SEM_NOME.search(norm(r["nome"])):
        return "sem nome no IBGE", 0, dist, osm
    if not osm:
        return "sem nome no OSM", 0, dist, osm
    tipo_o, nome_o = separar(osm)
    sim = similaridade(nome_i, nome_o)
    if sim < 0.75 and (dist is None or dist > 30):
        return "rua não desenhada no OSM", sim, dist, osm
    if sim >= 0.92:
        return ("igual" if not tipo_i or not tipo_o or tipo_i == tipo_o else "tipo diferente"), sim, dist, osm
    if sim >= 0.75:
        return "grafia diferente", sim, dist, osm
    return "nome diferente", sim, dist, osm


SUSPEITAS = {"nome diferente", "sem nome no OSM", "rua não desenhada no OSM"}


def buscar_nome_perto(nome, pontos, folga=0.003):
    """Procura no OSM uma via com o nome do IBGE dentro da área dos endereços (+ ~330 m)."""
    s_ = min(p[0] for p in pontos) - folga; n_ = max(p[0] for p in pontos) + folga
    w_ = min(p[1] for p in pontos) - folga; e_ = max(p[1] for p in pontos) + folga
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": nome.title(), "format": "jsonv2", "limit": 10, "dedupe": 0, "viewbox": f"{w_},{n_},{e_},{s_}", "bounded": 1})
    erro = None
    for tentativa in range(4):
        try:
            res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
            alvo = separar(nome)[1]
            achados = [r.get("name") for r in res if r.get("category") == "highway" and r.get("name")
                       and similaridade(alvo, separar(r["name"])[1]) >= 0.75]
            return {"achou": bool(achados), "nome_osm": achados[0] if achados else None}
        except Exception as e:  # noqa: BLE001
            erro = str(e); time.sleep(20 * (tentativa + 1))
    return {"erro": erro}


def confirmar(cnefe, cache_arq, cache2_arq):
    """2ª passada: para cada rua suspeita, procura o nome do IBGE no OSM perto dos endereços dela.
    Se existir, a divergência era de esquina/largura da via (o OSM tem o nome certo)."""
    ruas = ler_cnefe(cnefe); cache = json.load(open(cache_arq))
    cache2 = json.load(open(cache2_arq)) if os.path.exists(cache2_arq) else {}
    alvos = [k for k in cache if k in ruas and k not in cache2 and ruas[k]["pontos"]
             and classificar(ruas[k], cache[k])[0] in SUSPEITAS]
    print(f"{len(alvos)} ruas suspeitas a confirmar", flush=True)
    for i, k in enumerate(alvos, 1):
        cache2[k] = buscar_nome_perto(ruas[k]["nome"], ruas[k]["pontos"]); time.sleep(1.5)
        if i % 20 == 0 or i == len(alvos):
            json.dump(cache2, open(cache2_arq, "w"), ensure_ascii=False); print(f"{i}/{len(alvos)}", flush=True)


def reclassificar(r, classe, sim, osm, conf):
    """Combina a 1ª consulta com a busca do nome do IBGE nas redondezas."""
    if not conf or classe not in SUSPEITAS or conf.get("erro"):
        return classe, sim, osm
    if conf.get("achou"):   # o OSM tem uma via com esse nome ali perto: não é problema de nome
        o = conf["nome_osm"]
        return "igual", similaridade(separar(r["nome"])[1], separar(o)[1]), o
    return classe, sim, osm


def relatorio(cnefe, cache_arq, saida, cache2_arq=None):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    ruas = ler_cnefe(cnefe); cache = json.load(open(cache_arq))
    cache2 = json.load(open(cache2_arq)) if cache2_arq and os.path.exists(cache2_arq) else {}
    linhas = []
    for k, r in ruas.items():
        c = cache.get(k)
        if not c:
            continue
        classe, sim, dist, osm = classificar(r, c)
        classe, sim, osm = reclassificar(r, classe, sim, osm, cache2.get(k))
        linhas.append({"bairro": r["bairro"], "ibge": r["nome"].title(), "osm": osm or "", "classe": classe, "sim": round(sim, 2),
                       "enderecos": r["enderecos"], "lat": c["lat"], "lng": c["lng"], "dist": dist,
                       "link_osm": f"https://www.openstreetmap.org/?mlat={c['lat']}&mlon={c['lng']}#map=19/{c['lat']}/{c['lng']}",
                       "editar": f"https://www.openstreetmap.org/edit#map=19/{c['lat']}/{c['lng']}"})
    ordem = {"nome diferente": 0, "sem nome no OSM": 1, "rua não desenhada no OSM": 2, "grafia diferente": 3, "tipo diferente": 4,
             "sem nome no IBGE": 5, "erro na consulta": 6, "igual": 7}
    linhas.sort(key=lambda l: (ordem[l["classe"]], -l["enderecos"]))
    wb = Workbook(); ws = wb.active; ws.title = "Ruas"
    cab = ["Situação", "Bairro", "Nome no IBGE (Censo 2022)", "Nome no mapa (OSM)", "Endereços", "Similaridade", "Distância até a via (m)", "Ver no mapa", "Editar no OSM", "Lat", "Lng"]
    ws.append(cab)
    cores = {"nome diferente": "F4CCCC", "sem nome no OSM": "FCE5CD", "rua não desenhada no OSM": "FCE5CD", "grafia diferente": "FFF2CC",
             "tipo diferente": "FFF2CC", "sem nome no IBGE": "EEEEEE", "igual": "D9EAD3", "erro na consulta": "EEEEEE"}
    for l in linhas:
        ws.append([l["classe"], l["bairro"], l["ibge"], l["osm"], l["enderecos"], l["sim"], l["dist"], "abrir", "editar", l["lat"], l["lng"]])
        for cel in ws[ws.max_row]:
            cel.fill = PatternFill("solid", fgColor=cores[l["classe"]])
        ws.cell(ws.max_row, 8).hyperlink = l["link_osm"]; ws.cell(ws.max_row, 9).hyperlink = l["editar"]
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="2F6F6D")
    for col, w in zip("ABCDEFGHIJK", [24, 20, 42, 42, 10, 12, 12, 10, 10, 11, 11]):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"; ws.auto_filter.ref = ws.dimensions
    # Resumo por bairro
    rs = wb.create_sheet("Resumo por bairro")
    rs.append(["Bairro", "Ruas", "Iguais", "Grafia/tipo diferente", "Nome diferente", "Sem nome no OSM", "Não desenhada no OSM", "% nome errado ou ausente"])
    for b in sorted({l["bairro"] for l in linhas}):
        ls = [l for l in linhas if l["bairro"] == b]
        cnt = lambda *cs: sum(1 for l in ls if l["classe"] in cs)
        prob = cnt("nome diferente", "sem nome no OSM")
        validas = len(ls) - cnt("sem nome no IBGE", "erro na consulta")
        rs.append([b, len(ls), cnt("igual"), cnt("grafia diferente", "tipo diferente"), cnt("nome diferente"), cnt("sem nome no OSM"),
                   cnt("rua não desenhada no OSM"), round(100 * prob / max(validas, 1), 1)])
    for c in rs[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="2F6F6D")
    for col, w in zip("ABCDEFGH", [22, 8, 8, 20, 16, 16, 20, 22]):
        rs.column_dimensions[col].width = w
    wb.save(saida)
    tot = {k: sum(1 for l in linhas if l["classe"] == k) for k in ordem}
    print(json.dumps(tot, ensure_ascii=False), "| total", len(linhas))
    return linhas


if __name__ == "__main__":
    if sys.argv[1] == "consultar":
        consultar(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "confirmar":
        confirmar(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        relatorio(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5] if len(sys.argv) > 5 else None)
