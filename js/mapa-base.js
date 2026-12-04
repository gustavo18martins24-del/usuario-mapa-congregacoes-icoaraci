/* "Mapa da Secretaria": mapa base vetorial gratuito com os nomes oficiais das ruas.
 *
 *  - Vias, hierarquia e pontos de referência: OpenStreetMap vetorial servido pelo OpenFreeMap
 *    (gratuito, sem chave, sem limite de uso). Estilo de partida em data/estilo-base.json ("liberty").
 *  - Nomes das ruas DENTRO dos 12 bairros: Base de Faces de Logradouros do IBGE (Censo 2022),
 *    em data/ruas_ibge_eixos.geojson (gerado por scripts/gerar_mapa_base.py). Fora da área: nomes do OSM.
 *  - Cores da paleta do site; desenhado pelo MapLibre GL dentro do Leaflet (plugin maplibre-gl-leaflet).
 */
window.MapaBase = (() => {
  'use strict';
  const COR = { fundo: '#f6f1e8', agua: '#b9d3df', tronco: '#f3d58c', troncoBorda: '#c99a2e', sec: '#fbe9bd', secBorda: '#d9b66a',
                expressa: '#f2b993', expressaBorda: '#d8743f', menorBorda: '#d6cdbd' };

  // O navegador consegue desenhar mapas vetoriais (WebGL)?
  function suportado() {
    try {
      const c = document.createElement('canvas');
      return !!(window.maplibregl && L.maplibreGL && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch { return false; }
  }

  async function estilo() {
    const [s, area] = await Promise.all([
      fetch('data/estilo-base.json').then((r) => r.json()),
      fetch('data/area_estudo.geojson').then((r) => r.json()),
    ]);
    const pinta = (l, prop, v) => { l.paint = l.paint || {}; l.paint[prop] = v; };
    s.layers.forEach((l) => {
      const id = l.id;
      if (id === 'background') pinta(l, 'background-color', COR.fundo);
      else if (id.startsWith('water') && l.type === 'fill') pinta(l, 'fill-color', COR.agua);
      else if (l.type === 'line' && /^(road|bridge|tunnel)_/.test(id)) {
        if (/trunk_primary$/.test(id)) pinta(l, 'line-color', COR.tronco);
        else if (/trunk_primary_casing$/.test(id)) pinta(l, 'line-color', COR.troncoBorda);
        else if (/secondary_tertiary$/.test(id) || /_link$/.test(id)) pinta(l, 'line-color', COR.sec);
        else if (/secondary_tertiary_casing$/.test(id) || /_link_casing$/.test(id)) pinta(l, 'line-color', COR.secBorda);
        else if (/motorway(_link)?$/.test(id)) pinta(l, 'line-color', COR.expressa);
        else if (/motorway(_link)?_casing$/.test(id)) pinta(l, 'line-color', COR.expressaBorda);
        else if (/(minor|service_track)_casing$/.test(id)) pinta(l, 'line-color', COR.menorBorda);
      }
    });
    // Dentro da área de estudo, os nomes de rua do OSM dão lugar aos nomes oficiais do IBGE.
    // Nomes de bairro do OSM (itálico) somem dentro da área: lá vale o rótulo do limite oficial do IBGE (evita nome duplicado).
    s.layers.filter((l) => l.id === 'label_other' || l.id === 'label_village').forEach((l) => {
      l.filter = ['all', l.filter || true, ['!', ['within', area]]];
    });
    s.layers.filter((l) => l.id.startsWith('highway-name')).forEach((l) => {
      l.filter = ['all', l.filter || true, ['!', ['within', area]]];
    });
    s.sources.ibge = { type: 'geojson', data: new URL('data/ruas_ibge_eixos.geojson', location.href).href };
    const antes = s.layers.findIndex((l) => l.id.startsWith('highway-name'));
    s.layers.splice(antes, 0, {
      id: 'ibge-nomes', type: 'symbol', source: 'ibge', minzoom: 14,
      layout: {
        'symbol-placement': 'line', 'symbol-spacing': 280, 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 17, 12.5, 19, 14], 'text-max-angle': 35, 'text-padding': 4,
      },
      paint: { 'text-color': '#24414a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
    });
    return s;
  }

  // Cria a camada Leaflet do mapa vetorial (ou null se o navegador não suportar).
  async function criarCamada() {
    if (!suportado()) return null;
    const s = await estilo();
    return L.maplibreGL({
      style: s,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · Nomes de ruas: IBGE (Censo 2022)',
    });
  }

  return { suportado, estilo, criarCamada };
})();
