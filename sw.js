// Service worker: torna o site instalável e sempre busca a versão mais nova na rede.
// O cache só serve de reserva quando estiver sem internet. Por isso as telas e o código
// principal são guardados já na instalação; os demais arquivos, na primeira vez que forem usados.
const CACHE = 'secretaria-v6';
const ESSENCIAIS = [
  './', 'index.html', 'imprimir.html', 'mapa.html', 'manifest.webmanifest', 'css/estilo.css', 'css/tema.css', 'css/mapa.css',
  'fontes/inter.woff2', 'fontes/instrument-serif.woff2', 'fontes/newsreader.woff2',
  'js/config.js', 'js/dados.js', 'js/membros.js', 'js/app.js', 'js/mapa-base.js',
  'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/maplibre-gl.css', 'vendor/maplibre-gl.js', 'vendor/leaflet-maplibre-gl.js',
  'vendor/turf.min.js', 'vendor/xlsx.full.min.js', 'vendor/supabase.js',
  'data/estrutura.json', 'data/estilo-base.json', 'data/area_estudo.geojson', 'data/ibge_bairros.geojson', 'data/localidades.json',
  'data/apelidos_selfmaster.json', 'icones/icone-192.png',
  'icones/logo-branca.png', 'icones/simbolo-petroleo.png', 'icones/simbolo-branco.png',
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Um arquivo que falhar não impede os outros (nem a instalação).
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ESSENCIAIS.map((u) => c.add(new Request(u, { cache: 'no-cache' })).catch(() => {})))));
});
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then((resp) => {
      if (resp.ok) { const copia = resp.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
      return resp;
    }).catch(async () => (await caches.match(req, { ignoreSearch: true }))
      || (req.mode === 'navigate' && await caches.match('index.html'))
      || Response.error()),
  );
});
