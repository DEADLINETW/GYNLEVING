// Service worker do Sistema de Treino (permite uso offline e instalação do app)

// Versão do cache. AUMENTE este número (v1 -> v2 -> v3...) a cada atualização do app,
// assim o celular descarta os arquivos antigos e baixa os novos.
const VERSAO_CACHE = 'sistema-treino-v5';

// Prefixo comum dos caches deste app (usado para limpar apenas os caches dele)
const PREFIXO_CACHE = 'sistema-treino-';

// Arquivos pré-carregados na instalação.
// Caminhos RELATIVOS ao sw.js, pois o app pode ficar numa subpasta (ex.: GitHub Pages /repo/).
const ARQUIVOS_PRECACHE = [
  './',
  './index.html',
  './efeitos.css',   // estilos dos efeitos visuais (holograma, animações)
  './efeitos.js',    // código dos efeitos visuais (fundo vivo, inclinação 3D)
  './manifest.json',
  './icone.svg',
  './icone-192.png',
  './icone-512.png',
  // Fontes futuristas locais (Orbitron variável e Rajdhani 500/600/700), para funcionar offline
  './fontes/orbitron.woff2',
  './fontes/rajdhani-500.woff2',
  './fontes/rajdhani-600.woff2',
  './fontes/rajdhani-700.woff2'
];

// INSTALL: roda quando o service worker é instalado pela primeira vez (ou em nova versão)
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    // Abre o cache desta versão e guarda todos os arquivos da lista
    caches.open(VERSAO_CACHE).then((cache) => cache.addAll(ARQUIVOS_PRECACHE))
  );
  // Ativa a nova versão imediatamente, sem esperar fechar as abas antigas
  self.skipWaiting();
});

// ACTIVATE: roda quando a nova versão assume o controle
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nomes) =>
      Promise.all(
        nomes
          // Só mexe nos caches deste app que não sejam a versão atual
          .filter((nome) => nome.startsWith(PREFIXO_CACHE) && nome !== VERSAO_CACHE)
          .map((nome) => caches.delete(nome))
      )
    )
  );
  // Passa a controlar as abas já abertas imediatamente
  self.clients.claim();
});

// FETCH: intercepta os pedidos de rede do app
self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;

  // Ignora tudo que não seja GET
  if (pedido.method !== 'GET') return;

  // Ignora pedidos para outros domínios (só trata o mesmo origin)
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;

  // Navegação (abrir a página): REDE PRIMEIRO, cache como reserva
  if (pedido.mode === 'navigate') {
    evento.respondWith(
      fetch(pedido)
        .then((resposta) => {
          // Com internet: guarda uma cópia atualizada do index.html para uso offline
          if (resposta && resposta.ok) {
            const copia = resposta.clone();
            caches.open(VERSAO_CACHE).then((cache) => cache.put('./index.html', copia));
          }
          return resposta;
        })
        // Sem internet: devolve o index.html guardado no cache
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Demais arquivos (ícones, manifest etc.): CACHE PRIMEIRO, rede como reserva
  evento.respondWith(
    caches.match(pedido).then((emCache) => {
      // Se já está no cache, usa direto (rápido e funciona offline)
      if (emCache) return emCache;

      // Senão busca na rede e guarda no cache as respostas OK
      return fetch(pedido).then((resposta) => {
        if (resposta && resposta.ok) {
          const copia = resposta.clone();
          caches.open(VERSAO_CACHE).then((cache) => cache.put(pedido, copia));
        }
        return resposta;
      });
    })
  );
});
