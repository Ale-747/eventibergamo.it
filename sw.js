/* Service worker di eventibergamo.it: il sito installabile (dal 3/12/2026).

   Cosa fa, e basta: tiene una copia dei file del sito nel browser, così si apre in fretta e,
   senza rete, mostra l'ultima versione vista invece di una pagina d'errore.
   - Pagine e dati degli eventi (/dati/): prima la rete, sempre. La copia serve solo offline,
     così gli eventi non sono mai vecchi quando c'è connessione. "La rete" vuol dire il server
     (cache: "no-cache", dal 10/12/2026): prima la chiedeva alla cache HTTP del browser, che
     GitHub Pages fa durare 10 minuti, e dopo un push la pagina vecchia chiedeva l'app.js vecchio.
   - File con la firma (stile.css?v=…, app.js?v=…): non cambiano mai a parità di indirizzo,
     quindi si prendono dalla copia.
   - Font, icone, librerie della mappa: dalla copia, e intanto si riscaricano.
   - Niente cache per: altri siti (GoatCounter compreso), la mappa .pmtiles (grande e letta a
     pezzi), le immagini di /media/, le richieste che non sono GET.
   Nessun dato personale: solo file pubblici del sito. Si cancella con i dati del sito nel
   browser o dal pulsante della pagina privacy. Cambia VERSIONE per buttare le copie vecchie. */

const VERSIONE = "eb-2";
const MAX_VOCI = 120;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSIONE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function metti(req, risposta) {
  if (!risposta || !risposta.ok || risposta.type !== "basic") return;
  const c = await caches.open(VERSIONE);
  await c.put(req, risposta);
  const chiavi = await c.keys();
  for (const k of chiavi.slice(0, Math.max(0, chiavi.length - MAX_VOCI))) await c.delete(k);
}

// La stessa richiesta, ma che chiede al server se la pagina è cambiata (un 304 se no: costa poco).
function dalServer(req) {
  try { return new Request(req, { cache: "no-cache" }); } catch { return req; }
}

async function primaLaRete(e) {
  try {
    const r = await fetch(dalServer(e.request));
    e.waitUntil(metti(e.request, r.clone()));
    return r;
  } catch (err) {
    const copia = await caches.match(e.request, { ignoreSearch: e.request.mode === "navigate" });
    if (copia) return copia;
    if (e.request.mode === "navigate") {
      const home = await caches.match("/");
      if (home) return home;
    }
    throw err;
  }
}

async function primaLaCopia(e, aggiorna) {
  const copia = await caches.match(e.request);
  const rete = fetch(e.request).then((r) => { e.waitUntil(metti(e.request, r.clone())); return r; });
  if (copia) {
    if (aggiorna) e.waitUntil(rete.catch(() => {}));
    return copia;
  }
  return rete;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (u.pathname.endsWith(".pmtiles") || u.pathname.startsWith("/media/") || u.pathname === "/sw.js") return;

  if (req.mode === "navigate" || u.pathname.startsWith("/dati/") || u.pathname.endsWith(".html")) {
    e.respondWith(primaLaRete(e));
  } else if (u.searchParams.has("v")) {
    e.respondWith(primaLaCopia(e, false));
  } else {
    e.respondWith(primaLaCopia(e, true));
  }
});
