"""Gera data/ruas_ibge.geojson: rótulos com o nome oficial das ruas (CNEFE 2022 – IBGE) para a camada
"Nomes oficiais (IBGE)" do mapa.

Para cada rua (nome + bairro) nos bairros de estudo, usa os endereços com coordenada original do Censo:
  - direção da rua = eixo principal da nuvem de endereços (PCA), em metros;
  - um rótulo a cada ~400 m ao longo desse eixo (ruas curtas: 1 rótulo), no endereço real mais central do trecho;
  - ângulo do texto acompanhando a rua (sempre legível, entre -90° e 90°).
Ruas "sem denominação" no IBGE são ignoradas.

Uso: python3 scripts/gerar_nomes_ibge.py <1501402_BELEM.csv>
"""
import json, math, os, re, statistics, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from auditar_ruas import ler_cnefe, norm, SEM_NOME, RAIZ  # noqa: E402

PASSO_M = 400
MINUSCULAS = {"De", "Da", "Do", "Das", "Dos", "E"}


def titulo(nome):
    ws = nome.title().split()
    return " ".join(w.lower() if i and w in MINUSCULAS else w for i, w in enumerate(ws))


def rotulos(pontos):
    lat0 = statistics.mean(p[0] for p in pontos); lng0 = statistics.mean(p[1] for p in pontos)
    k = 111_320; kx = k * math.cos(math.radians(lat0))
    xy = [((p[1] - lng0) * kx, (p[0] - lat0) * k) for p in pontos]
    sxx = sum(x * x for x, _ in xy); syy = sum(y * y for _, y in xy); sxy = sum(x * y for x, y in xy)
    ang = 0.5 * math.atan2(2 * sxy, sxx - syy)                      # eixo principal
    ux, uy = math.cos(ang), math.sin(ang)
    proj = sorted(((x * ux + y * uy), p) for (x, y), p in zip(xy, pontos))
    comp = proj[-1][0] - proj[0][0]
    n = max(1, round(comp / PASSO_M))
    graus = -math.degrees(ang)                                         # CSS: rotação no sentido horário
    if graus > 90: graus -= 180
    if graus < -90: graus += 180
    if len(pontos) < 3: graus = 0
    saida = []
    for i in range(n):
        trecho = proj[int(i * len(proj) / n): int((i + 1) * len(proj) / n)] or proj
        meio = statistics.median(t for t, _ in trecho)
        lat, lng = min(trecho, key=lambda t: abs(t[0] - meio))[1]
        saida.append((lat, lng))
    return saida, round(graus, 1), comp


def main(cnefe):
    ruas = ler_cnefe(cnefe)
    feats = []
    for r in ruas.values():
        if SEM_NOME.search(norm(r["nome"])) or not r["pontos"]:
            continue
        pts, graus, comp = rotulos(r["pontos"])
        for lat, lng in pts:
            feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
                          "properties": {"n": titulo(r["nome"]), "a": graus, "b": r["bairro"], "e": r["enderecos"]}})
    destino = os.path.join(RAIZ, "data", "ruas_ibge.geojson")
    json.dump({"type": "FeatureCollection", "fonte": "IBGE – CNEFE, Censo Demográfico 2022", "features": feats},
              open(destino, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(feats), "rótulos ·", round(os.path.getsize(destino) / 1024), "KB")


if __name__ == "__main__":
    main(sys.argv[1])
