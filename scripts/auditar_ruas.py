"""Auditoria dos nomes de ruas do OpenStreetMap contra o CNEFE 2022 (IBGE).

Para cada rua do CNEFE nos bairros de estudo (data/ibge_setores.geojson), pega o endereço mais central
dela (coordenada original do recenseador) e pergunta ao OSM (Nominatim, geocodificação reversa) qual é
a rua naquele ponto. Compara os dois nomes e classifica.

Uso:
  python3 scripts/auditar_ruas.py consultar <cnefe.csv> <cache.json>   # demorado: 1 consulta a cada 1,5 s, retomável
  python3 scripts/auditar_ruas.py relatorio <cnefe.csv> <cache.json> <saida.xlsx>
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
            {"lat": lat, "lon": lng, "format": "jsonv2", "zoom": 17, "addressdetails": 1, "namedetails": 1})
        for tentativa in range(4):
            try:
                res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
                break
            except Exception as e:  # noqa: BLE001
                res = {"erro": str(e)}
                time.sleep(20 * (tentativa + 1))
        cache[k] = {"lat": lat, "lng": lng, "osm_rua": (res.get("address") or {}).get("road"),
                    "osm_tipo": f"{res.get('category')}/{res.get('type')}", "osm_id": f"{res.get('osm_type')}/{res.get('osm_id')}",
                    "osm_lat": res.get("lat"), "osm_lng": res.get("lon"), "erro": res.get("erro")}
        if i % 25 == 0 or i == len(faltam):
            json.dump(cache, open(cache_arq, "w"), ensure_ascii=False)
            print(f"{i}/{len(faltam)}", flush=True)
        time.sleep(1.5)


def relatorio(cnefe, cache_arq, saida):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    ruas = ler_cnefe(cnefe); cache = json.load(open(cache_arq))
    linhas = []
    for k, r in ruas.items():
        c = cache.get(k)
        if not c:
            continue
        tipo_i, nome_i = separar(r["nome"])
        osm = c["osm_rua"]
        if c.get("erro"):
            classe = "erro na consulta"; sim = 0
        elif not osm:
            classe = "sem nome no OSM"; sim = 0
        else:
            tipo_o, nome_o = separar(osm)
            sim = similaridade(nome_i, nome_o)
            if sim >= 0.92:
                classe = "igual" if not tipo_i or not tipo_o or tipo_i == tipo_o else "tipo diferente"
            elif sim >= 0.75:
                classe = "grafia diferente"
            else:
                classe = "nome diferente"
        linhas.append({"bairro": r["bairro"], "ibge": r["nome"].title(), "osm": osm or "", "classe": classe, "sim": round(sim, 2),
                       "enderecos": r["enderecos"], "lat": c["lat"], "lng": c["lng"],
                       "link_osm": f"https://www.openstreetmap.org/?mlat={c['lat']}&mlon={c['lng']}#map=19/{c['lat']}/{c['lng']}",
                       "editar": f"https://www.openstreetmap.org/edit#map=19/{c['lat']}/{c['lng']}"})
    ordem = {"nome diferente": 0, "sem nome no OSM": 1, "grafia diferente": 2, "tipo diferente": 3, "erro na consulta": 4, "igual": 5}
    linhas.sort(key=lambda l: (ordem[l["classe"]], -l["enderecos"]))
    wb = Workbook(); ws = wb.active; ws.title = "Ruas"
    cab = ["Situação", "Bairro", "Nome no IBGE (Censo 2022)", "Nome no mapa (OSM)", "Endereços", "Similaridade", "Ver no mapa", "Editar no OSM", "Lat", "Lng"]
    ws.append(cab)
    cores = {"nome diferente": "F4CCCC", "sem nome no OSM": "FCE5CD", "grafia diferente": "FFF2CC", "tipo diferente": "FFF2CC", "igual": "D9EAD3", "erro na consulta": "EEEEEE"}
    for l in linhas:
        ws.append([l["classe"], l["bairro"], l["ibge"], l["osm"], l["enderecos"], l["sim"], l["link_osm"], l["editar"], l["lat"], l["lng"]])
        for cel in ws[ws.max_row]:
            cel.fill = PatternFill("solid", fgColor=cores[l["classe"]])
        ws.cell(ws.max_row, 7).hyperlink = l["link_osm"]; ws.cell(ws.max_row, 8).hyperlink = l["editar"]
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="2F6F6D")
    for col, w in zip("ABCDEFGHIJ", [18, 20, 42, 42, 10, 12, 14, 14, 11, 11]):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"; ws.auto_filter.ref = ws.dimensions
    # Resumo por bairro
    rs = wb.create_sheet("Resumo por bairro")
    rs.append(["Bairro", "Ruas", "Iguais", "Grafia/tipo diferente", "Nome diferente", "Sem nome no OSM", "% com problema"])
    for b in sorted({l["bairro"] for l in linhas}):
        ls = [l for l in linhas if l["bairro"] == b]
        cnt = lambda *cs: sum(1 for l in ls if l["classe"] in cs)
        prob = cnt("nome diferente", "sem nome no OSM")
        rs.append([b, len(ls), cnt("igual"), cnt("grafia diferente", "tipo diferente"), cnt("nome diferente"), cnt("sem nome no OSM"), round(100 * prob / len(ls), 1)])
    for c in rs[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="2F6F6D")
    for col, w in zip("ABCDEFG", [22, 8, 8, 20, 16, 16, 15]):
        rs.column_dimensions[col].width = w
    wb.save(saida)
    tot = {k: sum(1 for l in linhas if l["classe"] == k) for k in ordem}
    print(json.dumps(tot, ensure_ascii=False), "| total", len(linhas))
    return linhas


if __name__ == "__main__":
    if sys.argv[1] == "consultar":
        consultar(sys.argv[2], sys.argv[3])
    else:
        relatorio(sys.argv[2], sys.argv[3], sys.argv[4])
