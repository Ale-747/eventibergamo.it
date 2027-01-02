/* La pagina unica di Eventibergamo (dal 3/12/2026 il sito non è più fatto a guide).

   Legge /dati/corrente.json — le giornate da ieri in avanti, con tutti gli eventi, e
   il cinema in programma — e decide qui, nel browser, cos'è "oggi": così il sito si
   riallinea da solo anche se nessuno lo rigenera. Le stesse righe sono già scritte
   nell'HTML da statico.py (per Google); questo script le riscrive e ci mette sopra
   filtri, ricerca e mappa.

   Tre porte, un solo script: / (tutto), /oggi/ e /weekend/. Cambia solo il filtro
   "quando" di partenza, che statico.py scrive in `data-quando` su #app. I filtri
   finiscono anche nell'indirizzo (?quando=…&zona=…), così una ricerca si condivide.

   Dal 2/1/2027 anche le pagine zona (/zona/val-seriana/): `data-zona-pagina` su #app, e tutto vale
   sui soli eventi di quella zona.

   Dal 4/12/2026 anche le pagine giorno (/2026/12/04-venerdi/): statico.py scrive
   `data-giorno` su #app e qui si montano gli stessi filtri (categorie, Filtri con zona,
   orario, prezzo e parole chiave, ricerca, mappa, Salvati, Vicino a me), sugli eventi di
   quel giorno soli. Restano la testata e il piede della pagina (giorni vicini, mese, trama
   di link); niente riga "quando", niente fila delle locandine, niente tour. Una giornata
   che non è in corrente.json (più vecchia di ieri) resta com'è, senza filtri. */

const ROMA = "Europe/Rome";
const $ = (sel) => document.querySelector(sel);

function oggiRoma() {
  // 'sv-SE' dà già AAAA-MM-GG; il fuso lo impone la timeZone, non il browser di chi guarda.
  return new Intl.DateTimeFormat("sv-SE", { timeZone: ROMA }).format(new Date());
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/* Per cercare: minuscolo, senza accenti e senza punteggiatura. */
function norm(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/* Il contatore delle azioni (11/12/2026): window.conta la mette statico.py (CONTATORE), manda a
   GoatCounter un evento senza cookie. Si contano solo nomi fissi o presi dai dati (luogo, categoria,
   zona), mai quello che scrivi nella ricerca né dove sei. Vedi /privacy/. */
function conta(p, t) { try { window.conta?.(p, t); } catch { /* il contatore non deve rompere niente */ } }
const sigla = (s) => norm(s).replace(/ /g, "-").slice(0, 40) || "senza-luogo";
// Un'azione su un evento: nel percorso l'indirizzo fisso della sua pagina (/evento/<chiave>/, mai
// cancellato: il cruscotto lo ricollega a nome, data e locale con dati/eventi.json); senza pagina, il locale.
function contaEvento(azione, e, da) {
  const k = e.pagina?.match(/\/evento\/([^/]+)/)?.[1];
  conta(k ? `${azione}/${k}` : `${azione}/locale/${sigla(e.luogo)}`, `${e.nome} · ${e.luogo ?? ""} · da ${da}`);
}

function badgePrezzo(p) {
  const tipo = p?.tipo ?? "nd";
  if (tipo === "nd") return { testo: "n.d.", cls: "prezzo nd" };
  if (tipo === "gratis") return { testo: "gratis", cls: "prezzo" };
  const v = Number.isInteger(p.valore) ? p.valore : String(p.valore).replace(".", ",");
  return { testo: tipo === "da" ? `da ${v}€` : `${v}€`, cls: "prezzo pay" };
}

const GIORNI_IT = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MESI_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
                 "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

function dataUTC(iso) {
  const [a, m, g] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g));
}
function piuGiorni(iso, n) {
  const x = dataUTC(iso);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
function nomeGiorno(iso) { return GIORNI_IT[dataUTC(iso).getUTCDay()]; }
function giornoMese(iso) {
  const x = dataUTC(iso);
  return `${x.getUTCDate()} ${MESI_IT[x.getUTCMonth()]}`;
}
/* Lo slug delle pagine giorno, uguale a GIORNI_SLUG di statico.py: se i due
   divergono, i titoli dei giorni portano a un 404. */
const GIORNI_SLUG = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];
function urlGiorno(iso) {
  const [a, m, g] = iso.split("-");
  return `/${a}/${m}/${g}-${GIORNI_SLUG[dataUTC(iso).getUTCDay()]}/`;
}

/* ------------------------------------------------------------------ quando

   I filtri di data. "Weekend" è venerdì–domenica di questa settimana (da sabato o
   domenica, quello in corso); "Stasera" è oggi dalle 17 in poi, più quelli senza
   ora. Stessi conti di giorni_vetrina() in statico.py. */

const QUANDO = [
  ["tutto", "Tutto"], ["oggi", "Oggi"], ["stasera", "Stasera"], ["domani", "Domani"],
  ["weekend", "Weekend"],
];

function giorniDi(quando, oggi, disponibili) {
  if (quando === "oggi" || quando === "stasera") return [oggi];
  if (quando === "domani") return [piuGiorni(oggi, 1)];
  if (quando === "7") return disponibili.filter((d) => d >= oggi && d <= piuGiorni(oggi, 6));
  if (quando === "weekend") {
    const wd = dataUTC(oggi).getUTCDay();           // 0 domenica … 6 sabato
    const ven = wd === 6 ? piuGiorni(oggi, -1) : wd === 0 ? piuGiorni(oggi, -2) : piuGiorni(oggi, 5 - wd);
    return [ven, piuGiorni(ven, 1), piuGiorni(ven, 2)].filter((d) => d >= oggi);
  }
  if (/^\d{4}-\d\d-\d\d$/.test(quando)) return [quando];
  return disponibili.filter((d) => d >= oggi);      // "tutto"
}

/* Le fasce orarie contano l'ora d'inizio. Le 5 del mattino chiudono la notte. */
const FASCE = [
  ["mattina", "Mattina", "prima delle 12"],
  ["pomeriggio", "Pomeriggio", "12–18"],
  ["sera", "Sera", "18–22"],
  ["notte", "Notte", "dalle 22"],
];
function fasciaDi(ora) {
  if (!ora) return "";
  const h = Number(String(ora).slice(0, 2));
  if (h < 5 || h >= 22) return "notte";
  if (h < 12) return "mattina";
  if (h < 18) return "pomeriggio";
  return "sera";
}

/* Le sei zone (dal 2/1/2027) e la pagina di ognuna: stessi nomi e indirizzi di tools/zone.py
   (`python3 tools/zone.py --prova` controlla che siano uguali). Un profilo salvato o un link
   condiviso con le quattro di prima vale ancora: ZONE_PRIMA lo traduce. */
const ZONE_PAGINE = { "Bergamo città": "bergamo-citta", "Hinterland": "hinterland", "Isola": "isola", "Bassa": "bassa",
  "Val Seriana": "val-seriana", "Val Brembana e Imagna": "val-brembana-e-imagna" };
const ZONE = Object.keys(ZONE_PAGINE);
const ZONE_PRIMA = { Centro: ["Bergamo città", "Hinterland"], Valli: ["Val Seriana", "Val Brembana e Imagna"] };
const zoneBuone = (lista) => [...new Set(lista.flatMap((z) => ZONE_PRIMA[z] ?? [z]))].filter((z) => ZONE.includes(z));

/* Il sito ha due settimane di eventi. In «Tutto» se ne mostrano 7 giorni (il prossimo weekend c'è
   sempre dentro dal lunedì al venerdì), gli altri col bottone in fondo: la pagina resta leggera.
   Stesso numero di GIORNI_A_VISTA in statico.py. */
const GIORNI_A_VISTA = 7;

/* «Weekend» (e «Oggi») non restano mai vuoti: senza eventi in quei giorni, i primi che vengono. */
function giorniScelti(f, oggi, disponibili) {
  const scelti = giorniDi(f.quando, oggi, disponibili);
  const vivi = disponibili.filter((d) => d >= oggi);
  const ripiego = ["weekend", "oggi"].includes(f.quando) && vivi.length > 0 && !scelti.some((d) => vivi.includes(d));
  return { giorni: ripiego ? vivi.slice(0, 4) : scelti, ripiego };
}

/* ------------------------------------------------------------------ righe */

function ore(e) {
  if (!e.ora) return '<div class="ora">—</div>';
  return `<div class="ora">${esc(e.ora)}${e.ora_fine ? `<small>→ ${esc(e.ora_fine)}</small>` : ""}</div>`;
}

/* Dove porta un evento toccato in una lista (dal 7/12/2026): alla sua pagina (`pagina`,
   /evento/…), nella stessa scheda; da lì si va alla fonte. Solo un evento senza pagina porta
   fuori, alla fonte (`link`, lo decide tools/link_eventi.py). Senza nessuno dei due, niente link. */
function versoEvento(e) {
  if (e.pagina) return `href="${esc(e.pagina)}"`;
  return e.link ? `href="${esc(e.link)}" target="_blank" rel="noopener nofollow"` : "";
}

/* Il nome è un link che copre tutta la riga (stile.css, `.vai::after`). Le parole chiave
   restano bottoni sopra il link. Stesso markup di riga_evento() in statico.py. */
function riga(e, i, icona, data) {
  const p = badgePrezzo(e.prezzo);
  // La chiave di Salva e del ritorno alla lista. Due eventi con lo stesso nome lo stesso giorno
  // («Mercatino di Natale» in cinque paesi) si distinguono con comune e ora.
  const k = STATO.omonimi.has(`${data}|${e.nome}`)
    ? `${data}|${e.nome}|${e.comune ?? ""}|${e.ora ?? ""}` : `${data}|${e.nome}`;
  const salvato = SALVATI.has(k);
  const locale = e.luogo && STATO.dati.locali?.[e.luogo];
  const luogo = locale ? `<a href="/locale/${esc(locale)}/">${esc(e.luogo)}</a>` : esc(e.luogo ?? "");
  const zona = zonaHtml(e.zona);
  const nuovo = eNuovo(e);
  // "fonte ↗" solo quando la riga porta fuori dal sito (evento senza pagina).
  const verso = !e.pagina && e.link ? `<span class="verso">${e.cerca ? "cerca su Google ↗" : "fonte ↗"}</span>` : "";
  const dest = versoEvento(e);
  const nome = dest ? `<a class="vai" ${dest}>${esc(e.nome)}</a>` : esc(e.nome);
  const kw = e.keyword?.length
    ? `<div class="kw">${e.keyword.map((k) =>
        `<button type="button" data-kw="${esc(k)}" aria-pressed="false">${esc(k)}</button>`).join("")}</div>` : "";
  // Nel testo cercabile anche categoria ed etichetta («concerti» trova i live) e «gratis».
  const cat = STATO.dati.categorie.find((c) => c.chiave === e.categoria);
  const testo = norm([e.nome, e.luogo, e.comune, e.zona, e.categoria, cat?.etichetta,
    e.prezzo?.tipo === "gratis" ? "gratis" : "", ...(e.keyword ?? [])].join(" "));
  return `<li data-i="${i}" data-k="${esc(k)}" data-cat="${esc(e.categoria)}" data-zona="${esc(e.zona ?? "")}"
      data-f="${fasciaDi(e.ora)}" data-ora="${esc(e.ora ?? "")}"${
      ["gratis", "nd", undefined].includes(e.prezzo?.tipo) ? ' data-gratis="1"' : ""}${
      nuovo ? ' data-nuovo="1"' : ""}${e.keyword?.length ? ` data-kw="${esc(e.keyword.join("|"))}"` : ""} data-t="${esc(testo)}">
      ${ore(e)}
      <div class="corpo">
        <div class="nome"><i>${esc(icona)}</i>${nome}${nuovo ? '<span class="nuovo">nuovo</span>' : ""}</div>
        <div class="dove">${luogo} ${zona} ${verso}</div>${kw}
      </div>
      <div class="${p.cls}">${esc(p.testo)}</div>
      <div class="gesti">
          <button type="button" class="gesto" data-gesto="salva" aria-pressed="${salvato}">${salvato ? "★ Salvato" : "☆ Salva"}</button>
          <button type="button" class="gesto" data-gesto="calendario">${ICONA_CAL}Calendario</button>
          <button type="button" class="gesto" data-gesto="condividi">${ICONA_COND}<span>Condividi</span></button>
        </div>
    </li>`;
}

/* "Al cinema" dentro una giornata: i film di quel giorno, con sale e orari. Ogni
   orario porta la sua fascia e ogni sala la sua zona: i filtri li leggono. */
function cinemaDelGiorno(data) {
  const cin = [...(STATO.dati.cinema ?? [])]
    .filter((c) => c.periodo.da <= data && data <= c.periodo.a)
    .sort((a, b) => a.periodo.da.localeCompare(b.periodo.da)).pop();
  if (!cin) return [];
  return (cin.film ?? []).map((f) => ({
    f,
    sale: (f.sale ?? []).map((v) => ({
      v, orari: [...new Set((v.spettacoli ?? []).filter((o) => o.data === data && o.ora).map((o) => o.ora))].sort(),
    })).filter((s) => s.orari.length),
  })).filter((x) => x.sale.length);
}

function bloccoCinema(data) {
  const films = cinemaDelGiorno(data);
  if (!films.length) return "";
  const gen = STATO.generi;
  const voci = films.map(({ f, sale }) => {
    const g = gen[f.genere] ?? {};
    const meta = [g.etichetta ?? f.genere, f.durata].filter(Boolean).map(esc).join(" · ");
    const dove = sale.map(({ v, orari }) =>
      `<span class="sala-g" data-zona="${esc(v.zona ?? "")}"><a href="/cinema/sala/${esc(v.id)}/">${esc(v.nome)}</a>${
        v.comune ? ` <span class="comune">${esc(v.comune)}</span>` : ""} ${orari.map((o) =>
        `<b data-f="${fasciaDi(o)}">${esc(o)}</b>`).join(" ")}</span>`).join("");
    return `<li class="film" data-t="${esc(norm([f.titolo, f.regia, g.etichetta].join(" ")))}">
        <div class="corpo"><div class="nome"><i>${esc(g.icona ?? "🎬")}</i>${esc(f.titolo)}</div>
        <div class="dove">${meta}</div><p class="sale-giorno">${dove}</p></div></li>`;
  }).join("");
  return `<details class="cine"><summary><span>Al cinema</span> <em class="n-cine"></em></summary>
      <ul class="lista cine-lista">${voci}</ul>
      <p class="piu"><a href="/cinema/">Tutta la programmazione delle sale →</a></p></details>`;
}

/* ------------------------------------------------------------------ profilo

   Chi visita può dire una volta quali categorie gli interessano e ritrovarle già
   accese ogni volta che torna. Nessun account e nessun server: un cookie tecnico
   su questo dispositivo, scritto solo a un click ("Salva" o "No grazie"), mai
   all'arrivo — per questo non serve il banner. Un cookie scritto prima del
   3/12/2026 può avere anche `tutti` (lo switch tolto): si ignora.
   Dal 3/12/2026 il profilo preseleziona tutti i filtri tranne le parole chiave: quando
   (solo sulla pagina "tutti i giorni"), categorie, zona, orario, gratis / n.d. */

const COOKIE = "eb_profilo";
const UN_ANNO = 60 * 60 * 24 * 365;

function leggiProfilo() {
  try {
    const riga = document.cookie.split("; ").find((c) => c.startsWith(COOKIE + "="));
    if (!riga) return null;
    const p = JSON.parse(decodeURIComponent(riga.slice(COOKIE.length + 1)));
    const arr = (x) => (Array.isArray(x) ? x.map(String) : []);
    return { cat: arr(p.cat), zona: zoneBuone(arr(p.zona)),
             fascia: arr(p.fascia).filter((k) => FASCE.some(([f]) => f === k)),
             gratis: !!p.gratis, top: !!p.top,
             quando: QUANDO.some(([k]) => k === p.quando) ? p.quando : "", no: !!p.no };
  } catch {
    return null;
  }
}
function scriviProfilo(p) {
  const sicuro = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify(p))}; Max-Age=${UN_ANNO}; Path=/; SameSite=Lax${sicuro}`;
  STATO.profilo = leggiProfilo();
}
function cancellaProfilo() {
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  STATO.profilo = null;
}
function profiloAttivo() {
  return STATO.profilo && !STATO.profilo.no ? STATO.profilo : null;
}
// Mette i filtri del profilo in f. Il "quando" vale solo sulla pagina con tutti i giorni:
// /oggi/ e /weekend/ dicono già da sé quando.
function applicaProfilo(f, p) {
  f.cat = new Set(p.cat);
  f.zona = new Set(STATO.zona ? [] : p.zona);   // sulla pagina di una zona la zona non si sceglie
  f.fascia = new Set(p.fascia);
  f.gratis = p.gratis;
  f.top = false;   // "da non perdere" tolto dal sito (3/12/2026): un profilo vecchio non lo riaccende
  if (p.quando && STATO.quandoPagina === "tutto") f.quando = p.quando;
}

function apriProfilo() {
  let dlg = $("dialog.profilo");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.className = "profilo";
    dlg.setAttribute("aria-labelledby", "profilo-titolo");
    document.body.append(dlg);
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  }
  const p = profiloAttivo();
  const f = STATO.f;
  // Si parte dal profilo salvato, o dai filtri accesi adesso.
  const sc = p ? { cat: new Set(p.cat), zona: new Set(p.zona), fascia: new Set(p.fascia), gratis: p.gratis,
                   top: p.top, quando: p.quando || "tutto" }
               : { cat: new Set(f.cat), zona: new Set(f.zona), fascia: new Set(f.fascia), gratis: f.gratis,
                   top: f.top, quando: QUANDO.some(([k]) => k === f.quando) ? f.quando : "tutto" };
  const bott = (gruppo, val, testo, on, icona = "") =>
    `<button type="button" class="chip${on ? " sel" : ""}" data-gruppo="${gruppo}" data-val="${esc(val)}"
      aria-pressed="${on}">${icona ? `<i>${esc(icona)}</i>` : ""}${esc(testo)}</button>`;
  const quando = QUANDO.map(([k, t]) => bott("quando", k, t, sc.quando === k)).join("");
  const chips = STATO.dati.categorie.map((c) => bott("cat", c.chiave, c.etichetta, sc.cat.has(c.chiave), c.icona)).join("");
  const zone = ZONE.map((z) => bott("zona", z, z, sc.zona.has(z))).join("");
  const fasce = FASCE.map(([k, t]) => bott("fascia", k, t, sc.fascia.has(k))).join("");
  const extra = bott("gratis", "1", "Gratis / n.d.", sc.gratis) ;
  dlg.innerHTML = `
    <div class="occhiello"><span id="profilo-titolo">Il tuo profilo</span></div>
    <h2>Cosa ti interessa?</h2>
    <p class="aiuto">Scegli i filtri che vuoi trovare già accesi quando entri. Niente scelto vuol dire tutto.</p>
    <h3>Quando</h3><p class="aiuto">Vale sulla pagina con tutti i giorni.</p><div class="chips">${quando}</div>
    <h3>Categorie</h3><div class="chips">${chips}</div>
    <h3>Zona</h3><p class="aiuto">Anche più d'una; nessuna vuol dire tutte.</p><div class="chips">${zone}</div>
    <h3>Orario</h3><p class="aiuto">Anche più d'uno; nessuno vuol dire a ogni ora.</p><div class="chips">${fasce}</div>
    <h3>Prezzo</h3><div class="chips">${extra}</div>
    <div class="azioni">
      <button type="button" class="bott pieno" data-azione="salva">Salva</button>
      <button type="button" class="bott" data-azione="chiudi">Annulla</button>
    </div>
    <p class="privacy">Le scelte restano in un cookie tecnico su questo dispositivo, per un anno.
      Niente account, e non le legge nessuno: se cancelli i cookie si riparte da zero.
      <a href="/privacy/">Privacy e cookie</a>.
      ${p ? '<button type="button" class="link" data-azione="cancella">Cancella il profilo</button>' : ""}</p>`;
  const segna = (gruppo) => dlg.querySelectorAll(`.chip[data-gruppo="${gruppo}"]`).forEach((b) => {
    const v = b.dataset.val;
    const on = ["cat", "zona", "fascia"].includes(gruppo) ? sc[gruppo].has(v)
      : (gruppo === "gratis" || gruppo === "top") ? sc[gruppo] : sc[gruppo] === v;
    b.classList.toggle("sel", on);
    b.setAttribute("aria-pressed", on);
  });
  dlg.querySelectorAll(".chip[data-gruppo]").forEach((b) => b.addEventListener("click", () => {
    const g = b.dataset.gruppo, v = b.dataset.val;
    if (["cat", "zona", "fascia"].includes(g)) { if (sc[g].has(v)) sc[g].delete(v); else sc[g].add(v); }
    else if (g === "gratis" || g === "top") sc[g] = !sc[g];
    else sc[g] = v;
    segna(g);
  }));
  dlg.querySelector('[data-azione="salva"]').addEventListener("click", () => {
    scriviProfilo({ cat: [...sc.cat], zona: [...sc.zona], fascia: [...sc.fascia],
                    gratis: sc.gratis, top: sc.top, quando: sc.quando === "tutto" ? "" : sc.quando });
    f.kw = new Set();
    applicaProfilo(f, profiloAttivo());
    dlg.close();
    render();
  });
  dlg.querySelector('[data-azione="chiudi"]').addEventListener("click", () => dlg.close());
  dlg.querySelector('[data-azione="cancella"]')?.addEventListener("click", () => {
    cancellaProfilo();
    dlg.close();
    render();
  });
  dlg.showModal();
}

function invito() {
  if (STATO.profilo) return "";
  // Una riga sola: l'invito non deve spingere gli eventi giù.
  return `<div class="invito">
      <button type="button" class="invito-apri" data-azione="profilo"><b>Fatti il tuo filtro</b>
        <span>salva le tue scelte</span><i aria-hidden="true">→</i></button>
      <button type="button" class="invito-no" data-azione="no-profilo" aria-label="No grazie">×</button>
    </div>`;
}

/* ------------------------------------------------------------------ stato e indirizzo */

let STATO = null;

const TITOLI = {
  tutto: ["Eventi", "a Bergamo"], oggi: ["Oggi", "a Bergamo"], stasera: ["Stasera", "a Bergamo"],
  domani: ["Domani", "a Bergamo"], weekend: ["Weekend", "a Bergamo"], 7: ["Questa", "settimana"],
};

function filtriVuoti(quando) {
  return { quando, q: "", cat: new Set(), zona: new Set(), fascia: new Set(),
           gratis: false, top: false, kw: new Set(), salvati: false, vicino: false, nuovi: false };
}

function leggiIndirizzo(f) {
  const u = new URLSearchParams(location.search);
  const lista = (k) => (u.get(k) ? u.get(k).split(",").filter(Boolean) : []);
  if (u.get("quando")) f.quando = u.get("quando");
  if (u.get("q")) f.q = u.get("q");
  if (u.has("cat")) f.cat = new Set(lista("cat"));
  f.zona = new Set(zoneBuone(lista("zona")));
  f.fascia = new Set(lista("fascia"));
  f.gratis = u.get("gratis") === "1";
  f.top = false;
  f.kw = new Set(lista("kw"));
  // L'indirizzo dice dei filtri? Allora vincono loro sul profilo.
  return ["cat", "zona", "fascia", "gratis", "top", "kw", "q", "quando"].some((k) => u.has(k));
}

function scriviIndirizzo() {
  const f = STATO.f;
  const u = new URLSearchParams();
  if (f.quando !== STATO.quandoPagina) u.set("quando", f.quando);
  if (f.q) u.set("q", f.q);
  if (f.cat.size) u.set("cat", [...f.cat].join(","));
  if (f.zona.size) u.set("zona", [...f.zona].join(","));
  if (f.fascia.size) u.set("fascia", [...f.fascia].join(","));
  if (f.gratis) u.set("gratis", "1");
  if (f.top) u.set("top", "1");
  if (f.kw.size) u.set("kw", [...f.kw].join(","));
  const s = u.toString();
  // Lo stato della voce di cronologia resta: con la mappa a schermo intero c'è {mappa: 1}.
  history.replaceState(history.state, "", location.pathname + (s ? "?" + s : "") + location.hash);
}

/* ------------------------------------------------------------------ render */

function chip(attr, val, testo, on, icona = "") {
  return `<button type="button" class="chip${on ? " sel" : ""}" data-${attr}="${esc(val)}" aria-pressed="${on}">${
    icona ? `<i>${esc(icona)}</i>` : ""}${testo}</button>`;
}

/* Le pagine di stagione (Santa Lucia, mercatini, Natale, Capodanno, Befana): una fila di link sotto il titolo,
   finché la data di `fino` non è passata. Stesso markup di link_stagione() in statico.py. */
/* Bergamo in numeri: una porta sotto il titolo (stesse di porte_pagine() in statico.py). */
const ICONA_NUM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';
function portePagine(oggi) {
  return `<nav class="tabs porte" aria-label="Altre viste"><a class="tab porta" href="/numeri/">${ICONA_NUM}Bergamo in numeri</a><a class="tab porta" href="/zona/">${ICONA_POS}Scegli la zona</a></nav>`;
}

function linkSpeciali(dati, oggi) {
  const voci = (dati.speciali ?? []).filter((s) => s.fino >= oggi);
  if (!voci.length) return "";
  return `<nav class="tabs speciali" aria-label="Speciali">${
    voci.map((s) => `<a class="tab" href="${esc(s.url)}">${esc(s.nome)}</a>`).join("")}</nav>`;
}

/* Le file che scorrono di lato (giorni, categorie, #tag, locandine): ridisegnata la pagina
   ripartivano dall'inizio, e un giorno in fondo alla riga, toccato, spariva dalla vista. */
const FILE_LATERALI = ["#app .quando-riga", "#app .mappa-quando", "#app .tessere", "#app .tag", "#app .vscorri"];
function ricordaScorrimento() {
  return FILE_LATERALI.map((sel) => [...document.querySelectorAll(sel)].map((el) => el.scrollLeft));
}
function rimettiScorrimento(prima) {
  FILE_LATERALI.forEach((sel, i) => document.querySelectorAll(sel).forEach((el, j) => {
    if (prima[i]?.[j]) el.scrollLeft = prima[i][j];
  }));
}

/* La vista a orari mostra un giorno solo, quello scelto nella riga «quando» in alto: con Tutto o
   Weekend (più giorni) si passa al primo di quei giorni, e la riga lo mostra acceso. */
function giornoPerOrari() {
  const f = STATO.f;
  if (!STATO.griglia || STATO.giorno || /^\d{4}-/.test(f.quando) || ["oggi", "domani", "stasera"].includes(f.quando)) return;
  const disp = STATO.dati.giorni.map((g) => g.data).filter((d) => d >= STATO.oggi);
  const primo = giorniScelti(f, STATO.oggi, disp).giorni.find((d) => disp.includes(d)) ?? disp[0];
  if (primo) f.quando = primo === STATO.oggi ? "oggi" : primo;
  // Il giorno l'ha scelto la vista, non chi visita: non è un filtro da contare (contaFiltri).
  if (primo) FILTRI_CONTATI.add(`quando/${/^\d{4}-/.test(f.quando) ? "giorno" : sigla(f.quando)}`);
}

/* Con la mappa (o gli orari) aperta, cambiare un filtro non deve spostare la pagina: sopra possono
   comparire o sparire pezzi (Adesso, locandine), e la vista scivolava giù fino alla lista. Si tiene
   ferma la mappa dov'era sullo schermo. */
function vistaAncorata() {
  if (document.body.classList.contains("mappa-piena")) return null;
  const el = STATO?.mappaAperta ? $("#mappa-blocco") : STATO?.griglia ? $("#griglia") : null;
  return el && !el.hidden ? { sel: STATO.mappaAperta ? "#mappa-blocco" : "#griglia", top: el.getBoundingClientRect().top } : null;
}
function rimettiAncora(a) {
  const el = a && $(a.sel);
  if (!el || el.hidden) return;
  const d = el.getBoundingClientRect().top - a.top;
  if (Math.abs(d) > 1) scrollBy({ top: d, behavior: "instant" });
}

/* Il selettore di lingua (IT · EN) lo scrive statico.py; app.js rifà la testata, quindi lo si tiene
   da parte e lo si rimette nella riga del marchio, accanto a Profilo, a ogni disegno. */
let LINGUA = null;
function rimettiLingua() {
  LINGUA ??= document.querySelector("nav.lingua");
  const m = document.querySelector("#app .testata .marchio, .testata .marchio");
  if (LINGUA && m && LINGUA.parentNode !== m) m.appendChild(LINGUA);
}

/* Una fila che scorre di lato (le categorie): se non ci sta tutta, frecce ai lati e i bordi sfumati,
   e la prima volta della sessione un piccolo scorrimento avanti e indietro, così si capisce che c'è
   dell'altro. Le tessere restano come sono. (13/12/2026, Ale: lo scroll orizzontale non si capiva.) */
function frecceScorri(fila) {
  const box = fila?.parentElement;
  if (!box?.classList.contains("scorri-box")) return;
  const sx = box.querySelector(".freccia.sx"), dx = box.querySelector(".freccia.dx");
  const aggiorna = () => {
    const max = fila.scrollWidth - fila.clientWidth;
    const prima = fila.scrollLeft > 4, dopo = fila.scrollLeft < max - 4;
    sx.hidden = !prima;
    dx.hidden = !dopo;
    box.classList.toggle("ha-prima", prima);
    box.classList.toggle("ha-dopo", dopo);
  };
  const passo = () => Math.max(160, fila.clientWidth * 0.7);
  [sx, dx].forEach((b) => b.addEventListener("click", () =>
    fila.scrollBy({ left: passo() * Number(b.dataset.scorri), behavior: "smooth" })));
  fila.addEventListener("scroll", aggiorna, { passive: true });
  addEventListener("resize", aggiorna, { passive: true });
  aggiorna();
  const lento = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (lento && fila.scrollWidth > fila.clientWidth + 4 && !sessionStorage.getItem("eb_scorri_visto")) {
    sessionStorage.setItem("eb_scorri_visto", "1");
    setTimeout(() => {
      fila.scrollBy({ left: 70, behavior: "smooth" });
      setTimeout(() => fila.scrollBy({ left: -70, behavior: "smooth" }), 650);
    }, 900);
  }
}

function render() {
  LINGUA ??= document.querySelector("nav.lingua");
  const ancora = vistaAncorata();
  giornoPerOrari();
  // La mappa non si rifà a ogni filtro: la sua cornice passa così com'è nella pagina nuova
  // (prima la si buttava e ricaricava tutta, a ogni giorno scelto).
  chiudiScheda();
  const cornice = STATO.mappa ? document.querySelector("#mappa-blocco .mappa-cornice") : null;
  if (cornice) STATO.reinquadra = true;
  const scorrimento = ricordaScorrimento();
  STATO.puntoSel = null;
  const { dati, oggi, f, giorno } = STATO;
  const disponibili = dati.giorni.map((g) => g.data).filter((d) => d >= oggi);
  // Le giornate a vista: da oggi in avanti, o solo quella della pagina giorno.
  const giorniVista = dati.giorni.filter((g) => (giorno ? g.data === giorno : g.data >= oggi));
  const icona = (c) => STATO.icone[c] ?? "✨";

  // Le categorie dei chip: solo quelle che hanno eventi da oggi in avanti, dalla più presente.
  const conta = new Map();
  giorniVista.forEach((g) => g.eventi.forEach((e) =>
    conta.set(e.categoria, (conta.get(e.categoria) ?? 0) + 1)));
  const cats = dati.categorie.filter((c) => conta.has(c.chiave))
    .sort((a, b) => conta.get(b.chiave) - conta.get(a.chiave));
  // Una categoria del profilo che non ha eventi si lascia fuori: accenderebbe una pagina vuota.
  f.cat = new Set([...f.cat].filter((c) => conta.has(c) || c === "_sala"));

  const kwConta = new Map();
  giorniVista.forEach((g) => g.eventi.forEach((e) =>
    (e.keyword ?? []).forEach((k) => kwConta.set(k, (kwConta.get(k) ?? 0) + 1))));
  const kw = [...kwConta.keys()].sort((a, b) => kwConta.get(b) - kwConta.get(a) || a.localeCompare(b, "it"));

  STATO.righe = [];
  STATO.omonimi = new Set();
  giorniVista.forEach((g) => {
    const visti = new Set();
    g.eventi.forEach((e) => (visti.has(e.nome) ? STATO.omonimi.add(`${g.data}|${e.nome}`) : visti.add(e.nome)));
  });
  const sezioni = giorniVista.map((g) => {
    const righe = g.eventi.map((e) => {
      const i = STATO.righe.push({ e, data: g.data }) - 1;
      return riga(e, i, icona(e.categoria), g.data);
    }).join("");
    const eOggi = g.data === oggi;
    return `<section class="giorno${eOggi ? " oggi" : ""}" id="g-${g.data}" data-d="${g.data}">
        <h2><a href="${urlGiorno(g.data)}">${esc(g.etichetta)}</a>${eOggi ? '<span class="oggi-bollo">oggi</span>' : ""}${meteoGiorno(g)}</h2>
        ${avvisoPioggia(g)}
        <ul class="lista">${righe}</ul>
        ${g.nota ? `<p class="nota">${esc(g.nota)}</p>` : ""}
        ${bloccoCinema(g.data)}
      </section>`;
  }).join("");

  const sempre = (dati.sempre ?? []).filter((v) => (giorno ? v.da <= giorno && giorno <= v.a : v.a >= oggi));
  const bloccoSempre = sempre.length ? `<section class="giorno sempre" id="sempre">
      <h2>Aperti più giorni</h2>
      <ul class="lista">${sempre.map((v) => `<li data-cat="${esc(v.categoria ?? "")}" data-da="${v.da}" data-a="${v.a}"
          data-t="${esc(norm([v.nome, v.luogo].join(" ")))}">
          <div class="corpo"><div class="nome"><i>${esc(icona(v.categoria))}</i>${esc(v.nome)}</div>
          <div class="dove">${esc(v.luogo ?? "")}</div></div>
          <div class="quando">${esc(v.quando ?? "")}</div></li>`).join("")}</ul></section>` : "";

  const titolo = TITOLI[f.quando] ?? [nomeGiorno(f.quando), giornoMese(f.quando)];
  // Il numero sotto il titolo è dei giorni scelti: sul weekend si contano quelli del weekend.
  const nelPeriodo = new Set(giorniScelti(f, oggi, disponibili).giorni);
  const nEventi = giorniVista.reduce((n, g) => n + (giorno || nelPeriodo.has(g.data) ? g.eventi.length : 0), 0);

  // Quando: le scorciatoie, poi un riquadro per ogni giorno con eventi.
  const rapidi = QUANDO.map(([k, t]) => `<button type="button" class="pill${f.quando === k ? " sel" : ""}"
      data-quando="${k}" aria-pressed="${f.quando === k}">${t}</button>`).join("");
  const giorniBtn = disponibili.map((d) => {
    const x = dataUTC(d);
    return `<button type="button" class="dì${f.quando === d ? " sel" : ""}" data-quando="${d}" aria-pressed="${f.quando === d}">
        <small>${esc(nomeGiorno(d).slice(0, 3))}</small><b>${x.getUTCDate()}</b><small>${esc(MESI_IT[x.getUTCMonth()].slice(0, 3))}</small></button>`;
  }).join("");
  const tessere = cats.map((c) => `<button type="button" class="tessera${f.cat.has(c.chiave) ? " sel" : ""}"
      data-cat="${esc(c.chiave)}" aria-pressed="${f.cat.has(c.chiave)}"><i>${esc(c.icona)}</i>
      <span>${esc(c.etichetta)}</span><em>${conta.get(c.chiave)}</em></button>`).join("")
    + ((dati.cinema ?? []).length ? `<button type="button" class="tessera${f.cat.has("_sala") ? " sel" : ""}"
      data-cat="_sala" aria-pressed="${f.cat.has("_sala")}"><i>🍿</i><span>Film in sala</span><em>al cinema</em></button>` : "");
  const tag = kw.map((k) => `<button type="button" data-kw="${esc(k)}" aria-pressed="false">#${esc(k)}</button>`).join("");

  // Pagina giorno: la testata e il piede scritti da statico.py restano (giorni vicini, mese,
  // avvisi "oggi"/"passata", trama di link); sotto, la stessa barra e gli stessi filtri della home.
  const testata = STATO.testa ?? `
    <header class="testata">
      <div class="marchio"><a href="/"><span class="punto"></span><b>${esc(dati.brand.nome)}</b></a>
        <button type="button" class="bott apri-profilo" data-azione="profilo"
          >${profiloAttivo() ? "Il tuo profilo" : "Profilo"}</button></div>
      <h1>${esc(titolo[0])} <em>${esc(titolo[1])}</em></h1>
      <p class="sottotitolo">${nEventi} eventi in città e provincia${
        [...nelPeriodo].some((d) => cinemaDelGiorno(d).length) ? ", più i film in sala" : ""}. Tocca un evento per i dettagli e la fonte.</p>
      ${linkSpeciali(dati, oggi)}
      ${portePagine(oggi)}
      ${invito()}
    </header>`;
  $("#app").innerHTML = `
    ${testata}
    ${bloccoAdesso()}
    ${giorno ? "" : filaLocandine()}

    <div class="barra" id="barra">
      <div class="cerca">
        <label for="cerca" class="vh">Cerca</label>
        <input type="search" id="cerca" value="${esc(f.q)}" autocomplete="off"
          placeholder="Cerca eventi, locali, film…" enterkeyhint="search">
      </div>
      ${giorno ? "" : `<div class="quando-riga" id="filtro-quando" role="group" aria-label="Quando">${rapidi}<span class="sep"></span>${giorniBtn}</div>`}
      <div class="vista" role="group" aria-label="Come vedere gli eventi">
        <button type="button" class="${STATO.mappaAperta || STATO.griglia ? "" : "sel"}" data-vista="lista" aria-pressed="${!STATO.mappaAperta && !STATO.griglia}"><span class="vi" aria-hidden="true">☰ </span>Lista</button>
        <button type="button" class="${STATO.mappaAperta ? "sel" : ""}" data-vista="mappa" aria-pressed="${!!STATO.mappaAperta}"><span class="vi" aria-hidden="true">⌖ </span>Mappa</button>
        <button type="button" class="${STATO.griglia ? "sel" : ""}" data-vista="orari" aria-pressed="${!!STATO.griglia}"><span class="vi" aria-hidden="true">▦ </span>Orari</button>
      </div>
    </div>

    <section class="filtri" aria-label="Filtri">
      <div class="scorri-box"><div class="tessere" id="filtro-cat" role="group" aria-label="Categoria">${tessere}</div>
        <button type="button" class="freccia sx" data-scorri="-1" aria-label="Categorie precedenti" hidden>‹</button>
        <button type="button" class="freccia dx" data-scorri="1" aria-label="Altre categorie" hidden>›</button></div>
      <div class="esito">
        <button type="button" class="bott-filtri" id="apri-filtri" aria-controls="pannello-filtri">
          <span class="icona-filtri" aria-hidden="true"></span>Filtri<b id="n-filtri" hidden></b></button>
        <button type="button" class="bott-filtri" id="solo-salvati" aria-pressed="false" hidden>★ Salvati <b></b></button>
        <button type="button" class="bott-filtri" id="vicino" aria-pressed="${f.vicino}">${ICONA_POS}<span>Vicino a me</span></button>
        <button type="button" class="bott-filtri" id="nuovi" aria-pressed="false" hidden>✦ Novità</button>
        <button type="button" class="bott-filtri" id="scorri">↔ Scorri</button>
        <button type="button" class="bott-filtri" id="immagine" hidden>Crea l'immagine</button>
        <p id="conteggio" aria-live="polite"></p>
        <button type="button" class="link" data-azione="azzera" hidden>Azzera i filtri</button>
      </div>
      <!-- Il resto dei filtri sta in un pannello: in pagina restano quando e cosa, poi gli eventi. -->
      <dialog class="pannello" id="pannello-filtri" aria-labelledby="pannello-titolo">
        <div class="pannello-testa"><h2 id="pannello-titolo">Filtri</h2>
          <button type="button" class="chiudi-pannello" data-azione="chiudi-filtri" aria-label="Chiudi">×</button></div>
        <div class="pannello-corpo">
      <div class="riga-opzioni" id="filtro-extra">
        <h3>${STATO.zona ? "Quando" : "Dove e quando"}</h3>
        ${STATO.zona ? "" : `${ZONE.map((z) => `<button type="button" class="pill" data-zona="${z}" aria-pressed="false">${z}</button>`).join("")}
        <span class="a-capo"></span>`}
        ${FASCE.map(([k, t, x]) => `<button type="button" class="pill" data-fascia="${k}" aria-pressed="false"
          title="${esc(x)}">${t} <small>${esc(x)}</small></button>`).join("")}
        <h3>Prezzo</h3>
        <button type="button" class="pill${f.gratis ? " sel" : ""}" data-gratis="1" aria-pressed="${f.gratis}"
          title="Gratis, o prezzo non pubblicato dalle fonti">Gratis / n.d.</button>
      </div>
      ${tag ? `<h3>Com'è la serata</h3>
      <div class="tag kw${STATO.kwAperte ? " aperte" : ""}" id="filtro-parole" role="group" aria-label="Parole chiave">${tag}</div>
      <button type="button" class="link mostra-kw" id="mostra-kw" aria-controls="filtro-parole"
        aria-expanded="${!!STATO.kwAperte}" hidden></button>` : ""}
        </div>
        <div class="pannello-piede">
          <button type="button" class="link" data-azione="azzera-pannello">Azzera</button>
          <button type="button" class="bott pieno" data-azione="chiudi-filtri" id="mostra-esito">Mostra</button>
        </div>
      </dialog>
    </section>
    ${bloccoMappa()}
    <section class="griglia" id="griglia" aria-label="Gli eventi per orario" hidden></section>
    <p class="vuoto" id="vuoto" hidden></p>
    ${sezioni}
    <p class="altri-giorni" id="altri-giorni" hidden><button type="button" class="bott"></button></p>
    ${bloccoSempre}
    ${STATO.piede ?? piede(dati)}
  `;

  if (cornice) document.querySelector("#mappa-blocco .mappa-cornice").replaceWith(cornice);
  window.ebSegnaAspetto?.();
  collega();
  applicaFiltri();
  rimettiScorrimento(scorrimento);
  if (STATO.mappaAperta) apriMappa();
  rimettiLingua();
  rimettiAncora(ancora);
}

function collega() {
  const f = STATO.f;
  document.querySelectorAll('#app [data-azione="profilo"]').forEach((b) => b.addEventListener("click", apriProfilo));
  document.querySelector('#app [data-azione="no-profilo"]')?.addEventListener("click", () => {
    scriviProfilo({ no: 1 });
    document.querySelector("#app .invito")?.remove();
  });
  document.querySelector('#app [data-azione="tour"]')?.addEventListener("click", avviaTour);
  collegaInstalla();
  document.querySelector('#app [data-azione="chiudi-mappa"]')?.addEventListener("click", () => chiudiMappa());
  document.querySelector('#app [data-azione="filtri-mappa"]')?.addEventListener("click", () => {
    $("#pannello-filtri").showModal(); aggiornaMostraKw();
  });
  document.querySelectorAll("#app [data-vista]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.vista === "orari") {
      STATO.griglia = !STATO.griglia;
      if (STATO.griglia) conta("vista/orari");
      if (STATO.mappaAperta) chiudiMappa();
      render();
      if (STATO.griglia) $("#griglia").scrollIntoView({ block: "start" });
      return;
    }
    if (STATO.griglia) { STATO.griglia = false; aggiornaGriglia(); aggiornaAdesso(); segnaVista(); }
    if (b.dataset.vista === "mappa") {
      if (!STATO.mappaAperta) conta("vista/mappa");
      apriMappa();
      if (!TELEFONO()) $("#mappa-blocco").scrollIntoView({ block: "start" });
    } else {
      chiudiMappa();
    }
  }));
  let attesa = null;
  $("#cerca").addEventListener("input", (e) => {
    clearTimeout(attesa);
    attesa = setTimeout(() => { f.q = e.target.value.trim(); applicaFiltri(); }, 150);
  });

  $("#altri-giorni button")?.addEventListener("click", () => {
    STATO.tuttiGiorni = true;
    applicaFiltri();
  });

  document.querySelectorAll("#app button[data-quando]").forEach((b) => b.addEventListener("click", () => {
    f.quando = b.dataset.quando;
    render();                                   // cambia il titolo e i giorni a vista
  }));
  frecceScorri($("#filtro-cat"));
  document.querySelectorAll("#app .tessera[data-cat]").forEach((b) => b.addEventListener("click", () => {
    const v = b.dataset.cat;
    if (f.cat.has(v)) f.cat.delete(v); else f.cat.add(v);
    applicaFiltri();
  }));
  // Zona e orario: se ne possono accendere più d'uno (basta uno).
  for (const k of ["zona", "fascia"]) {
    document.querySelectorAll(`#app .filtri [data-${k}]`).forEach((b) => b.addEventListener("click", () => {
      const v = b.dataset[k];
      if (f[k].has(v)) f[k].delete(v); else f[k].add(v);
      applicaFiltri();
    }));
  }
  $("#vicino")?.addEventListener("click", alternaVicino);
  $("#scorri")?.addEventListener("click", apriScorri);
  $("#immagine")?.addEventListener("click", immagineSalvati);
  $("#nuovi")?.addEventListener("click", () => {
    if (!NOVITA.attivo) {
      attivaNovita();
      aggiornaNovita();
      avviso("Fatto: dalla prossima visita trovi segnati gli eventi aggiunti nel frattempo.");
      return;
    }
    f.nuovi = !f.nuovi;
    applicaFiltri();
  });
  document.querySelector('#app [data-azione="spegni-novita"]')?.addEventListener("click", () => {
    spegniNovita(); f.nuovi = false; render(); avviso("Novità spente: il sito non ricorda più le tue visite.");
  });
  $("#solo-salvati")?.addEventListener("click", () => {
    f.salvati = !f.salvati;
    applicaFiltri();
    if (f.salvati) $("#app .filtri").scrollIntoView({ block: "start" });
  });
  document.querySelector("#app [data-gratis]")?.addEventListener("click", () => { f.gratis = !f.gratis; applicaFiltri(); });
  document.querySelector("#app [data-top]")?.addEventListener("click", () => { f.top = !f.top; applicaFiltri(); });
  // Parole chiave: se ne possono accendere più d'una, e passa un evento che ne ha almeno una.
  document.querySelectorAll("#app .kw button").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.kw, accesa = !f.kw.has(k);
    if (accesa) f.kw.add(k); else f.kw.delete(k);
    applicaFiltri();
    // Toccata in una scheda: si torna su, dove il filtro si vede acceso.
    if (accesa && !b.closest("#filtro-parole")) $("#filtro-parole")?.scrollIntoView({ block: "center" });
  }));
  // "Mostra tutti": la riga che scorre diventa un blocco a capo, con tutte le parole a vista.
  $("#mostra-kw")?.addEventListener("click", () => {
    STATO.kwAperte = !STATO.kwAperte;
    $("#filtro-parole").classList.toggle("aperte", STATO.kwAperte);
    aggiornaMostraKw();
  });
  const pannello = $("#pannello-filtri");
  $("#apri-filtri").addEventListener("click", () => { pannello.showModal(); aggiornaMostraKw(); });
  pannello.addEventListener("click", (e) => { if (e.target === pannello) pannello.close(); });
  pannello.querySelectorAll('[data-azione="chiudi-filtri"]').forEach((b) => b.addEventListener("click", () => pannello.close()));
  pannello.querySelector('[data-azione="azzera-pannello"]').addEventListener("click", () => {
    Object.assign(f, { zona: new Set(), fascia: new Set(), gratis: false, top: false, kw: new Set() });
    applicaFiltri();
  });
  document.querySelector('#app [data-azione="azzera"]').addEventListener("click", () => {
    STATO.f = filtriVuoti(STATO.quandoPagina);
    render();
  });
}

/* ------------------------------------------------------------------ salva, calendario, condividi

   Sotto ogni evento. «Salva» mette la stella: la lista dei salvati sta solo su questo dispositivo
   (localStorage `eb_salvati`, chiavi "AAAA-MM-GG|nome"; quelli passati si tolgono da soli), e il
   bottone «★ Salvati» accanto a «Filtri» mostra solo loro. «Calendario» scarica un file .ics che
   il telefono apre nel suo calendario. «Condividi» usa la condivisione del telefono (WhatsApp &c.)
   con il link alla pagina di quell'evento (/evento/…, `pagina` in corrente.json); dove non c'è,
   copia il link. Niente esce dal browser. */
const CHIAVE_SALVATI = "eb_salvati";
const ICONA_CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
const ICONA_COND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
const SALVATI = (() => {
  try { return new Set(JSON.parse(localStorage.getItem(CHIAVE_SALVATI) || "[]")); } catch { return new Set(); }
})();
function scriviSalvati() {
  try {
    if (SALVATI.size) localStorage.setItem(CHIAVE_SALVATI, JSON.stringify([...SALVATI]));
    else localStorage.removeItem(CHIAVE_SALVATI);
  } catch { /* navigazione privata: la stella vale finché la pagina è aperta */ }
}
function aggiornaSalvati() {
  const b = $("#solo-salvati");
  if (!b) return;
  const n = [...SALVATI].filter((k) => k.slice(0, 10) >= STATO.oggi).length;
  if (!n) STATO.f.salvati = false;
  b.hidden = !n;
  b.querySelector("b").textContent = n;
  b.classList.toggle("acceso", STATO.f.salvati);
  b.setAttribute("aria-pressed", STATO.f.salvati);
}

// L'ora di Bergamo in UTC, qualunque sia il fuso del telefono (il file .ics la vuole in UTC).
function romaUTC(data, ora) {
  const [a, m, g] = data.split("-").map(Number), [h, mi] = ora.split(":").map(Number);
  const ipotesi = Date.UTC(a, m - 1, g, h, mi);
  const parti = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(ipotesi)).map((p) => [p.type, p.value]));
  const muro = Date.UTC(+parti.year, +parti.month - 1, +parti.day, +parti.hour, +parti.minute);
  return new Date(ipotesi - (muro - ipotesi));
}
const icsData = (d) => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
const icsTesto = (t) => String(t ?? "").replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");

function fileCalendario(e, data) {
  const url = `${location.origin}${e.pagina || urlGiorno(data)}`;
  const quando = [];
  if (e.ora) {
    const inizio = romaUTC(data, e.ora);
    let fine = e.ora_fine ? romaUTC(data, e.ora_fine) : new Date(+inizio + (e.categoria === "dj" ? 4 : 2) * 3600e3);
    if (fine <= inizio) fine = new Date(+fine + 24 * 3600e3);   // finisce dopo mezzanotte
    quando.push(`DTSTART:${icsData(inizio)}`, `DTEND:${icsData(fine)}`);
  } else {
    const dopo = dataUTC(data); dopo.setUTCDate(dopo.getUTCDate() + 1);
    quando.push(`DTSTART;VALUE=DATE:${data.replace(/-/g, "")}`,
                `DTEND;VALUE=DATE:${dopo.toISOString().slice(0, 10).replace(/-/g, "")}`);
  }
  const righe = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//eventibergamo.it//IT", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${data}-${norm(e.nome).replace(/\W+/g, "-").slice(0, 40)}@eventibergamo.it`,
    `DTSTAMP:${icsData(new Date())}`, ...quando, `SUMMARY:${icsTesto(e.nome)}`,
    `LOCATION:${icsTesto([e.luogo, e.comune && !(e.luogo ?? "").includes(e.comune) ? e.comune : ""].filter(Boolean).join(", "))}`,
    `DESCRIPTION:${icsTesto(`${e.link ? "Fonte: " + e.link + "\n" : ""}Su Eventibergamo: ${url}`)}`,
    `URL:${url}`, "END:VEVENT", "END:VCALENDAR"];
  const blob = new Blob([righe.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${norm(e.nome).replace(/\W+/g, "-").slice(0, 40) || "evento"}.ics`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function condividi(e, data, b) {
  const url = `${location.origin}${e.pagina || urlGiorno(data)}?ref=condividi`;
  const quando = `${data === STATO.oggi ? "oggi" : nomeGiorno(data) + " " + giornoMese(data)}${e.ora ? " alle " + e.ora : ""}`;
  const testo = `${e.nome}: ${quando}${e.luogo ? ", " + e.luogo : ""}`;
  if (navigator.share) {
    try { await navigator.share({ title: e.nome, text: testo, url }); } catch { /* annullato */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${testo}\n${url}`);
    const t = b.querySelector("span");
    t.textContent = "Link copiato";
    setTimeout(() => { t.textContent = "Condividi"; }, 2000);
  } catch { prompt("Copia il link:", url); }
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-gesto]");
  if (!b) return;
  const li = b.closest("li[data-i]");
  const r = li && STATO.righe[+li.dataset.i];
  if (!r) return;
  const k = li.dataset.k;
  if (b.dataset.gesto === "salva") {
    if (SALVATI.has(k)) SALVATI.delete(k); else { SALVATI.add(k); contaEvento("salva", r.e, "lista"); }
    scriviSalvati();
    const on = SALVATI.has(k);
    b.setAttribute("aria-pressed", on);
    b.textContent = on ? "★ Salvato" : "☆ Salva";
    if (STATO.f.salvati) applicaFiltri(); else aggiornaSalvati();
  } else if (b.dataset.gesto === "calendario") {
    contaEvento("calendario", r.e, "lista");
    fileCalendario(r.e, r.data);
  } else if (b.dataset.gesto === "condividi") {
    contaEvento("condividi", r.e, "lista");
    condividi(r.e, r.data, b);
  }
});

// Un evento senza pagina porta dritto alla fonte (versoEvento): anche quello è un «Vai alla fonte».
document.addEventListener("click", (ev) => {
  const a = ev.target.closest?.('li[data-i] a[target="_blank"].vai');
  const r = a && STATO?.righe[+a.closest("li[data-i]").dataset.i];
  if (r) contaEvento("fonte", r.e, "lista");
});

/* I filtri scelti, una volta per filtro per pagina vista: quanti scelgono «Valli», «dj», «Gratis».
   Quelli già accesi all'arrivo (dall'indirizzo, dal profilo, tornando indietro) non contano. Della
   ricerca si conta solo che è stata usata, non cosa hai scritto. */
const FILTRI_CONTATI = new Set();
let filtriPrimaVolta = true;
function contaFiltri(f) {
  const quando = /^\d{4}-/.test(f.quando ?? "") ? "giorno" : f.quando;
  const accesi = [
    ...[...f.cat].map((x) => `cat/${sigla(x)}`), ...[...f.zona].map((x) => `zona/${sigla(x)}`),
    ...[...f.fascia].map((x) => `fascia/${sigla(x)}`), ...[...f.kw].map((x) => `kw/${sigla(x)}`),
    f.gratis && "gratis", f.salvati && "salvati", f.vicino && "vicino", f.nuovi && "nuovi",
    f.q?.trim() && "cerca", quando && quando !== STATO.quandoPagina && `quando/${sigla(quando)}`,
  ].filter(Boolean);
  for (const x of accesi) {
    if (FILTRI_CONTATI.has(x)) continue;
    FILTRI_CONTATI.add(x);
    if (!filtriPrimaVolta) conta(`filtro/${x}`);
  }
  filtriPrimaVolta = false;
}

/* ------------------------------------------------------------------ vicino a me

   «Vicino a me» chiede la posizione al telefono e mette, dentro ogni giorno, prima gli eventi
   più vicini, con la distanza in linea d'aria. La posizione resta nella pagina: non si salva e
   non si manda a nessuno (le coordinate dei posti arrivano da /dati/luoghi.json, uguali per
   tutti). Gli eventi senza un posto sulla mappa vanno in fondo. Ritoccato, torna l'ordine per ora. */
const ICONA_POS = '<svg class="icona-pos" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
function km(a, b) {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
function ordinaVicino() {
  const io = STATO.posizione;
  document.querySelectorAll("#app section.giorno ul.lista:not(.cine-lista)").forEach((ul) => {
    const righe = [...ul.querySelectorAll(":scope > li[data-i]")];
    righe.forEach((li) => {
      const pos = STATO.luoghi?.[chiaveLuogo(STATO.righe[+li.dataset.i].e)];
      const d = pos ? km(io, pos) : Infinity;
      li.dataset.km = d;
      let b = li.querySelector(".km");
      if (!b && pos) { b = document.createElement("span"); b.className = "km"; li.querySelector(".dove")?.prepend(b); }
      if (b) b.textContent = d < 1 ? "qui vicino" : `${d < 10 ? d.toFixed(1).replace(".", ",") : Math.round(d)} km`;
    });
    righe.sort((a, b) => a.dataset.km - b.dataset.km || a.dataset.i - b.dataset.i).forEach((li) => ul.append(li));
  });
}
function ordinePerOra() {
  document.querySelectorAll("#app section.giorno ul.lista:not(.cine-lista)").forEach((ul) => {
    const righe = [...ul.querySelectorAll(":scope > li[data-i]")];
    righe.forEach((li) => { li.querySelector(".km")?.remove(); delete li.dataset.km; });
    righe.sort((a, b) => a.dataset.i - b.dataset.i).forEach((li) => ul.append(li));
  });
}
async function alternaVicino() {
  const f = STATO.f, b = $("#vicino"), t = b.querySelector("span");
  if (f.vicino) { f.vicino = false; ordinePerOra(); applicaFiltri(); return; }
  if (!navigator.geolocation) { t.textContent = "Posizione non disponibile"; return; }
  t.textContent = "Cerco dove sei…";
  try {
    const [pos, luoghi] = await Promise.all([
      new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no,
        { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 })),
      STATO.luoghi ?? fetch("/dati/luoghi.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})),
    ]);
    STATO.luoghi = STATO.luoghi ?? luoghi;
    STATO.posizione = [pos.coords.latitude, pos.coords.longitude];
    f.vicino = true;
    t.textContent = "Vicino a me";
    applicaFiltri();
  } catch (err) {
    t.textContent = err?.code === 1 ? "Posizione negata" : "Posizione non trovata";
    setTimeout(() => { t.textContent = "Vicino a me"; }, 2500);
  }
}

/* I filtri non rifanno il render: nascondono. Rifarlo rimanderebbe la pagina in
   cima a ogni click. Tutti i filtri si sommano (E), dentro uno stesso filtro le
   scelte si sommano (O): "Live" + "Dj" = concerti o dj set; + "Valli" = in valle. */
// Il bottone sotto le parole chiave: c'è solo se la riga non le mostra già tutte.
function aggiornaMostraKw() {
  const riga = $("#filtro-parole"), b = $("#mostra-kw");
  if (!riga || !b) return;
  const n = riga.querySelectorAll("button[data-kw]:not([hidden])").length;
  const aperte = !!STATO.kwAperte;
  b.textContent = aperte ? "Mostra meno" : `Mostra tutti (${n})`;
  b.setAttribute("aria-expanded", aperte);
  b.hidden = !aperte && riga.scrollWidth <= riga.clientWidth + 2 && riga.scrollHeight <= riga.clientHeight + 2;
}

function applicaFiltri() {
  const ancora = vistaAncorata();
  applicaFiltriDentro();
  rimettiAncora(ancora);
}
function applicaFiltriDentro() {
  const { f, oggi } = STATO;
  contaFiltri(f);
  if (f.vicino && STATO.posizione) ordinaVicino();
  $("#vicino")?.classList.toggle("acceso", !!f.vicino);
  $("#vicino")?.setAttribute("aria-pressed", !!f.vicino);
  // «Salvati»: tutti i giorni, solo gli eventi con la stella.
  const disponibili = STATO.dati.giorni.map((g) => g.data);
  const scelta = f.salvati || f.nuovi ? { giorni: disponibili, ripiego: false } : giorniScelti(f, oggi, disponibili);
  const giorni = new Set(scelta.giorni);
  const q = norm(f.q).split(" ").filter(Boolean);
  const testoOk = (t) => q.every((p) => parolaOk(p, t));
  const stasera = f.quando === "stasera";
  // "Film in sala" è un chip di categoria come gli altri: da solo spegne gli eventi,
  // un'altra categoria senza di lui spegne i film.
  const soloSala = f.cat.size === 1 && f.cat.has("_sala");
  const catEventi = new Set([...f.cat].filter((c) => c !== "_sala"));
  const salaSi = !f.salvati && !f.gratis && !f.top && !f.kw.size && (f.cat.size === 0 || f.cat.has("_sala"));
  const kwOk = (d) => f.kw.size === 0 || (d.kw ?? "").split("|").some((k) => f.kw.has(k));

  let nEv = 0, nFilm = 0;
  const kwVisti = new Set();
  // I numeri sulle tessere: quanti eventi avrebbe ogni categoria con tutti gli altri filtri
  // così come sono (giorno, zona, orario, gratis, ricerca, parola chiave). Prima contavano
  // tutti i giorni e non cambiavano mai.
  const perCat = new Map();
  document.querySelectorAll("#app section.giorno[data-d]").forEach((sez) => {
    const inData = giorni.has(sez.dataset.d);
    let n = 0;
    sez.querySelectorAll("ul.lista:not(.cine-lista) > li[data-i]").forEach((li) => {
      const d = li.dataset;
      const resto = inData
        && (f.zona.size === 0 || f.zona.has(d.zona))
        && (f.fascia.size === 0 || f.fascia.has(d.f))
        && (!stasera || !d.ora || d.ora >= "17:00" || d.f === "notte")
        && (!f.gratis || d.gratis) && (!f.top || d.top) && testoOk(d.t)
        && kwOk(d);
      if (resto) perCat.set(d.cat, (perCat.get(d.cat) ?? 0) + 1);
      const base = inData && !soloSala
        && (catEventi.size === 0 || catEventi.has(d.cat))
        && (f.zona.size === 0 || f.zona.has(d.zona))
        && (f.fascia.size === 0 || f.fascia.has(d.f))
        && (!stasera || !d.ora || d.ora >= "17:00" || d.f === "notte")
        && (!f.gratis || d.gratis) && (!f.top || d.top) && testoOk(d.t);
      if (base && d.kw) d.kw.split("|").forEach((k) => kwVisti.add(k));
      const mostra = base && kwOk(d) && (!f.salvati || SALVATI.has(d.k)) && (!f.nuovi || d.nuovo);
      li.hidden = !mostra;
      if (mostra) n += 1;
      li.classList.toggle("primo", mostra && n === 1);
    });
    // Il cinema del giorno: film per titolo, sale per zona, orari per fascia.
    let nf = 0;
    const cine = sez.querySelector("details.cine");
    if (cine) {
      cine.querySelectorAll("li.film").forEach((film) => {
        let saleOk = 0;
        film.querySelectorAll(".sala-g").forEach((s) => {
          let oo = 0;
          s.querySelectorAll("b[data-f]").forEach((o) => {
            const ok = (f.fascia.size === 0 || f.fascia.has(o.dataset.f)) && (!stasera || o.textContent >= "17:00");
            o.hidden = !ok;
            if (ok) oo += 1;
          });
          const ok = oo > 0 && (f.zona.size === 0 || f.zona.has(s.dataset.zona));
          s.hidden = !ok;
          if (ok) saleOk += 1;
        });
        const ok = inData && salaSi && saleOk > 0 && testoOk(film.dataset.t);
        film.hidden = !ok;
        if (ok) nf += 1;
      });
      cine.hidden = nf === 0;
      cine.querySelector(".n-cine").textContent = `${nf} film`;
      // Chi cerca un titolo o ha chiesto i soli film li vuole vedere, non dentro una tendina chiusa.
      if (nf && (q.length || soloSala)) cine.open = true;
    }
    sez.hidden = n + nf === 0;
    const nota = sez.querySelector(".nota");
    if (nota) nota.hidden = f.salvati;   // tra i salvati conta solo cosa hai scelto
    nEv += n;
    nFilm += nf;
  });

  // In «Tutto» i giorni oltre i primi sette aspettano il bottone. Non con la ricerca o i salvati, e
  // non se nei primi sette non resta niente. La mappa li conta comunque (usa `hidden`, non questa classe).
  const sezioni = [...document.querySelectorAll("#app section.giorno[data-d]")];
  const limite = piuGiorni(oggi, GIORNI_A_VISTA - 1);
  const taglia = f.quando === "tutto" && !STATO.tuttiGiorni && !f.salvati && !f.nuovi && !STATO.griglia && !q.length
    && sezioni.some((s) => !s.hidden && s.dataset.d <= limite);
  const oltre = sezioni.filter((s) => {
    const via = taglia && !s.hidden && s.dataset.d > limite;
    s.classList.toggle("oltre", via);
    return via;
  });
  const altri = $("#altri-giorni");
  if (altri) {
    altri.hidden = !oltre.length;
    const quanti = oltre.reduce((n, s) => n + s.querySelectorAll("ul.lista:not(.cine-lista) > li[data-i]:not([hidden])").length, 0);
    altri.querySelector("button").textContent = `Mostra ${oltre.length === 1 ? "il giorno dopo" : `i ${oltre.length} giorni dopo`}${
      quanti ? ` · ${quanti} ${quanti === 1 ? "evento" : "eventi"}` : ""}`;
  }

  // Le cose aperte più giorni: se il periodo tocca i giorni scelti e passano i filtri che le riguardano.
  const tocca = (da, a) => [...giorni].some((g) => da <= g && g <= a);
  let nSempre = 0;
  document.querySelectorAll("#sempre li").forEach((li) => {
    const ok = !soloSala && !f.salvati && tocca(li.dataset.da, li.dataset.a) && (catEventi.size === 0 || catEventi.has(li.dataset.cat))
      && !f.gratis && !f.top && !f.kw.size && f.zona.size === 0 && f.fascia.size === 0 && testoOk(li.dataset.t);
    li.hidden = !ok;
    if (ok) nSempre += 1;
  });
  const sempre = $("#sempre");
  if (sempre) sempre.hidden = nSempre === 0;

  // Il filtro "parola chiave" offre solo le parole degli eventi che gli altri filtri lasciano passare.
  f.kw = new Set([...f.kw].filter((k) => kwVisti.has(k)));
  document.querySelectorAll("#app .kw button").forEach((b) => {
    const on = f.kw.has(b.dataset.kw);
    b.classList.toggle("sel", on);
    b.setAttribute("aria-pressed", on);
  });
  // Le parole che con gli altri filtri non trovano niente si nascondono.
  document.querySelectorAll("#filtro-parole button[data-kw]").forEach((b) => {
    b.hidden = !kwVisti.has(b.dataset.kw) && !f.kw.has(b.dataset.kw);
  });
  aggiornaMostraKw();

  const accendi = (attr, on) => document.querySelectorAll(`#app .filtri [data-${attr}]`).forEach((b) => {
    const s = on(b.dataset[attr]);
    b.classList.toggle("sel", s);
    b.setAttribute("aria-pressed", s);
  });
  accendi("cat", (v) => f.cat.has(v));
  document.querySelectorAll("#filtro-cat .tessera[data-cat]").forEach((b) => {
    if (b.dataset.cat === "_sala") return;
    const n = perCat.get(b.dataset.cat) ?? 0;
    b.querySelector("em").textContent = n;
    b.classList.toggle("zero", n === 0 && !f.cat.has(b.dataset.cat));
  });
  accendi("zona", (v) => f.zona.has(v));
  accendi("fascia", (v) => f.fascia.has(v));
  accendi("gratis", () => f.gratis);
  accendi("top", () => f.top);

  const nAttivi = f.cat.size + f.zona.size + f.fascia.size + f.gratis + f.top + f.kw.size + f.salvati + !!f.nuovi;
  aggiornaSalvati();
  aggiornaNovita();
  const im = $("#immagine");
  if (im) im.hidden = !f.salvati;
  const parti = [`<b>${nEv}</b> ${nEv === 1 ? "evento" : "eventi"}`];
  if (nFilm) parti.push(`<b>${nFilm}</b> film al cinema`);
  if (nSempre) parti.push(`<b>${nSempre}</b> aperti più giorni`);
  $("#conteggio").innerHTML = parti.join(" · ");
  const vet = $("#vetrine");
  if (vet) vet.hidden = !!(nAttivi || f.q);
  // Il bottone "Filtri" dice quanti filtri del pannello sono accesi; il pannello quanti eventi escono.
  const nPannello = f.zona.size + f.fascia.size + f.gratis + f.top + f.kw.size;
  $("#n-filtri").hidden = !nPannello;
  $("#n-filtri").textContent = nPannello;
  document.querySelectorAll(".mappa-testa .n-filtri").forEach((b) => { b.hidden = !nPannello; b.textContent = nPannello; });
  document.querySelector(".mappa-testa .bott-filtri")?.classList.toggle("acceso", nPannello > 0);
  if (document.body.classList.contains("mappa-piena")) centraGiorno();   // il bottone filtri può essersi allargato
  $("#apri-filtri").classList.toggle("acceso", nPannello > 0);
  const tot = nEv + nFilm + nSempre;
  $("#mostra-esito").textContent = tot ? `Mostra ${tot} ${tot === 1 ? "risultato" : "risultati"}` : "Nessun risultato";
  $('#app [data-azione="azzera"]').hidden = !(nAttivi || f.q || f.quando !== STATO.quandoPagina);

  const vuoto = $("#vuoto");
  const totale = nEv + nFilm + nSempre;
  vuoto.hidden = totale > 0 && !scelta.ripiego;
  if (scelta.ripiego && totale) {
    vuoto.textContent = `Per ${f.quando === "oggi" ? "oggi" : "il weekend"} non abbiamo ancora eventi: intanto ecco i prossimi giorni. Il sito si aggiorna ogni giorno.`;
  } else if (!totale) {
    const nessunGiorno = [...giorni].every((g) => !STATO.dati.giorni.some((x) => x.data === g));
    vuoto.innerHTML = nessunGiorno
      ? "Per questi giorni non abbiamo ancora eventi: il sito si aggiorna ogni giorno."
      : 'Nessun evento con questi filtri. <button type="button" class="link" data-azione="azzera2">Azzerali</button>.';
    vuoto.querySelector('[data-azione="azzera2"]')?.addEventListener("click", () => {
      STATO.f = filtriVuoti(STATO.quandoPagina);
      render();
    });
  }

  scriviIndirizzo();
  aggiornaMappa();
  aggiornaAdesso();
  aggiornaGriglia();
}

function piede(dati) {
  const contatti = (dati.contatti ?? []).map((c) =>
    `<a href="${esc(c.url)}" rel="noopener">${esc(c.valore)}</a>`).join("");
  return `<footer class="piede">
    <div class="occhiello"><span>Scrivici</span></div>
    <div class="contatti">${contatti}</div>
    <p class="minuto">Tocca un evento per aprire la sua pagina, con il link alla fonte. Dove c'è scritto <strong>n.d.</strong> il prezzo
      non è pubblicato dalle fonti: chiedi all'ingresso. Gli orari possono cambiare — verifica sempre sul canale
      dell'organizzatore.</p>
    <p class="minuto"><button type="button" class="link" data-azione="tour">Come funziona il sito</button> ·
      <a href="/cinema/">Cinema</a> ·
      <a href="/archivio/">Archivio</a> · <a href="/privacy/">Privacy e cookie</a></p>
    <p class="minuto piede-link"><a href="/stasera/">Stasera</a> · <a href="/gratis/">Gratis</a> · <a href="/concerti/">Concerti</a> ·
      <a href="/bambini/">Con i bambini</a> · <a href="/aperitivi/">Aperitivi</a> · <a href="/serate-fisse/">Serate fisse</a> ·
      <a href="/locandine/">Locandine</a> · <a href="/artisti/">Dj e artisti</a> · <a href="/zona/">Zone</a> ·
      <a href="/comuni/">Comuni</a> · <a href="/calendari/">Calendari</a> ·
      <a href="/numeri/">Bergamo in numeri</a> · <a href="/per-i-locali/">Per i locali</a> · <a href="/segnala/">Segnala un locale o un sito</a></p>
    <p class="minuto aspetto">Aspetto: <button type="button" class="link" data-aspetto="g" aria-pressed="false">Testo più grande</button> ·
      <button type="button" class="link" data-aspetto="c" aria-pressed="false">Alto contrasto</button>${
      NOVITA.attivo ? ' · <button type="button" class="link" data-azione="spegni-novita">Spegni le novità</button>' : ""}</p>
    ${dati.meteo_fonte ? `<p class="minuto">Meteo: previsioni per Bergamo città di <a href="https://open-meteo.com/" rel="noopener">Open-Meteo.com</a> (CC BY 4.0).</p>` : ""}
    ${bloccoInstalla()}
  </footer>`;
}

/* ------------------------------------------------------------------ app installabile

   Il sito si può mettere sulla schermata Home come un'app (manifest + sw.js). Su Android e sui
   computer il browser lo propone da sé: qui c'è anche un bottone, che compare solo quando il
   browser dice che si può (evento beforeinstallprompt). Su iPhone non c'è un modo automatico:
   si scrive come fare. Già installato (display-mode standalone): niente. */

let PROPOSTA = null;
const INSTALLATO = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const IPHONE = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

function bloccoInstalla() {
  if (INSTALLATO()) return "";
  return `<p class="minuto installa">
      <button type="button" class="link" data-azione="installa" ${PROPOSTA ? "" : "hidden"}>Installa l'app sul telefono</button>
      ${IPHONE ? `<span class="installa-iphone">Su iPhone: tocca <b>Condividi</b> e poi <b>Aggiungi alla schermata Home</b>, e lo apri come un'app.</span>` : ""}
    </p>`;
}

function collegaInstalla() {
  document.querySelectorAll('[data-azione="installa"]').forEach((b) => {
    b.hidden = !PROPOSTA;
    b.onclick = async () => {
      if (!PROPOSTA) return;
      PROPOSTA.prompt();
      await PROPOSTA.userChoice.catch(() => null);
      PROPOSTA = null;
      collegaInstalla();
    };
  });
}

window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); PROPOSTA = e; collegaInstalla(); });
window.addEventListener("appinstalled", () => { PROPOSTA = null; collegaInstalla(); });
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

/* ------------------------------------------------------------------ locandine

   Una fila sola in cima, da sfogliare di lato: gli eventi da oggi in avanti che hanno la
   locandina vera, presa dal loro post Instagram (tools/locandine_sito.py → /dati/locandine.json),
   solo dj set e discoteche, in ordine di data e ora; con meno di sei la fila non c'è. Gli altri eventi non entrano: niente immagini inventate. Una
   locandina che vale per più date compare una volta. Con ricerca o filtri accesi la fila si
   nasconde: lì conta la lista. */
// Solo serate da ballare: categoria Dj set/party, o un dj set dichiarato nelle parole chiave
// (un concerto con dj set dopo, un aperitivo con dj). Niente cene, sagre, karaoke.
const DA_BALLARE = /^(dj ?set|techno|tech house|house|discoteca)$/i;
const daBallare = (e) => e.categoria === "dj" || (e.keyword ?? []).some((k) => DA_BALLARE.test(k));
function filaLocandine() {
  const { dati, oggi, locandine } = STATO;
  if (!locandine) return "";
  const viste = new Set();
  const voci = [];
  // Con «Weekend» scelto la fila porta le serate del weekend, non quelle di stasera.
  const f = STATO.f;
  const solo = f.quando === "weekend" ? new Set(giorniScelti(f, oggi, dati.giorni.map((g) => g.data)).giorni) : null;
  for (const g of dati.giorni) {
    if (g.data < oggi || (solo && !solo.has(g.data))) continue;
    for (const e of [...g.eventi].sort((a, b) => (a.ora ?? "99").localeCompare(b.ora ?? "99"))) {
      const src = locandine[`${g.data}|${e.nome}`];
      if (!src || viste.has(src) || !daBallare(e)) continue;
      viste.add(src);
      voci.push({ e, d: g.data, src });
    }
  }
  if (voci.length < 6) return "";   // con meno di sei la fila non vale lo spazio
  voci.splice(30);                   // con due settimane di eventi: le prime trenta bastano
  const quando = (d, e) => `${d === oggi ? "Oggi" : esc(nomeGiorno(d).slice(0, 3))}${e.ora ? " " + esc(e.ora) : ""}`;
  const carte = voci.map(({ e, d, src }) => {
    const b = badgePrezzo(e.prezzo);
    return `<a class="vcarta" ${versoEvento(e)}>
        <div class="vimg"><img src="${esc(src)}" alt="" loading="lazy" decoding="async">${
          b.testo !== "n.d." ? `<span class="vprezzo">${esc(b.testo)}</span>` : ""}</div>
        <div class="vtesto"><small>${quando(d, e)} · ${esc(e.comune ?? "")}</small><b>${esc(e.nome)}</b></div></a>`;
  }).join("");
  return `<section class="vetrine vfila" id="vetrine"><h2>Dj set e discoteche</h2><div class="vscorri">${carte}</div></section>`;
}

function renderRiposo(dati) {
  const r = dati?.riposo ?? {};
  const brand = dati?.brand ?? { nome: "Eventibergamo" };
  const [primo, ...resto] = (r.titolo ?? "Ci vediamo\npresto").split("\n");
  $("#app").innerHTML = `
    <div class="riposo">
      <header>
        <div class="marchio"><span class="punto"></span><b>${esc(brand.nome)}</b></div>
        <div class="occhiello"><span>Niente in programma</span></div>
        <h1>${esc(primo)}<em>${esc(resto.join(" "))}</em></h1>
        <p class="lead">${esc(r.lead ?? "")}</p>
        <p class="cta">${esc(r.cta ?? "")}</p>
        <p class="cta"><a href="/archivio/">Le serate passate</a> · <a href="/cinema/">Cinema</a></p>
      </header>
    </div>`;
}

/* ------------------------------------------------------------------ mappa

   La mappa degli eventi a vista: un punto per luogo, che segue i filtri. Tutto è
   servito da qui (sito/mappa/): la libreria (MapLibre), la mappa della provincia
   in un file solo (bergamo.pmtiles, dati OpenStreetMap estratti da Protomaps), i
   caratteri delle etichette. Nessun server di terzi vede chi la apre.
   Si carica solo quando la si apre: sono più di un mega di JavaScript.
   Le coordinate stanno in /dati/luoghi.json (tools/luoghi.py). Un luogo che
   OpenStreetMap non conosce sta sul centro del suo comune e il punto lo dice
   ("posizione approssimativa"); uno senza coordinate non c'è, e lo si dice. */

const MAPPA = "/mappa/";
const RIQUADRO = [[9.25, 45.40], [10.30, 46.15]];   // stesso di tools/luoghi.py e di bergamo.pmtiles

/* La chiave di un luogo, uguale a chiave() di tools/luoghi.py. */
function chiaveLuogo(e) {
  const n = (s) => String(s ?? "").split(/\s+/).filter(Boolean).join(" ").toLowerCase();
  let sede = e.sede;
  if (!sede) {
    sede = e.luogo ?? "";
    const pezzi = sede.split(",");
    if (e.comune && pezzi.length > 1 && pezzi.at(-1).trim().toLowerCase() === e.comune.trim().toLowerCase()) {
      sede = pezzi.slice(0, -1).join(",");
    }
  }
  return `${n(sede)}|${n(e.comune)}`;
}

/* La mappa sta sotto la barra fissa e si apre dall'interruttore "Lista | Mappa",
   che segue chi scorre. Aperta, mostra gli eventi che i filtri lasciano a vista. */
function bloccoMappa() {
  const f = STATO.f;
  // La testa c'è solo a schermo intero (telefono): chiudi, quando, filtri.
  const quando = QUANDO.map(([k, t]) => `<button type="button" class="pill${f.quando === k ? " sel" : ""}"
      data-quando="${k}" aria-pressed="${f.quando === k}">${t}</button>`).join("");
  return `<div class="mappa-blocco" id="mappa-blocco" hidden>
      <div class="mappa-testa">
        <button type="button" class="mappa-chiudi" data-azione="chiudi-mappa" aria-label="Chiudi la mappa">×</button>
        <div class="mappa-quando" role="group" aria-label="Quando">${quando}</div>
        <button type="button" class="bott-filtri" data-azione="filtri-mappa" aria-controls="pannello-filtri">
          <span class="icona-filtri" aria-hidden="true"></span><span class="vh">Filtri</span><b class="n-filtri" hidden></b></button>
      </div>
      <div class="mappa-cornice">
        <div class="mappa" id="mappa"></div>
        <div class="mappa-scheda" id="mappa-scheda" hidden></div>
      </div>
      <p class="mappa-nota" id="mappa-nota" hidden></p>
    </div>`;
}

function segnaVista() {
  document.querySelectorAll("#app [data-vista]").forEach((b) => {
    const v = STATO.mappaAperta ? "mappa" : STATO.griglia ? "orari" : "lista";
    const on = b.dataset.vista === v;
    b.classList.toggle("sel", on);
    b.setAttribute("aria-pressed", on);
  });
}

let CARICAMENTO_MAPPA = null;
// Quanti dei quattro file della mappa sono arrivati, e a chi dirlo (la schermata di caricamento).
let FILE_MAPPA = 0;
let SU_FILE_MAPPA = null;

function caricaScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = () => ko(new Error(src));
    document.head.append(s);
  });
}

function caricaMappa() {
  if (!CARICAMENTO_MAPPA) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = MAPPA + "maplibre-gl.css";
    document.head.append(css);
    FILE_MAPPA = 0;
    // Un file arrivato dopo che un altro è fallito non conta più (si riparte da capo).
    let fallito = false;
    const arrivato = (x) => { if (!fallito) { FILE_MAPPA += 1; SU_FILE_MAPPA?.(FILE_MAPPA); } return x; };
    CARICAMENTO_MAPPA = Promise.all([
      import(MAPPA + "maplibre-gl.mjs"),
      caricaScript(MAPPA + "pmtiles.js"),
      caricaScript(MAPPA + "basemaps.js"),
      // I caratteri delle scritte (numeri dei gruppi, nomi dei paesi) partono insieme al resto:
      // la mappa li chiederebbe solo dopo le tessere, e su una rete lenta arrivavano ultimi.
      ...CARATTERI_MAPPA.map((c) => fetch(MAPPA + "font/" + encodeURIComponent(c) + "/0-255.pbf").catch(() => null)),
      fetch("/dati/luoghi.json", { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error("luoghi.json " + r.status);   // senza luoghi la mappa sarebbe vuota
        return r.json();
      }),
    ].map((p) => p.then(arrivato))).then(([ml, , , ...resto]) => {
      const luoghi = resto[resto.length - 1];
      ml.addProtocol("pmtiles", new window.pmtiles.Protocol().tile);
      STATO.luoghi = luoghi;
      return ml;
    });
    CARICAMENTO_MAPPA.catch(() => { fallito = true; CARICAMENTO_MAPPA = null; });
  }
  return CARICAMENTO_MAPPA;
}

const chiaro = () => matchMedia("(prefers-color-scheme: light)").matches;
function colore(nome) {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
}

// Due caratteri soli: lo sfondo scrive tutto in Regular (prima anche Medium e Italic, tre file da
// ~80 KB), i nostri numeri in Medium.
const CARATTERI_MAPPA = ["Noto Sans Regular", "Noto Sans Medium"];
function stileMappa() {
  const tema = chiaro() ? "light" : "dark";
  const base = location.origin + MAPPA;
  return {
    version: 8,
    glyphs: base + "font/{fontstack}/{range}.pbf",
    sprite: base + "sprite/" + tema,
    sources: {
      protomaps: {
        type: "vector",
        url: "pmtiles://" + base + "bergamo.pmtiles",
        attribution: '<a href="https://www.openstreetmap.org/copyright" rel="noopener">© OpenStreetMap</a>'
          + ' · <a href="https://protomaps.com" rel="noopener">Protomaps</a>',
      },
    },
    layers: window.basemaps.layers("protomaps", window.basemaps.namedFlavor(tema), { lang: "it" }).map((l) =>
      l.layout?.["text-font"] ? { ...l, layout: { ...l.layout, "text-font": [CARATTERI_MAPPA[0]] } } : l),
  };
}

function puntiMappa() {
  const per = new Map();
  let senza = 0;
  document.querySelectorAll("#app .giorno li[data-i]").forEach((li) => {
    if (li.hidden || li.closest(".giorno")?.hidden) return;
    const r = STATO.righe[Number(li.dataset.i)];
    const pos = STATO.luoghi?.[chiaveLuogo(r.e)];
    if (!pos) { senza += 1; return; }
    const k = `${pos[0]},${pos[1]}`;
    if (!per.has(k)) per.set(k, { pos, ids: [] });
    per.get(k).ids.push(Number(li.dataset.i));
  });
  const features = [...per.values()].map(({ pos, ids }) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [pos[1], pos[0]] },
    // L'icona del punto è la categoria più presente fra i suoi eventi.
    properties: { ids: ids.join(","), n: ids.length, esatto: pos[2] === "l" ? 1 : 0, cat: catPrevalente(ids) },
  }));
  return { geo: { type: "FeatureCollection", features }, senza };
}

function catPrevalente(ids) {
  const c = new Map();
  ids.forEach((i) => { const k = STATO.righe[i].e.categoria; c.set(k, (c.get(k) ?? 0) + 1); });
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/* Le icone dei punti: l'emoji della categoria in un disco, disegnata su un canvas
   (MapLibre non sa scrivere emoji a colori nei suoi testi). Due versioni per
   categoria: bordo pieno = posto esatto, bordo tratteggiato = centro del comune. */
function iconeMappa(m) {
  const acc = colore("--acc") || "#D8FA3C";
  const fondo = colore("--bg") || "#141110";
  const R = 2;                               // disegnate a doppia risoluzione
  const lato = 38 * R;
  const fai = (emoji, esatto) => {
    const c = document.createElement("canvas");
    c.width = c.height = lato;
    const x = c.getContext("2d");
    const centro = lato / 2, raggio = lato / 2 - 3 * R;
    x.beginPath();
    x.arc(centro, centro, raggio, 0, Math.PI * 2);
    x.fillStyle = fondo;
    x.shadowColor = "rgba(0,0,0,.45)";
    x.shadowBlur = 6 * R;
    x.fill();
    x.shadowBlur = 0;
    x.lineWidth = 2.5 * R;
    x.strokeStyle = acc;
    if (!esatto) x.setLineDash([5 * R, 4 * R]);
    x.stroke();
    x.font = `${19 * R}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(emoji, centro, centro + 1.5 * R);
    return x.getImageData(0, 0, lato, lato);
  };
  const tutte = Object.entries(STATO.icone).concat([["", "✨"]]);
  tutte.forEach(([k, emoji]) => {
    for (const esatto of [1, 0]) {
      const id = `cat-${k}-${esatto}`;
      if (!m.hasImage(id)) m.addImage(id, fai(emoji, esatto), { pixelRatio: R });
    }
  });
}

function aggiornaMappa() {
  const m = STATO?.mappa;
  if (!m || !m.getSource("eventi")) return;
  const { geo, senza } = puntiMappa();
  m.getSource("eventi").setData(geo);
  // I filtri cambiati possono aver tolto il punto aperto: la scheda si chiude.
  if (STATO.puntoSel && !geo.features.some((f) => f.properties.ids === STATO.puntoSel)) chiudiScheda();
  const nota = $("#mappa-nota");
  if (nota) {
    nota.hidden = !senza;
    nota.textContent = senza === 1
      ? "1 evento a vista non ha una posizione e sulla mappa non c'è."
      : `${senza} eventi a vista non hanno una posizione e sulla mappa non ci sono.`;
  }
}

function schedaPunto(props) {
  const ids = String(props.ids).split(",").map(Number);
  const primo = STATO.righe[ids[0]].e;
  const luoghi = [...new Set(ids.map((i) => STATO.righe[i].e.sede || STATO.righe[i].e.luogo).filter(Boolean))];
  const dove = props.esatto
    ? `<p class="dove-mappa"><b>${esc(luoghi[0] ?? "")}</b>${primo.comune ? ` · ${esc(primo.comune)}` : ""}</p>`
    : `<p class="dove-mappa"><b>${esc(primo.comune ?? "")}</b></p><span class="approssimata">Posizione approssimativa: il centro del comune</span>`;
  const righe = ids.map((i) => {
    const { e, data } = STATO.righe[i];
    const p = badgePrezzo(e.prezzo);
    const dest = versoEvento(e);
    return `<li><${dest ? `a ${dest}` : "div"} class="voce">
        <span class="quando">${esc(nomeGiorno(data).slice(0, 3))} ${esc(e.ora ?? "")}</span>
        <span class="cosa">${esc(e.nome)}${props.esatto ? "" : `<small>${esc(e.sede || e.luogo || "")}</small>`}</span>
        <span class="${p.cls}">${esc(p.testo)}</span></${dest ? "a" : "div"}></li>`;
  }).join("");
  return `<div class="scheda-mappa">
      <button type="button" class="chiudi-scheda" data-azione="chiudi-scheda" aria-label="Chiudi">×</button>
      ${dove}<ul>${righe}</ul></div>`;
}

/* La scheda di un punto non è un fumetto attaccato al punto (sul telefono usciva dallo
   schermo): sta ferma in fondo alla mappa, a tutta larghezza, e il punto scelto si accende
   (layer "eventi-sel") e si sposta sopra la scheda. */
function apriScheda(f) {
  const m = STATO.mappa;
  const box = $("#mappa-scheda");
  if (!m || !box) return;
  STATO.puntoSel = f.properties.ids;
  m.setFilter("eventi-sel", ["all", ["!", ["has", "point_count"]], ["==", ["get", "ids"], STATO.puntoSel]]);
  box.innerHTML = schedaPunto(f.properties);
  box.hidden = false;
  box.scrollTop = 0;
  const alta = box.offsetHeight;
  m.easeTo({ center: f.geometry.coordinates, offset: [0, -Math.round(alta / 2)], duration: 350 });
}

function chiudiScheda() {
  STATO.puntoSel = null;
  const box = $("#mappa-scheda");
  if (box) { box.hidden = true; box.innerHTML = ""; }
  if (STATO.mappa?.getLayer("eventi-sel")) {
    STATO.mappa.setFilter("eventi-sel", ["all", ["!", ["has", "point_count"]], ["==", ["get", "ids"], ""]]);
  }
}

/* Sul telefono la mappa si apre a schermo intero (dentro la pagina il dito spostava la mappa
   invece di scorrere): la pagina sotto si ferma, e il tasto indietro la richiude. */
const TELEFONO = () => matchMedia("(max-width: 700px)").matches;
// Il giorno scelto si vede nella testa anche se è in fondo alla riga (Weekend, Domani…).
function centraGiorno() {
  const sel = document.querySelector(".mappa-quando .sel");
  if (sel) sel.parentElement.scrollLeft = sel.offsetLeft - (sel.parentElement.clientWidth - sel.offsetWidth) / 2;
}
function schermoIntero(on) {
  document.body.classList.toggle("mappa-piena", on);
  if (on && !(history.state && history.state.mappa)) history.pushState({ mappa: 1 }, "", location.href);
}
window.addEventListener("popstate", () => {
  if (document.body.classList.contains("mappa-piena") && !(history.state && history.state.mappa)) {
    chiudiMappa(true);
    scriviIndirizzo();   // i filtri scelti con la mappa aperta restano anche nell'indirizzo
  }
});

/* La schermata di caricamento: copre la mappa finché non è disegnata, con una barra.
   La barra segue cose vere: i quattro file della mappa (metà della barra), poi lo stile, poi
   le tessere chieste e arrivate. Fra un passo e l'altro avanza piano da sola, senza mai
   arrivare al passo dopo: ferma vorrebbe dire che si è bloccata. */
function caricatore(box) {
  box.insertAdjacentHTML("beforeend", `<div class="mappa-carica">
      <div class="mappa-carica-dentro">
        <p class="mappa-carica-testo" aria-live="polite">Carico la mappa…</p>
        <div class="mappa-barra" role="progressbar" aria-label="Caricamento della mappa"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
        <p class="mappa-carica-azione" hidden></p>
      </div>
    </div>`);
  const velo = box.lastElementChild;
  const barra = velo.querySelector(".mappa-barra");
  const testo = velo.querySelector(".mappa-carica-testo");
  let val = 0, tetto = 12, bloccata = false;
  const disegna = () => {
    barra.firstElementChild.style.transform = `scaleX(${val / 100})`;
    barra.setAttribute("aria-valuenow", Math.round(val));
  };
  const timer = setInterval(() => { val += (tetto - val) * 0.05; disegna(); }, 150);
  return {
    velo,
    passo(da, fino, scritta) {
      val = Math.max(val, da);
      tetto = Math.max(tetto, fino);
      if (scritta && !bloccata && testo.textContent !== scritta) testo.textContent = scritta;
      disegna();
    },
    // Un intoppo: la scritta cambia e compare «Riprova» (che rifà la mappa da capo).
    intoppo(scritta, riprova, fallita = false) {
      bloccata = true;                  // da qui la scritta resta questa
      velo.classList.toggle("fallita", fallita);   // non carica più niente: via barra e pulsazione
      testo.textContent = scritta;
      const az = velo.querySelector(".mappa-carica-azione");
      az.innerHTML = '<button type="button" class="bott">Riprova</button>';
      az.hidden = false;
      az.firstElementChild.addEventListener("click", riprova);
    },
    fine() {
      clearInterval(timer);
      val = 100;
      disegna();
      velo.classList.add("via");
      setTimeout(() => velo.remove(), 400);
    },
    ferma() { clearInterval(timer); velo.remove(); },
  };
}

/* Inquadra gli eventi a vista (a ogni giorno scelto cambia dove sono). */
function inquadra(m, durata = 0) {
  const fs = puntiMappa().geo.features;
  if (!fs.length) return fs;
  const xs = fs.map((f) => f.geometry.coordinates[0]), ys = fs.map((f) => f.geometry.coordinates[1]);
  m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
    { padding: 50, maxZoom: 13, duration: durata });
  return fs;
}

async function apriMappa() {
  const box = $("#mappa");
  if (!box) return;
  STATO.mappaAperta = true;
  $("#mappa-blocco").hidden = false;
  if (TELEFONO()) {
    schermoIntero(true);
    centraGiorno();
  }
  segnaVista();
  if (STATO.mappa) {
    const m = STATO.mappa;
    m.resize();
    aggiornaMappa();
    if (STATO.reinquadra && m.getSource("eventi")) { STATO.reinquadra = false; inquadra(m, 400); }
    return;
  }

  box.replaceChildren();
  const car = caricatore(box);
  const sulFile = (n) => car.passo(n * 12, (n + 1) * 12, n < 4 ? "Carico la mappa…" : "Preparo la mappa…");
  SU_FILE_MAPPA = sulFile;
  sulFile(FILE_MAPPA);
  let ml;
  try {
    ml = await caricaMappa();
  } catch {
    if (SU_FILE_MAPPA === sulFile) SU_FILE_MAPPA = null;
    if ($("#mappa") === box && !STATO.mappa) {
      car.intoppo("La mappa non si è caricata: forse manca la connessione.", () => { car.ferma(); apriMappa(); }, true);
    } else car.ferma();
    return;
  }
  if (SU_FILE_MAPPA === sulFile) SU_FILE_MAPPA = null;
  if (!STATO.mappaAperta || STATO.mappa || $("#mappa") !== box) { car.ferma(); return; }
  car.passo(50, 60, "Disegno la mappa…");

  const m = new ml.Map({
    container: box,
    style: stileMappa(),
    bounds: RIQUADRO,
    maxBounds: [[RIQUADRO[0][0] - 0.3, RIQUADRO[0][1] - 0.2], [RIQUADRO[1][0] + 0.3, RIQUADRO[1][1] + 0.2]],
    maxZoom: 17,
    attributionControl: { compact: true },
    // Sul telefono la mappa è a schermo intero: si muove con un dito. Sul computer la rotella
    // fa scorrere la pagina, e lo zoom vuole Ctrl/⌘.
    cooperativeGestures: !TELEFONO(),
    locale: {
      "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl + rotella per lo zoom",
      "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ + rotella per lo zoom",
      "CooperativeGesturesHandler.MobileHelpText": "Usa due dita per muovere la mappa",
      "NavigationControl.ZoomIn": "Avvicina",
      "NavigationControl.ZoomOut": "Allontana",
      "NavigationControl.ResetBearing": "Orienta a nord",
    },
  });
  STATO.mappa = m;
  STATO.reinquadra = false;
  m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
  salvagenteMappa(m, box, car);
  m.on("remove", () => car.ferma());

  // Lo stile (60%), poi le tessere: la barra va con quelle arrivate su quelle chieste.
  let chieste = 0, arrivate = 0;
  const tessere = () => car.passo(62 + 36 * (arrivate / Math.max(chieste, 1)), 98, "Disegno la mappa…");
  m.once("styledata", () => car.passo(60, 66));
  m.on("dataloading", (e) => { if (e.tile) { chieste += 1; tessere(); } });
  m.on("data", (e) => { if (e.tile) { arrivate = Math.min(arrivate + 1, chieste); tessere(); } });
  // Il velo va via appena c'è qualcosa da guardare: lo stile e i nostri punti (subito), più il primo
  // pezzo di sfondo o al massimo 3 secondi. Il resto dello sfondo arriva sotto gli occhi: su una
  // rete lenta aspettare tutte le tessere voleva dire mezzo minuto di barra ferma.
  let velo = false;
  // Tolto il velo, se lo sfondo sta ancora arrivando lo dice un'etichetta in basso (su una rete
  // lenta i punti si vedevano su un fondo grigio e sembrava una mappa rotta).
  const sfondoPronto = () => { try { return m.isSourceLoaded("protomaps"); } catch { return false; } };
  const togliVelo = () => {
    if (velo) return;
    velo = true;
    car.fine();
    if (sfondoPronto()) return;
    box.insertAdjacentHTML("beforeend", '<p class="mappa-sfondo" role="status"><span></span>Carico lo sfondo della mappa…</p>');
    const et = box.lastElementChild;
    const via = () => { if (sfondoPronto() || m.loaded()) { et.remove(); m.off("sourcedata", via); m.off("idle", via); } };
    m.on("sourcedata", via);
    m.on("idle", via);
  };
  m.once("load", togliVelo);
  let punti = false;
  // «style.load», non isStyleLoaded(): quella resta falsa finché non sono arrivate tutte le tessere.
  const conPunti = () => {
    if (punti) return;
    punti = true;
    mettiPunti();
    setTimeout(togliVelo, 3000);
    m.on("data", (e) => { if (e.tile && e.sourceId === "protomaps") togliVelo(); });
  };
  m.once("style.load", conPunti);
  m.once("load", conPunti);
  STATO.veloMappa = () => velo;

  const mettiPunti = () => {
    const acc = colore("--acc") || "#D8FA3C";
    const fondo = colore("--bg") || "#141110";
    const testo = colore("--on-acc") || fondo;
    // I punti vicini si raggruppano in un cerchio col totale degli eventi: da lontano la
    // provincia era un mucchio di icone una sopra l'altra. Toccato, il cerchio avvicina.
    m.addSource("eventi", {
      type: "geojson", data: { type: "FeatureCollection", features: [] },
      cluster: true, clusterRadius: 46, clusterMaxZoom: 14,
      clusterProperties: { tot: ["+", ["get", "n"]] },
    });
    const singolo = ["!", ["has", "point_count"]];
    m.addLayer({
      id: "gruppi", type: "circle", source: "eventi", filter: ["has", "point_count"],
      paint: {
        "circle-color": acc, "circle-opacity": 0.95,
        "circle-radius": ["step", ["get", "tot"], 17, 10, 21, 30, 26, 80, 31],
        "circle-stroke-width": 4, "circle-stroke-color": fondo, "circle-stroke-opacity": 0.85,
      },
    });
    m.addLayer({
      id: "gruppi-num", type: "symbol", source: "eventi", filter: ["has", "point_count"],
      layout: { "text-field": ["to-string", ["get", "tot"]], "text-font": ["Noto Sans Medium"],
                "text-size": 14, "text-allow-overlap": true },
      paint: { "text-color": testo },
    });
    iconeMappa(m);
    const icona = ["concat", "cat-",
      ["case", ["has", ["get", "cat"], ["literal", STATO.icone]], ["get", "cat"], ""],
      "-", ["to-string", ["get", "esatto"]]];
    // Il punto scelto: un alone pieno sotto l'icona, nel colore caldo.
    m.addLayer({
      id: "eventi-sel", type: "circle", source: "eventi",
      filter: ["all", singolo, ["==", ["get", "ids"], ""]],
      paint: { "circle-radius": 26, "circle-color": colore("--hot") || "#FF2E93", "circle-opacity": 0.9,
               "circle-stroke-width": 3, "circle-stroke-color": acc },
    });
    m.addLayer({
      id: "eventi-punti", type: "symbol", source: "eventi", filter: singolo,
      layout: {
        "icon-image": icona,
        "icon-size": ["step", ["get", "n"], 1, 2, 1.12, 5, 1.25],
        "icon-allow-overlap": true,
        "symbol-sort-key": ["-", 0, ["get", "n"]],
      },
    });
    // Più eventi nello stesso posto: un bollino col numero, in alto a destra.
    m.addLayer({
      id: "eventi-conta", type: "circle", source: "eventi",
      filter: ["all", singolo, [">", ["get", "n"], 1]],
      paint: { "circle-radius": 9, "circle-color": colore("--hot") || "#FF2E93",
               "circle-translate": [13, -13], "circle-stroke-width": 2, "circle-stroke-color": fondo },
    });
    m.addLayer({
      id: "eventi-numeri", type: "symbol", source: "eventi",
      filter: ["all", singolo, [">", ["get", "n"], 1]],
      layout: {
        "text-field": ["to-string", ["get", "n"]],
        "text-font": ["Noto Sans Medium"],
        "text-size": 11,
        "text-allow-overlap": true,
        "icon-allow-overlap": true,
      },
      paint: { "text-color": testo, "text-translate": [13, -13] },
    });
    aggiornaMappa();
    const fs = inquadra(m);
    // Si torna da una pagina evento: stessa inquadratura e stessa scheda aperta.
    const v = STATO.vistaMappa;
    if (v?.centro) {
      STATO.vistaMappa = null;
      m.jumpTo({ center: v.centro, zoom: v.zoom });
      const punto = fs.find((f) => f.properties.ids === v.punto);
      if (punto) apriScheda(punto);
    }
  };

  m.on("click", async (ev) => {
    const g = m.queryRenderedFeatures(ev.point, { layers: ["gruppi"] })[0];
    if (g) {
      chiudiScheda();
      const z = await m.getSource("eventi").getClusterExpansionZoom(g.properties.cluster_id);
      m.easeTo({ center: g.geometry.coordinates, zoom: Math.min(z + 0.3, 16), duration: 450 });
      return;
    }
    const f = m.queryRenderedFeatures(ev.point, { layers: ["eventi-punti"] })[0];
    if (f) apriScheda(f); else chiudiScheda();
  });
  $("#mappa-scheda").addEventListener("click", (e) => {
    if (e.target.closest('[data-azione="chiudi-scheda"]')) chiudiScheda();
  });
  for (const l of ["eventi-punti", "gruppi"]) {
    m.on("mouseenter", l, () => { m.getCanvas().style.cursor = "pointer"; });
    m.on("mouseleave", l, () => { m.getCanvas().style.cursor = ""; });
  }
}

/* A volte, sul telefono, la mappa si apriva vuota. Tre cause, tre rimedi:
   - nasce mentre il riquadro cambia misura (schermo intero, barra del browser che sparisce):
     ResizeObserver e due resize ai frame dopo, così la tela prende la misura vera;
   - il telefono butta via la grafica (WebGL) quando la pagina va in secondo piano o è a corto di
     memoria, soprattutto su iPhone: se non torna da sola in un attimo, la mappa si rifà;
   - le tessere non arrivano e non si vede niente: dopo 20 secondi si dice, con un bottone per
     riprovare (se i punti si vedono già non si dice: lo sfondo arriva da sé). */
function rifaiMappa() {
  if (STATO.mappa) { try { STATO.mappa.remove(); } catch { /* già andata */ } STATO.mappa = null; }
  if (STATO.mappaAperta) apriMappa();
}
function salvagenteMappa(m, box, car) {
  const ro = new ResizeObserver(() => { if (STATO.mappa === m && box.offsetWidth && box.offsetHeight) m.resize(); });
  ro.observe(box);
  m.on("remove", () => ro.disconnect());
  requestAnimationFrame(() => requestAnimationFrame(() => { if (STATO.mappa === m) m.resize(); }));
  let persa = null;
  m.on("webglcontextlost", () => { persa = setTimeout(() => { if (STATO.mappa === m) rifaiMappa(); }, 800); });
  m.on("webglcontextrestored", () => { clearTimeout(persa); persa = null; });
  // Dopo 20 secondi senza niente da vedere la schermata lo dice, e la barra resta dov'è. Se la
  // mappa si vede già (il velo è andato), lo sfondo che finisce di arrivare non è un intoppo.
  const guardia = setTimeout(() => {
    if (STATO.mappa !== m || m.loaded() || STATO.veloMappa?.()) return;
    car.intoppo("La mappa ci mette più del solito: la connessione è lenta.", rifaiMappa);
  }, 20000);
  m.on("load", () => clearTimeout(guardia));
}
// Tornando alla pagina (app riaperta, schermo sbloccato) con la mappa aperta: se la grafica è
// andata persa nel frattempo, la mappa si rifà; se no basta rimisurarla.
document.addEventListener("visibilitychange", () => {
  const m = STATO?.mappa;
  if (document.visibilityState !== "visible" || !m || !STATO.mappaAperta) return;
  const gl = m.getCanvas().getContext("webgl2") || m.getCanvas().getContext("webgl");
  if (!gl || gl.isContextLost()) rifaiMappa(); else m.resize();
});

function chiudiMappa(daIndietro = false) {
  const piena = document.body.classList.contains("mappa-piena");
  STATO.mappaAperta = false;
  const blocco = $("#mappa-blocco");
  if (blocco) blocco.hidden = true;
  document.body.classList.remove("mappa-piena");
  // Chiusa col bottone: si toglie anche la voce di cronologia aggiunta all'apertura.
  if (piena && !daIndietro && history.state && history.state.mappa) history.back();
  segnaVista();
}

/* ------------------------------------------------------------------ tour

   Chi entra per la prima volta vede un giro guidato. Si salta in qualsiasi
   momento (bottone, Esc o click fuori), e si rivede da "Come funziona il sito"
   nel piede. Che sia già stato visto lo ricorda un cookie tecnico, `eb_tour`,
   scritto solo alla chiusura.

   !! TOUR va tenuto allineato al sito: ogni modifica a una funzione della pagina
   aggiorna anche i passi qui sotto, nella stessa modifica. Il controllo meccanico
   è `tools/prova-tour.py`. `facoltativo` = quel pezzo può legittimamente mancare. */

const TOUR = [
  { titolo: "Benvenuto su Eventibergamo",
    testo: "Tutti gli eventi di Bergamo e provincia delle prossime due settimane, più i film in sala, in una pagina sola. Ti mostriamo come usarla: trenta secondi." },
  { cerca: [".testata .speciali"], facoltativo: true,
    titolo: "Le pagine delle feste",
    testo: "Sotto il titolo, le pagine delle feste: Santa Lucia, i mercatini paese per paese, Natale con presepi e concerti, Capodanno e la Befana. Si aggiornano con il resto del sito." },
  { cerca: ["#adesso"], facoltativo: true,
    titolo: "Adesso e tra poco",
    testo: "In cima, quello che è in corso e quello che comincia nelle prossime tre ore, con «tra 40 min» o «fino alle 4». Si aggiorna da solo ogni minuto; con ricerca o filtri accesi si nasconde." },
  { cerca: [".testata .porte"],
    titolo: "Scegli la zona e Bergamo in numeri",
    testo: "Sotto il titolo, «Scegli la zona» apre le pagine di Bergamo città, Hinterland, Isola, Bassa, Val Seriana, Val Brembana e Imagna: gli stessi filtri e la mappa, coi soli eventi di lì. «Bergamo in numeri» mostra quanti eventi abbiamo pubblicato, per mese, giorno della settimana, zona, categoria e locale." },
  { cerca: ["#vetrine"], facoltativo: true,
    titolo: "Dj set e discoteche",
    testo: "In cima, le serate da ballare dei prossimi giorni, con la loro locandina. Scorri di lato e tocca una locandina per aprire la pagina della serata. Con ricerca o filtri accesi la fila si nasconde." },
  { cerca: [".barra"],
    titolo: "Cerca e scegli il giorno",
    testo: "Scrivi un nome, un locale, un comune, un artista o un film. Sotto, quando: tutto, oggi, stasera (dalle 17), domani, il weekend che viene, o un giorno preciso. In «Tutto» vedi una settimana: il bottone in fondo apre i giorni dopo. La barra ti segue mentre scorri. Anche la pagina di ogni giorno (tocca il titolo di un giorno) ha questi filtri. Cinema e archivio delle serate passate sono in fondo alla pagina." },
  { cerca: ["#filtro-cat"],
    titolo: "Categorie",
    testo: "Tocca una o più categorie: concerti, sagre, teatro… La fila scorre di lato: trascinala o usa le frecce ai lati per vedere le altre. Il numero dice quanti eventi ci sono con il giorno e gli altri filtri che hai scelto. «Film in sala» mostra i film del giorno. Ritocca per spegnerle." },
  { cerca: ["#apri-filtri"],
    titolo: "Altri filtri",
    testo: "«Filtri» apre il pannello con zona e orario (anche più d'uno), «Gratis / n.d.» (gratis, o prezzo non pubblicato dalle fonti) e le parole chiave (puoi accenderne più d'una: basta che l'evento ne abbia una). Il numero dice quanti ne hai accesi; «Azzera i filtri» rimette tutto." },
  { cerca: [".vista"],
    titolo: "Lista, mappa o orari",
    testo: "«Orari» mette un giorno in griglia, come il programma di un festival: le ore in orizzontale, i posti uno per riga, il colore dice se è una serata da ballare, musica dal vivo o altro, e una linea segna adesso. Il giorno e i filtri sono quelli in alto (con «Tutto» o «Weekend» mostra il primo giorno); tocca una barra per aprire l'evento, sul telefono scorri di lato. «Mappa» mostra dove sono gli eventi a vista, e segue i filtri. Da lontano i posti vicini si raggruppano in un cerchio col numero degli eventi: toccalo per avvicinarti. Ogni punto ha l'icona della categoria; toccalo: si accende e in fondo alla mappa appare la scheda con cosa c'è lì, e da lì tocchi un evento per aprirne la pagina. Bordo tratteggiato = sappiamo solo il comune, non il posto esatto. «Lista» la richiude. La prima volta ci mette qualche secondo: una barra mostra a che punto è, e se non arriva c'è «Riprova». Sul telefono la mappa si apre a tutto schermo, con giorni e filtri in alto: «×» o il tasto indietro la chiudono." },
  { cerca: [".giorno li[data-i]"], facoltativo: true,
    titolo: "Come si legge un evento",
    testo: "Ora d'inizio (e di fine, se la sappiamo), nome, luogo e zona, prezzo: «n.d.» vuol dire che le fonti non lo pubblicano. Tocca l'evento per aprire la sua pagina: lì il bottone «Vai alla fonte» porta al post o al sito del locale o dell'organizzatore, a un portale, o al post di una pagina che raccoglie eventi quando è l'unica fonte. Tornando indietro ritrovi la lista com'era." },
  { cerca: [".giorno li[data-i] .gesti"], facoltativo: true,
    titolo: "Salva, calendario, condividi",
    testo: "«Salva» mette la stella all'evento: «★ Salvati», accanto a «Filtri», mostra solo quelli. Restano su questo dispositivo, senza account, e quelli passati spariscono da soli. «Calendario» lo aggiunge al calendario del telefono; «Condividi» manda a chi vuoi il link alla pagina di quell'evento. Con «★ Salvati» acceso compare «Crea l'immagine»: una storia 9:16 con le tue serate, fatta nel telefono, da condividere. «Vicino a me», accanto a «Filtri», mette prima gli eventi più vicini a dove sei. Il luogo sottolineato porta alla pagina del locale, con tutte le sue serate; nella pagina di un evento trovi anche «Portami lì» e cosa c'è prima e dopo lì vicino." },
  { cerca: ["#scorri"],
    titolo: "Scorri e novità",
    testo: "«↔ Scorri» ti mostra gli eventi uno alla volta, con i filtri che hai acceso: trascina a destra (o ★) per salvarlo, a sinistra (o ✕) per passare. «✦ Novità», se lo accendi, dalla volta dopo segna con «nuovo» gli eventi aggiunti dall'ultima visita, e il bottone «Nuovi» mostra solo quelli. La ricerca perdona: «techno» trova i dj set, «bimbi» gli eventi per famiglie, una lettera sbagliata passa." },
  { cerca: ["details.cine"], facoltativo: true,
    titolo: "Al cinema",
    testo: "In fondo a ogni giorno, i film in sala quel giorno, con sale e orari. Seguono zona, orario e ricerca." },
  { cerca: [".invito", ".apri-profilo"],
    titolo: "Il tuo profilo",
    testo: "Scegli i filtri che vuoi trovare già accesi quando torni: quando, categorie, zona, orario, gratis / n.d. (le parole chiave no). Resta su questo dispositivo, senza account." },
  { titolo: "Tutto qui",
    testo: "Puoi rivedere questo giro quando vuoi da «Come funziona il sito», in fondo alla pagina. Lì trovi anche le pagine Stasera, Gratis, Concerti, Serate fisse, Locandine, Dj e artisti, i calendari da abbonare, «Segnala un locale o un sito» per dirci chi manca, «Testo più grande» e «Alto contrasto», cosa facciamo (e non facciamo) con i tuoi dati e come mettere il sito sulla schermata Home come un'app." },
];

const COOKIE_TOUR = "eb_tour";

function tourVisto() {
  return document.cookie.split("; ").some((c) => c.startsWith(COOKIE_TOUR + "="));
}
function segnaTourVisto() {
  const sicuro = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_TOUR}=1; Max-Age=${UN_ANNO}; Path=/; SameSite=Lax${sicuro}`;
}

function bersaglio(passo) {
  for (const sel of passo.cerca ?? []) {
    const el = [...document.querySelectorAll(`#app ${sel}`)].find((x) => x.getClientRects().length);
    if (el) return el;
  }
  return null;
}

function avviaTour() {
  if (!STATO || document.querySelector(".tour-velo")) return;
  const passi = TOUR.filter((p) => !p.cerca || bersaglio(p));
  let i = 0;

  const velo = document.createElement("div");
  velo.className = "tour-velo";
  const luce = document.createElement("div");
  luce.className = "tour-luce";
  const box = document.createElement("div");
  box.className = "tour-box";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "tour-titolo");
  document.body.append(velo, luce, box);
  const prima = document.activeElement;

  function centra(el) {
    const r = el.getBoundingClientRect();
    const y = scrollY + r.top - Math.max(16, (innerHeight - r.height) / 2 - 80);
    scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }

  function posiziona() {
    const el = bersaglio(passi[i]);
    const bw = Math.min(380, innerWidth - 32);
    box.style.width = `${bw}px`;
    if (!el) {
      luce.style.cssText = `top:${innerHeight / 2}px;left:${innerWidth / 2}px;width:0;height:0;border-width:0`;
      box.style.left = `${(innerWidth - bw) / 2}px`;
      box.style.top = `${Math.max(16, (innerHeight - box.offsetHeight) / 2)}px`;
      return;
    }
    const r = el.getBoundingClientRect();
    const m = 8;
    luce.style.cssText = `top:${r.top - m}px;left:${r.left - m}px;width:${r.width + 2 * m}px;height:${r.height + 2 * m}px`;
    const bh = box.offsetHeight;
    const sotto = innerHeight - r.bottom - m - 14;
    const top = sotto >= bh ? r.bottom + m + 14
      : r.top - m - 14 >= bh ? r.top - m - 14 - bh
      : innerHeight - bh - 16;
    box.style.top = `${Math.max(16, top)}px`;
    box.style.left = `${Math.min(Math.max(16, r.left), innerWidth - bw - 16)}px`;
  }

  function mostra() {
    const p = passi[i];
    const ultimo = i === passi.length - 1;
    box.innerHTML = `
      <div class="tour-conta">${i + 1} / ${passi.length}</div>
      <h2 id="tour-titolo">${esc(p.titolo)}</h2>
      <p>${esc(p.testo)}</p>
      <div class="azioni">
        ${ultimo ? "" : '<button type="button" class="link" data-tour="salta">Salta il tour</button>'}
        <span class="spinta"></span>
        ${i > 0 ? '<button type="button" class="bott" data-tour="indietro">Indietro</button>' : ""}
        <button type="button" class="bott pieno" data-tour="avanti">${ultimo ? "Fine" : i === 0 ? "Inizia" : "Avanti"}</button>
      </div>`;
    const el = bersaglio(p);
    if (el) centra(el);
    posiziona();
    box.querySelector('[data-tour="avanti"]').focus();
  }

  function chiudi() {
    segnaTourVisto();
    velo.remove(); luce.remove(); box.remove();
    removeEventListener("resize", posiziona);
    removeEventListener("keydown", tasti);
    scrollTo({ top: 0, behavior: "instant" });
    prima?.focus?.();
  }

  function tasti(e) {
    if (e.key === "Escape") chiudi();
    else if (e.key === "ArrowRight") vai(1);
    else if (e.key === "ArrowLeft") vai(-1);
  }

  function vai(d) {
    if (i + d >= passi.length) return chiudi();
    i = Math.max(0, i + d);
    mostra();
  }

  box.addEventListener("click", (e) => {
    const a = e.target.closest("[data-tour]")?.dataset.tour;
    if (a === "salta") chiudi();
    else if (a === "avanti") vai(1);
    else if (a === "indietro") vai(-1);
  });
  velo.addEventListener("click", chiudi);
  addEventListener("resize", posiziona);
  addEventListener("keydown", tasti);
  mostra();
}

/* ------------------------------------------------------------------ tornare alla lista

   Da una pagina evento «indietro» deve ridare la lista com'era. Se il browser tiene la pagina
   in memoria non c'è niente da fare; se la ricarica, i dati arrivano dopo e filtri, salvati,
   mappa e punto di lettura andrebbero persi. Uscendo si scrivono quindi nella voce di
   cronologia (history.state: sta nel browser, niente cookie né memoria del sito) e al ritorno
   si rimettono. La posizione di «Vicino a me» non si scrive mai. */
const STRISCE = [".vscorri", ".quando-riga", ".tessere"];

function fotografa() {
  if (!STATO || !$("#cerca")) return;
  const f = STATO.f, m = STATO.mappa;
  const li = [...document.querySelectorAll("#app section.giorno li[data-k]")]
    .find((x) => x.getClientRects().length && x.getBoundingClientRect().bottom > 80);
  const eb = {
    f: { ...f, cat: [...f.cat], zona: [...f.zona], fascia: [...f.fascia], kw: [...f.kw] },
    y: scrollY,
    ancora: li ? { k: li.dataset.k, top: li.getBoundingClientRect().top } : null,
    cine: [...document.querySelectorAll("#app details.cine[open]")].map((x) => x.closest("section").dataset.d),
    kwAperte: !!STATO.kwAperte,
    tuttiGiorni: !!STATO.tuttiGiorni,
    griglia: STATO.griglia ? true : null,
    strisce: STRISCE.map((s) => $(`#app ${s}`)?.scrollLeft ?? 0),
    mappa: STATO.mappaAperta
      ? (m ? { centro: m.getCenter().toArray(), zoom: m.getZoom(), punto: STATO.puntoSel } : {}) : null,
  };
  history.scrollRestoration = "manual";
  history.replaceState({ ...(history.state ?? {}), eb }, "");
}
document.addEventListener("click", (ev) => {
  const a = ev.target.closest?.("a[href]");
  if (a && !a.target) fotografa();
}, true);
window.addEventListener("pagehide", fotografa);

// Lo stato lasciato uscendo, solo se si sta tornando (indietro/avanti) o ricaricando.
function daRimettere() {
  const tipo = performance.getEntriesByType("navigation")[0]?.type;
  return tipo === "back_forward" || tipo === "reload" ? history.state?.eb ?? null : null;
}
function rimettiFiltri(eb) {
  const f = { ...filtriVuoti(STATO.quandoPagina), ...eb.f, vicino: false,
              cat: new Set(eb.f.cat), zona: new Set(STATO.zona ? [] : zoneBuone(eb.f.zona ?? [])), fascia: new Set(eb.f.fascia), kw: new Set(eb.f.kw) };
  if (STATO.giorno || (/^\d{4}-/.test(f.quando) && f.quando < STATO.oggi)) f.quando = STATO.quandoPagina;
  STATO.f = f;
  STATO.kwAperte = eb.kwAperte;
  STATO.tuttiGiorni = eb.tuttiGiorni;
  STATO.griglia = !!eb.griglia && !eb.mappa;
  STATO.mappaAperta = !!eb.mappa;
  STATO.vistaMappa = eb.mappa;
}
function rimettiPosizione(eb) {
  document.querySelectorAll("#app details.cine").forEach((x) => {
    if (eb.cine.includes(x.closest("section").dataset.d)) x.open = true;
  });
  const scorri = () => {
    STRISCE.forEach((s, i) => { const el = $(`#app ${s}`); if (el) el.scrollLeft = eb.strisce[i]; });
    // Si riparte dalla scheda che si aveva davanti: vale anche se sopra è cambiato qualcosa.
    const li = eb.ancora && [...document.querySelectorAll("#app section.giorno li[data-k]")]
      .find((x) => x.dataset.k === eb.ancora.k && x.getClientRects().length);
    scrollTo({ top: li ? scrollY + li.getBoundingClientRect().top - eb.ancora.top : eb.y, behavior: "instant" });
  };
  scorri();
  document.fonts.ready.then(scorri);
  // «Vicino a me» si riaccende solo se il permesso c'è già: nessuna richiesta a sorpresa.
  if (eb.f.vicino) navigator.permissions?.query({ name: "geolocation" }).then(async (p) => {
    if (p.state !== "granted") return;
    await alternaVicino();
    scorri();
  }).catch(() => {});
}

/* ------------------------------------------------------------------ idee del 10/12/2026

   Adesso e tra poco, vista a orari, novità dall'ultima visita, ricerca che perdona, modalità
   «Scorri», immagine dei salvati da condividere, meteo sui giorni. Tutto nel browser: niente
   esce da qui. Le sole cose che restano sul dispositivo sono `eb_visita` (se accendi le novità)
   e, nella sessione, `eb_ultima`: vedi /privacy/ e CANCELLA_COOKIE in statico.py. */

/* Minuti dall'inizio del giorno; prima delle 5 è la notte dopo (00:30 = 24:30). Come minuti() in extra.py. */
function minutiDi(ora) {
  const m = /^(\d{1,2})[:.](\d\d)/.exec(ora ?? "");
  if (!m) return null;
  const h = +m[1];
  return h * 60 + +m[2] + (h < 5 ? 1440 : 0);
}
function adessoRoma() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: ROMA, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`, data: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const traQuanto = (m) => (m < 60 ? `tra ${m} min` : `tra ${Math.floor(m / 60)} h${m % 60 ? " " + String(m % 60).padStart(2, "0") : ""}`);

/* Adesso e tra poco: quello che è in corso e quello che comincia nelle prossime tre ore. */
function adessoVoci() {
  const ora = adessoRoma();
  // Dopo mezzanotte (prima delle 5) la serata è ancora quella di ieri.
  const notte = ora.min < 300;
  const giorno = notte ? piuGiorni(ora.data, -1) : ora.data;
  const adesso = ora.min + (notte ? 1440 : 0);
  const g = STATO.dati.giorni.find((x) => x.data === giorno);
  if (!g) return [];
  const voci = [];
  g.eventi.forEach((e) => {
    const inizio = minutiDi(e.ora);
    if (inizio == null) return;
    let fine = minutiDi(e.ora_fine);
    if (fine != null && fine <= inizio) fine += 1440;
    if (inizio <= adesso) {
      const finita = fine != null ? adesso >= fine : adesso - inizio > 60;
      if (!finita) voci.push({ e, data: giorno, stato: "in corso", peso: 0, inizio,
        detto: fine != null ? `in corso, fino alle ${e.ora_fine}` : `iniziato alle ${e.ora}` });
    } else if (inizio - adesso <= 180) {
      voci.push({ e, data: giorno, stato: "presto", peso: 1, inizio, detto: `${traQuanto(inizio - adesso)} · ${e.ora}` });
    }
  });
  return voci.sort((a, b) => a.peso - b.peso || a.inizio - b.inizio).slice(0, 12);
}
function bloccoAdesso() {
  if (STATO.giorno || !["tutto", "oggi", "stasera"].includes(STATO.f.quando)) return "";
  return `<section class="adesso" id="adesso" aria-labelledby="adesso-t" hidden>${adessoInterno()}</section>`;
}
function adessoInterno() {
  const voci = adessoVoci();
  if (!voci.length) return "";
  const carte = voci.map(({ e, stato, detto }) => `<a class="acarta${stato === "in corso" ? " live" : ""}" ${versoEvento(e)}>
      <small>${stato === "in corso" ? '<span class="punto-live" aria-hidden="true"></span>' : ""}${esc(detto)}</small>
      <b><i>${esc(STATO.icone[e.categoria] ?? "✨")}</i> ${esc(e.nome)}</b>
      <span>${esc(e.luogo ?? e.comune ?? "")}</span></a>`).join("");
  return `<h2 id="adesso-t">Adesso e tra poco</h2><div class="ascorri">${carte}</div>`;
}
function aggiornaAdesso() {
  const box = $("#adesso");
  if (!box) return;
  const dentro = adessoInterno();
  if (box.dataset.html !== dentro) { box.innerHTML = dentro; box.dataset.html = dentro; }
  const f = STATO.f;
  const filtri = f.cat.size + f.zona.size + f.fascia.size + f.gratis + f.kw.size + f.salvati + !!f.nuovi;
  box.hidden = !dentro || !!(filtri || f.q) || STATO.griglia;
}
setInterval(() => { if (STATO && document.visibilityState === "visible") aggiornaAdesso(); }, 60000);

/* Novità: gli eventi pubblicati dopo la tua ultima visita (campo `visto` in corrente.json). Si
   accende solo se lo chiedi tu (bottone «Novità»): allora il browser ricorda l'ora della visita. */
const NOVITA = (() => {
  try {
    const sess = sessionStorage.getItem("eb_ultima");
    const prima = localStorage.getItem("eb_visita");
    if (prima === null) return { attivo: false, ultima: "" };
    if (sess !== null) return { attivo: true, ultima: sess };
    sessionStorage.setItem("eb_ultima", prima);
    localStorage.setItem("eb_visita", adessoRoma().iso);
    return { attivo: true, ultima: prima };
  } catch { return { attivo: false, ultima: "" }; }
})();
const eNuovo = (e) => NOVITA.attivo && NOVITA.ultima && e.visto && e.visto > NOVITA.ultima;
function attivaNovita() {
  try {
    const t = adessoRoma().iso;
    localStorage.setItem("eb_visita", t);
    sessionStorage.setItem("eb_ultima", t);
    Object.assign(NOVITA, { attivo: true, ultima: t });
  } catch { /* navigazione privata */ }
}
function spegniNovita() {
  try { localStorage.removeItem("eb_visita"); sessionStorage.removeItem("eb_ultima"); } catch { /* niente */ }
  Object.assign(NOVITA, { attivo: false, ultima: "" });
}
function aggiornaNovita() {
  const b = $("#nuovi");
  if (!b) return;
  const n = document.querySelectorAll("#app li[data-nuovo]").length;
  if (!NOVITA.attivo) {
    b.hidden = false;
    b.innerHTML = "✦ Novità";
    b.title = "Segna gli eventi aggiunti dopo la tua visita di oggi";
    return;
  }
  if (!n) STATO.f.nuovi = false;
  b.hidden = !n;
  b.innerHTML = `✦ Nuovi <b>${n}</b>`;
  b.title = "Gli eventi aggiunti dalla tua ultima visita";
  b.classList.toggle("acceso", !!STATO.f.nuovi);
  b.setAttribute("aria-pressed", !!STATO.f.nuovi);
}
function avviso(testo) {
  let t = $(".avviso-volante");
  if (!t) { t = document.createElement("div"); t.className = "avviso-volante"; t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = testo;
  t.classList.add("su");
  clearTimeout(avviso.t);
  avviso.t = setTimeout(() => t.classList.remove("su"), 3800);
}

/* Ricerca che perdona: sinonimi, e una lettera sbagliata (due nelle parole lunghe) passa lo stesso. */
const SINONIMI = {
  techno: ["dj", "techno", "house", "elettronic"], house: ["dj", "house"], disco: ["dj", "discotec"], discoteca: ["dj", "discotec"],
  discoteche: ["dj", "discotec"], ballare: ["dj", "danza", "liscio", "latin"], party: ["dj", "party", "festa"], festa: ["festa", "sagra", "party"],
  bimbi: ["famiglia", "bambin", "laborator"], bambini: ["famiglia", "bambin", "laborator"], famiglie: ["famiglia", "bambin"], kids: ["famiglia", "bambin"],
  concerto: ["live", "classica", "concert"], concerti: ["live", "classica", "concert"], coro: ["classica", "coro"], cori: ["classica", "cor"], gospel: ["classica", "gospel"], banda: ["classica", "band"], musica: ["live", "dj", "musica"], band: ["live", "band"], jazz: ["jazz"],
  teatro: ["teatro", "spettacol"], spettacolo: ["teatro", "spettacol"], comico: ["teatro", "comic", "cabaret"], cabaret: ["teatro", "cabaret", "comic"],
  cena: ["cena", "cenon", "degustaz"], mangiare: ["cena", "sagra", "food", "degustaz"], vino: ["vino", "degustaz", "enoteca", "cantina"],
  birra: ["birra", "beer", "brew"], aperitivo: ["aperitiv", "apericena", "spritz"], aperitivi: ["aperitiv", "apericena"],
  mostra: ["mostra", "arte", "esposiz"], mostre: ["mostra", "arte", "esposiz"], arte: ["mostra", "arte"], museo: ["museo", "mostra", "visita"],
  libri: ["incontro", "libr", "presentaz"], libro: ["incontro", "libr", "presentaz"], sport: ["sport", "corsa", "run", "torneo"],
  corsa: ["corsa", "run", "sport"], mercatino: ["mercatin"], mercatini: ["mercatin"], natale: ["natale", "mercatin", "presepe"],
  karaoke: ["karaoke"], quiz: ["quiz", "trivia", "torneo"], latino: ["latin", "reggaeton", "salsa", "bachata"], latina: ["latin", "reggaeton", "salsa"],
  liscio: ["liscio", "danza", "balera"], film: ["cinema", "film", "proiez"], cinema: ["cinema", "film", "proiez"], gita: ["visita", "escursion", "passeggiat"],
};
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prec = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const riga = [i];
    let minimo = i;
    for (let j = 1; j <= b.length; j++) {
      riga[j] = Math.min(prec[j] + 1, riga[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      minimo = Math.min(minimo, riga[j]);
    }
    if (minimo > max) return max + 1;
    prec = riga;
  }
  return prec[b.length];
}
const PAROLE_T = new Map();
function parolaOk(p, t) {
  if (t.includes(p)) return true;
  const alt = SINONIMI[p] ?? (p.length >= 5 ? SINONIMI[Object.keys(SINONIMI).find((k) => lev(k, p, 1) <= 1)] : null);
  if (alt && alt.some((a) => t.includes(a))) return true;
  if (p.length < 4) return false;
  const tol = p.length >= 8 ? 2 : 1;
  let parole = PAROLE_T.get(t);
  if (!parole) { parole = t.split(/[^a-z0-9]+/).filter((w) => w.length >= 3); PAROLE_T.set(t, parole); }
  return parole.some((w) => lev(w, p, tol) <= tol || (w.length > p.length && lev(w.slice(0, p.length), p, tol) <= tol));
}

/* La vista a orari: un giorno come il programma di un festival. Ore in orizzontale, posti in verticale.
   Il giorno e i filtri sono quelli principali, in alto: qui non ce ne sono altri. */
const DURATA = (e) => (e.categoria === "dj" ? 240 : ["mostra", "mercatino", "sagra"].includes(e.categoria) ? 300 : 120);
// Tre famiglie di colore, con la legenda: la notte (dj, danza), la musica dal vivo, tutto il resto.
const GRUPPO_ORARI = (c) => (["dj", "danza"].includes(c) ? "notte" : ["live", "classica"].includes(c) ? "musica" : "altro");
function grigliaHtml() {
  const sez = [...document.querySelectorAll("#app section.giorno[data-d]")].find((x) => !x.hidden);
  if (!sez) return '<p class="vuoto">Nessun evento con questi filtri.</p>';
  const giorno = sez.dataset.d;
  const righe = [...sez.querySelectorAll("ul.lista:not(.cine-lista) > li[data-i]:not([hidden])")].map((li) => STATO.righe[+li.dataset.i]);
  const conOra = righe.filter((r) => minutiDi(r.e.ora) != null);
  const senza = righe.filter((r) => minutiDi(r.e.ora) == null);
  const titolo = `<h2 class="gg-titolo">${esc(giorno === STATO.oggi ? "Oggi" : nomeGiorno(giorno))} ${dataUTC(giorno).getUTCDate()} ${esc(MESI_IT[dataUTC(giorno).getUTCMonth()])}
    <small>${conOra.length} ${conOra.length === 1 ? "evento" : "eventi"} con l'orario</small></h2>`;
  if (!conOra.length) return `${titolo}<p class="vuoto">Quel giorno nessun evento ha un orario.</p>`;
  const fineDi = (e) => { const i = minutiDi(e.ora); let f = minutiDi(e.ora_fine); if (f != null && f <= i) f += 1440; return f; };
  let da = Math.min(...conOra.map((r) => minutiDi(r.e.ora)));
  let a = Math.max(...conOra.map((r) => fineDi(r.e) ?? minutiDi(r.e.ora) + DURATA(r.e)));
  da = Math.floor(da / 60) * 60;
  a = Math.max(da + 180, Math.min(Math.ceil(a / 60) * 60, 30 * 60));
  const ore = (a - da) / 60;
  const pos = (m) => `${(((m - da) / (a - da)) * 100).toFixed(3)}%`;
  const posti = new Map();
  conOra.sort((x, y) => minutiDi(x.e.ora) - minutiDi(y.e.ora)).forEach((r) => {
    const k = r.e.luogo || r.e.comune || "";
    if (!posti.has(k)) posti.set(k, []);
    posti.get(k).push(r);
  });
  const ora2 = (h) => String(h % 24).padStart(2, "0");
  const testa = Array.from({ length: ore }, (_, i) => `<span style="left:${pos(da + i * 60)}">${ora2(da / 60 + i)}:00</span>`).join("");
  const nomePosto = (l) => { const [n, ...c] = String(l).split(", "); return `<b>${esc(n)}</b>${c.length ? `<small>${esc(c.join(", "))}</small>` : ""}`; };
  const html = [...posti].map(([luogo, rr]) => `<div class="gg-riga"><div class="gg-posto" title="${esc(luogo)}">${nomePosto(luogo)}</div>
      <div class="gg-pista">${rr.map(({ e }) => {
        const i = minutiDi(e.ora);
        const fv = fineDi(e);
        const f = Math.min(fv ?? i + DURATA(e), a);
        const p = badgePrezzo(e.prezzo);
        return `<a class="gg-ev${fv == null ? " stima" : ""}" data-g="${GRUPPO_ORARI(e.categoria)}" ${versoEvento(e)} style="left:${pos(i)};width:calc(${pos(f)} - ${pos(i)} - 4px)"
          title="${esc(`${e.ora}${e.ora_fine ? "–" + e.ora_fine : ""} · ${e.nome} · ${p.testo}`)}"><span class="gg-t"><b><i>${esc(STATO.icone[e.categoria] ?? "✨")}</i> ${esc(e.nome)}</b>
          <small>${esc(e.ora)}${e.ora_fine ? "–" + esc(e.ora_fine) : ""} · ${esc(p.testo)}</small></span></a>`;
      }).join("")}</div></div>`).join("");
  const ora = adessoRoma();
  const adesso = giorno === ora.data ? ora.min : giorno === piuGiorni(ora.data, -1) && ora.min < 300 ? ora.min + 1440 : null;
  const linea = adesso != null && adesso >= da && adesso <= a
    ? `<div class="gg-adesso" style="left:calc(var(--posto) + (100% - var(--posto)) * ${((adesso - da) / (a - da)).toFixed(4)})" aria-hidden="true"><span>adesso</span></div>` : "";
  return `${titolo}
    <div class="gg-legenda" aria-label="Legenda"><span data-g="notte">Dj set e ballo</span><span data-g="musica">Musica dal vivo</span><span data-g="altro">Il resto</span>
      <span class="stima">fine non indicata: durata stimata</span></div>
    <div class="gg-scorri" style="--ore:${ore}" data-da="${da}" data-a="${a}" data-adesso="${adesso ?? ""}"><div class="gg-dentro">
      <div class="gg-riga gg-ore"><div class="gg-posto"><small>Dove</small></div><div class="gg-pista">${testa}</div></div>
      ${html}${linea}</div></div>
    ${senza.length ? `<p class="gg-senza"><b>Senza orario:</b> ${senza.map(({ e }) => `<a ${versoEvento(e)}>${esc(e.nome)}</a>`).join(" · ")}</p>` : ""}`;
}
function aggiornaGriglia() {
  const box = $("#griglia");
  if (!box) return;
  document.body.classList.toggle("griglia-aperta", !!STATO.griglia);
  box.hidden = !STATO.griglia;
  if (!STATO.griglia) return;
  // Si ricorda l'ORA che si aveva a sinistra, non i pixel: un filtro cambia l'inizio della griglia.
  const sc0 = box.querySelector(".gg-scorri");
  const pista0 = sc0?.querySelector(".gg-riga .gg-pista");
  const prima = sc0 && pista0 ? { t: +sc0.dataset.da + (sc0.scrollLeft / pista0.offsetWidth) * (sc0.dataset.a - sc0.dataset.da),
    y: sc0.scrollTop, g: box.dataset.giorno } : null;
  box.innerHTML = grigliaHtml();
  const giorno = box.querySelector(".gg-scorri") ? [...document.querySelectorAll("#app section.giorno[data-d]")].find((x) => !x.hidden)?.dataset.d : null;
  box.dataset.giorno = giorno ?? "";
  // Si apre sull'ora che conta: adesso (un'ora prima), se no le 18. Un filtro non sposta la vista.
  const sc = box.querySelector(".gg-scorri");
  if (!sc) return;
  const da = +sc.dataset.da, a = +sc.dataset.a, pista = sc.querySelector(".gg-riga .gg-pista");
  const stesso = prima && prima.g === giorno;
  if (stesso) sc.scrollTop = prima.y;
  const meta = stesso ? prima.t : sc.dataset.adesso ? +sc.dataset.adesso - 60 : 18 * 60;
  if (pista) sc.scrollLeft = Math.max(0, ((meta - da) / (a - da)) * pista.offsetWidth);
}

/* Il meteo sul titolo del giorno (scaricato da statico.py da Open-Meteo, non dal browser). */
function meteoGiorno(g) {
  const m = g.meteo;
  if (!m) return "";
  return `<span class="meteo" title="Meteo a Bergamo: ${esc(m.testo)}, ${m.min}–${m.max}°${m.pioggia ? `, pioggia ${m.pioggia}%` : ""}"><span aria-hidden="true">${esc(m.icona)}</span> ${m.max}°<span class="vh"> massima, ${esc(m.testo)}</span></span>`;
}
function avvisoPioggia(g) {
  const m = g.meteo;
  if (!m || (m.pioggia ?? 0) < 50 || !g.eventi.some((e) => ["sagra", "mercatino", "sport"].includes(e.categoria))) return "";
  return `<p class="nota meteo-nota">${esc(m.icona)} Pioggia probabile (${m.pioggia}%): per sagre, mercatini e sport all'aperto controlla con l'organizzatore.</p>`;
}

const zonaHtml = (z) => (z ? `<span class="zona" data-z="${esc(z)}">${esc(z)}</span>` : "");

/* Scorri: una scheda alla volta. A destra (o ★) salvi, a sinistra (o ✕) passi. */
function apriScorri() {
  const voci = [...document.querySelectorAll("#app section.giorno[data-d]:not([hidden]) ul.lista:not(.cine-lista) > li[data-i]:not([hidden])")]
    .map((li) => ({ r: STATO.righe[+li.dataset.i], k: li.dataset.k }));
  if (!voci.length) return avviso("Nessun evento da scorrere con questi filtri.");
  const dlg = document.createElement("dialog");
  dlg.className = "scorri-dlg";
  dlg.setAttribute("aria-label", "Scorri gli eventi");
  document.body.append(dlg);
  let i = 0, salvati = 0;
  const lento = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  function carta() {
    if (i >= voci.length) {
      dlg.innerHTML = `<div class="sc-fine"><h2>Finito</h2><p>${salvati ? `Hai salvato ${salvati} ${salvati === 1 ? "evento" : "eventi"}.` : "Non hai salvato niente, stavolta."}</p>
        <div class="azioni">${SALVATI.size ? '<button type="button" class="bott pieno" data-sc="salvati">Vedi i salvati</button>' : ""}
        <button type="button" class="bott" data-sc="chiudi">Chiudi</button></div></div>`;
      return;
    }
    const { r, k } = voci[i];
    const e = r.e, p = badgePrezzo(e.prezzo);
    const img = STATO.locandine?.[`${r.data}|${e.nome}`];
    const quando = `${r.data === STATO.oggi ? "Oggi" : nomeGiorno(r.data) + " " + giornoMese(r.data)}${e.ora ? " · " + e.ora : ""}`;
    dlg.innerHTML = `<div class="sc-testa"><span>${i + 1} / ${voci.length}</span><button type="button" class="chiudi-pannello" data-sc="chiudi" aria-label="Chiudi">×</button></div>
      <article class="sc-carta" tabindex="-1">
        ${img ? `<img src="${esc(img)}" alt="" class="sc-img">` : `<div class="sc-icona" aria-hidden="true">${esc(STATO.icone[e.categoria] ?? "✨")}</div>`}
        <div class="sc-testo"><small>${esc(quando)}</small><h2>${esc(e.nome)}</h2>
          <p>${esc(e.luogo ?? e.comune ?? "")} ${zonaHtml(e.zona)}</p><p class="${p.cls}">${esc(p.testo)}</p>
          ${e.pagina ? `<a class="link" href="${esc(e.pagina)}">Apri la pagina</a>` : ""}</div>
      </article>
      <div class="sc-azioni"><button type="button" class="bott sc-no" data-sc="no">✕ Passa</button>
        <button type="button" class="bott pieno sc-si" data-sc="si">${SALVATI.has(k) ? "★ Già salvato" : "★ Salva"}</button></div>
      <p class="sc-aiuto">Trascina a destra per salvare, a sinistra per passare (o usa le frecce).</p>`;
    trascina(dlg.querySelector(".sc-carta"));
  }
  function via(salva) {
    const el = dlg.querySelector(".sc-carta");
    if (salva && i < voci.length) {
      if (!SALVATI.has(voci[i].k)) { SALVATI.add(voci[i].k); salvati += 1; scriviSalvati(); }
    }
    i += 1;
    if (el && lento) {
      el.style.transition = "transform .22s ease-in, opacity .22s";
      el.style.transform = `translateX(${salva ? 120 : -120}%) rotate(${salva ? 12 : -12}deg)`;
      el.style.opacity = "0";
      setTimeout(carta, 200);
    } else carta();
  }
  function trascina(el) {
    if (!el) return;
    let x0 = null, dx = 0;
    el.addEventListener("pointerdown", (ev) => { if (ev.target.closest("a")) return; x0 = ev.clientX; dx = 0; el.setPointerCapture(ev.pointerId); el.style.transition = "none"; });
    el.addEventListener("pointermove", (ev) => {
      if (x0 == null) return;
      dx = ev.clientX - x0;
      el.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
      el.dataset.verso = dx > 40 ? "si" : dx < -40 ? "no" : "";
    });
    const fine = () => {
      if (x0 == null) return;
      x0 = null;
      if (Math.abs(dx) > 90) return via(dx > 0);
      el.style.transition = "transform .18s"; el.style.transform = ""; el.dataset.verso = "";
    };
    el.addEventListener("pointerup", fine);
    el.addEventListener("pointercancel", fine);
  }
  dlg.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-sc]")?.dataset.sc;
    if (a === "si") via(true);
    else if (a === "no") via(false);
    else if (a === "chiudi") dlg.close();
    else if (a === "salvati") { dlg.close(); STATO.f.salvati = true; applicaFiltri(); $("#app .filtri").scrollIntoView({ block: "start" }); }
  });
  dlg.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowRight") via(true);
    else if (ev.key === "ArrowLeft") via(false);
  });
  dlg.addEventListener("close", () => {
    dlg.remove();
    document.querySelectorAll("#app li[data-k]").forEach((li) => {
      const b = li.querySelector('[data-gesto="salva"]');
      const on = SALVATI.has(li.dataset.k);
      if (b) { b.setAttribute("aria-pressed", on); b.textContent = on ? "★ Salvato" : "☆ Salva"; }
    });
    applicaFiltri();
  });
  carta();
  dlg.showModal();
}

/* L'immagine dei salvati, 1080×1920 da mettere nelle storie: disegnata qui, nel telefono. */
async function immagineSalvati() {
  const voci = [...document.querySelectorAll("#app li[data-k]")]
    .filter((li) => SALVATI.has(li.dataset.k) && li.dataset.k.slice(0, 10) >= STATO.oggi)
    .map((li) => STATO.righe[+li.dataset.i])
    .sort((a, b) => a.data.localeCompare(b.data) || (minutiDi(a.e.ora) ?? 9999) - (minutiDi(b.e.ora) ?? 9999));
  if (!voci.length) return avviso("Salva prima qualche evento con la stella.");
  await Promise.all(["80px Anton", "700 40px Archivo", "400 30px Archivo"].map((f) => document.fonts.load(f).catch(() => null)));
  const W = 1080, H = 1920, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  const LIME = "#D8FA3C", HOT = "#FF2E93", FG = "#EFE9DE", MUT = "#8C877D", BG = "#141110";
  x.fillStyle = BG; x.fillRect(0, 0, W, H);
  // Il nostro segno: un cerchio lime in alto, come il punto del marchio.
  x.fillStyle = LIME; x.beginPath(); x.arc(96, 150, 18, 0, 7); x.fill();
  x.fillStyle = FG; x.font = "700 40px Archivo, sans-serif"; x.textBaseline = "middle"; x.fillText("Eventibergamo", 132, 152);
  const giorni = new Set(voci.map((v) => v.data));
  const weekend = [...giorni].every((d) => [5, 6, 0].includes(dataUTC(d).getUTCDay())) && giorni.size <= 3;
  x.textBaseline = "alphabetic";
  x.font = "170px Anton, Impact, sans-serif"; x.fillStyle = FG;
  x.fillText(weekend ? "IL MIO" : "LE MIE", 80, 410);
  x.fillStyle = LIME; x.fillText(weekend ? "WEEKEND" : "SERATE", 80, 580);
  const righe = voci.slice(0, 7);
  let y = 700;
  const capo = (testo, max, font) => {
    x.font = font;
    const parole = String(testo).split(" "), out = [];
    let r = "";
    for (const p of parole) { const t = r ? r + " " + p : p; if (x.measureText(t).width > max && r) { out.push(r); r = p; } else r = t; }
    out.push(r);
    if (out.length > 2) { out.length = 2; out[1] = out[1].replace(/\s*\S*$/, "") + "…"; }
    return out;
  };
  for (const { e, data } of righe) {
    const dd = dataUTC(data);
    x.fillStyle = HOT; x.font = "700 30px Archivo, sans-serif";
    x.fillText(`${nomeGiorno(data).slice(0, 3).toUpperCase()} ${dd.getUTCDate()} ${MESI_IT[dd.getUTCMonth()].slice(0, 3).toUpperCase()}${e.ora ? " · " + e.ora : ""}`, 80, y);
    y += 52;
    x.fillStyle = FG;
    for (const l of capo(e.nome, W - 160, "700 46px Archivo, sans-serif")) { x.fillText(l, 80, y); y += 54; }
    x.fillStyle = MUT; x.font = "400 30px Archivo, sans-serif";
    x.fillText(capo(e.luogo ?? e.comune ?? "", W - 160, "400 30px Archivo, sans-serif")[0], 80, y);
    y += 70;
    if (y > H - 300) break;
  }
  if (voci.length > righe.length) { x.fillStyle = MUT; x.font = "400 30px Archivo, sans-serif"; x.fillText(`+ altri ${voci.length - righe.length}`, 80, y); }
  x.fillStyle = LIME; x.fillRect(80, H - 230, W - 160, 4);
  x.fillStyle = FG; x.font = "92px Anton, Impact, sans-serif"; x.fillText("EVENTIBERGAMO.IT", 80, H - 110);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
  const file = new File([blob], "il-mio-weekend-eventibergamo.png", { type: "image/png" });
  const url = URL.createObjectURL(blob);
  const dlg = document.createElement("dialog");
  dlg.className = "pannello immagine-dlg";
  dlg.innerHTML = `<div class="pannello-testa"><h2>La tua immagine</h2><button type="button" class="chiudi-pannello" aria-label="Chiudi">×</button></div>
    <div class="pannello-corpo"><img src="${url}" alt="Anteprima dell'immagine con i tuoi eventi salvati">
    <p class="minuto">Fatta qui, sul tuo telefono: non passa da noi. Mettila nelle storie e tagga @eventibergamo.</p></div>
    <div class="pannello-piede">${navigator.canShare?.({ files: [file] }) ? '<button type="button" class="bott pieno" data-im="condividi">Condividi</button>' : ""}
    <a class="bott${navigator.canShare?.({ files: [file] }) ? "" : " pieno"}" href="${url}" download="il-mio-weekend-eventibergamo.png">Scarica</a></div>`;
  document.body.append(dlg);
  dlg.querySelector(".chiudi-pannello").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
  dlg.querySelector('[data-im="condividi"]')?.addEventListener("click", async () => {
    try { await navigator.share({ files: [file], title: "Il mio weekend", text: "eventibergamo.it" }); } catch { /* annullato */ }
  });
  dlg.addEventListener("close", () => { dlg.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
  dlg.showModal();
}

/* ------------------------------------------------------------------ avvio */

/* Pagina zona: la testata scritta da statico.py, da rimettere a ogni disegno, senza il selettore di lingua: quello
   lo sposta rimettiLingua(), e nella copia ne uscirebbero due. */
function testataPagina() {
  const t = $("#app > header")?.cloneNode(true);
  t?.querySelectorAll("nav.lingua").forEach((n) => n.remove());
  return t?.outerHTML ?? null;
}
function soloZona(dati, zona) {
  return { ...dati, sempre: [],
    giorni: (dati.giorni ?? []).map((g) => ({ ...g, eventi: g.eventi.filter((e) => e.zona === zona) })).filter((g) => g.eventi.length),
    cinema: (dati.cinema ?? []).map((c) => ({ ...c, film: (c.film ?? [])
      .map((f) => ({ ...f, sale: (f.sale ?? []).filter((v) => v.zona === zona) })).filter((f) => f.sale.length) }))
      .filter((c) => c.film.length) };
}

const LOCANDINE = fetch("/dati/locandine.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
fetch("/dati/corrente.json", { cache: "no-cache" })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
  .then(async (dati) => {
    const locandine = await LOCANDINE;
    const oggi = oggiRoma();
    // Pagina giorno: i filtri solo se la giornata è nella vetrina; se no resta l'HTML di statico.py.
    const giorno = $("#app")?.dataset.giorno || null;
    // Pagina di una zona (/zona/<slug>/): la stessa pagina della home, coi soli eventi e cinema di lì.
    const zona = $("#app")?.dataset.zonaPagina || null;
    if (zona) {
      dati = soloZona(dati, zona);
      if (!dati.giorni.some((g) => g.data >= oggi)) return;   // niente in programma: resta l'HTML di statico.py
    }
    if (giorno && !(dati.giorni ?? []).some((g) => g.data === giorno)) return;
    if (!giorno && !(dati.giorni ?? []).some((g) => g.data >= oggi)) return renderRiposo(dati);
    const quandoPagina = giorno || $("#app")?.dataset.quando || "tutto";
    const generi = {};
    (dati.cinema ?? []).forEach((c) => (c.generi ?? []).forEach((g) => { generi[g.chiave] = g; }));
    for (const k of [...SALVATI]) if (k.slice(0, 10) < oggi) SALVATI.delete(k);
    scriviSalvati();
    STATO = { dati, oggi, quandoPagina, f: filtriVuoti(quandoPagina), profilo: leggiProfilo(),
              icone: Object.fromEntries(dati.categorie.map((c) => [c.chiave, c.icona])), generi,
              righe: [], mappa: null, mappaAperta: false, locandine, giorno, zona,
              testa: giorno ? $("#app > header")?.outerHTML : zona ? testataPagina() : null,
              piede: giorno || zona ? [...document.querySelectorAll("#app > .zona-coda, #app > footer")].map((x) => x.outerHTML).join("") : null };
    // I filtri del profilo valgono all'arrivo, se l'indirizzo non ne dice altri.
    const daIndirizzo = leggiIndirizzo(STATO.f);
    if (zona) STATO.f.zona.clear();
    if (giorno) STATO.f.quando = giorno;        // sulla pagina giorno il giorno non si cambia
    if (!daIndirizzo && profiloAttivo()) applicaProfilo(STATO.f, profiloAttivo());
    const prima = daRimettere();
    if (prima) rimettiFiltri(prima);
    render();
    if (prima) rimettiPosizione(prima);
    if (!giorno && !zona && !prima && !tourVisto()) document.fonts.ready.then(() => requestAnimationFrame(avviaTour));
  })
  /* Se il JSON non arriva non si cancella niente: in pagina c'è già quello che ha
     scritto statico.py, ed è più utile di un cartello di scuse. */
  .catch(() => {
    if (!document.querySelector("#app header")) renderRiposo(null);
  })
  // Finché app.js non ha disegnato, la parte sotto la testata resta nascosta (stile.css, «disegnato»):
  // qui si scopre in ogni caso, anche se i dati non arrivano o la pagina resta quella di statico.py.
  .finally(() => $("#app")?.classList.add("disegnato"));
