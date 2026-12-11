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
   - La mappa (.pmtiles, 55 MB letti a pezzi): dal 10/12/2026 si tengono i pezzi già scaricati
     (al massimo MAX_TESSERE, ~200 KB l'uno), in una copia a parte. Su una rete lenta lo sfondo
     della provincia (~1 MB) arrivava in mezzo minuto a ogni apertura; ora solo la prima volta.
     Se la mappa sul server cambia, pmtiles.js se ne accorge (ETag) e richiede con cache "reload":
     allora si va al server e la copia si aggiorna.
   - Niente cache per: altri siti (GoatCounter compreso), le immagini di /media/, le richieste
     che non sono GET.
   Nessun dato personale: solo file pubblici del sito. Si cancella con i dati del sito nel
   browser o dal pulsante della pagina privacy. Cambia VERSIONE per buttare le copie vecchie. */

const VERSIONE = "eb-3";
const MAX_VOCI = 120;
const TESSERE = "eb-tessere-1";
const MAX_TESSERE = 90;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSIONE && k !== TESSERE) await caches.delete(k);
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

// Un pezzo della mappa: la Cache API non tiene le risposte 206, quindi si salva il corpo come 200
// sotto un indirizzo che contiene il pezzo chiesto, e si rifà la 206 quando serve.
async function pezzoMappa(e) {
  const req = e.request;
  const range = req.headers.get("range");
  const u = new URL(req.url);
  const chiave = `${u.origin}${u.pathname}?pezzo=${encodeURIComponent(range)}`;
  const c = await caches.open(TESSERE);
  if (req.cache !== "reload" && req.cache !== "no-store") {
    const copia = await c.match(chiave);
    if (copia) {
      const corpo = await copia.arrayBuffer();
      return new Response(corpo, { status: 206, headers: {
        "Content-Type": copia.headers.get("Content-Type") || "application/octet-stream",
        "Content-Range": copia.headers.get("X-Content-Range"),
        "Content-Length": String(corpo.byteLength),
        ...(copia.headers.get("ETag") ? { ETag: copia.headers.get("ETag") } : {}),
      } });
    }
  }
  const r = await fetch(req);
  if (r.status === 206 && r.headers.get("Content-Range")) {
    e.waitUntil((async () => {
      const corpo = await r.clone().arrayBuffer();
      await c.put(chiave, new Response(corpo, { headers: {
        "Content-Type": r.headers.get("Content-Type") || "application/octet-stream",
        "X-Content-Range": r.headers.get("Content-Range"),
        ...(r.headers.get("ETag") ? { ETag: r.headers.get("ETag") } : {}),
      } }));
      const chiavi = await c.keys();
      for (const k of chiavi.slice(0, Math.max(0, chiavi.length - MAX_TESSERE))) await c.delete(k);
    })().catch(() => {}));
  }
  return r;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (u.pathname.endsWith(".pmtiles")) {
    if (req.headers.has("range")) e.respondWith(pezzoMappa(e));
    return;
  }
  if (req.headers.has("range")) return;
  if (u.pathname.startsWith("/media/") || u.pathname === "/sw.js") return;

  if (req.mode === "navigate" || u.pathname.startsWith("/dati/") || u.pathname.endsWith(".html")) {
    e.respondWith(primaLaRete(e));
  } else if (u.searchParams.has("v")) {
    e.respondWith(primaLaCopia(e, false));
  } else {
    e.respondWith(primaLaCopia(e, true));
  }
});
