/* La pagina di un singolo evento (/evento/…, la scrive statico.py): «Condividi»,
   «Calendario» e, se si arriva da una pagina del sito, «Torna alla lista». I dati dell'evento stanno nella pagina (#dati-evento). Niente esce dal browser. */
(() => {
  const el = document.getElementById("dati-evento");
  if (!el) return;
  const e = JSON.parse(el.textContent);
  const url = location.origin + e.pagina;

  // Il contatore delle azioni (window.conta, da statico.py): eventi GoatCounter senza cookie, col
  // nome dell'evento e del luogo dai dati della pagina. Mai la posizione di chi visita. Vedi /privacy/.
  // Nel percorso l'indirizzo fisso della pagina (/evento/<chiave>/), che il cruscotto ricollega a
  // nome, data e locale con dati/eventi.json.
  const chiave = (e.pagina.match(/\/evento\/([^/]+)/) || [])[1] || "senza-pagina";
  const conta = (azione) => {
    try { window.conta?.(`${azione}/${chiave}`, `${e.nome} · ${e.luogo ?? ""} · da pagina evento`); } catch { /* niente */ }
  };
  // (i click si contano in fondo, dopo la barra in basso che copia fonte e Portami lì)

  // L'ora di Bergamo in UTC, qualunque sia il fuso del telefono (stesso conto di app.js).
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

  function calendario() {
    const quando = [];
    if (e.ora) {
      const inizio = romaUTC(e.data, e.ora);
      let fine = e.ora_fine ? romaUTC(e.data, e.ora_fine) : new Date(+inizio + (e.categoria === "dj" ? 4 : 2) * 3600e3);
      if (fine <= inizio) fine = new Date(+fine + 24 * 3600e3);   // finisce dopo mezzanotte
      quando.push(`DTSTART:${icsData(inizio)}`, `DTEND:${icsData(fine)}`);
    } else {
      const dopo = new Date(`${e.data}T00:00:00Z`); dopo.setUTCDate(dopo.getUTCDate() + 1);
      quando.push(`DTSTART;VALUE=DATE:${e.data.replace(/-/g, "")}`,
                  `DTEND;VALUE=DATE:${dopo.toISOString().slice(0, 10).replace(/-/g, "")}`);
    }
    const righe = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//eventibergamo.it//IT", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT", `UID:${e.pagina.split("/")[2]}@eventibergamo.it`, `DTSTAMP:${icsData(new Date())}`,
      ...quando, `SUMMARY:${icsTesto(e.nome)}`, `LOCATION:${icsTesto(e.luogo)}`,
      `DESCRIPTION:${icsTesto(`${e.fonte ? "Fonte: " + e.fonte + "\n" : ""}Su Eventibergamo: ${url}`)}`,
      `URL:${url}`, "END:VEVENT", "END:VCALENDAR"];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([righe.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" }));
    a.download = `${e.pagina.split("/")[2]}.ics`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function condividi(b) {
    const link = `${url}?ref=condividi`;
    if (navigator.share) {
      try { await navigator.share({ title: e.nome, text: e.testo, url: link }); } catch { /* annullato */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${e.testo}\n${link}`);
      b.textContent = "Link copiato";
      setTimeout(() => { b.textContent = "Condividi"; }, 2000);
    } catch { prompt("Copia il link:", link); }
  }

  // «Torna alla lista» è il tasto indietro del browser: ridà la lista coi filtri e al punto di
  // prima (app.js). Serve anche all'app installata, dove il tasto può non esserci.
  const nav = document.querySelector("#app .tabs");
  if (nav && history.length > 1 && document.referrer.startsWith(location.origin + "/")) {
    const giorno = nav.querySelector("a.tab");
    giorno.textContent = giorno.textContent.replace("← ", "");
    const torna = document.createElement("a");
    torna.className = "tab torna";
    torna.href = document.referrer;
    torna.textContent = /^(\/en)?\/evento\//.test(new URL(document.referrer).pathname) ? "← Indietro" : "← Torna alla lista";
    torna.addEventListener("click", (ev) => { ev.preventDefault(); history.back(); });
    nav.prepend(torna);
  }

  // Lo stato dell'evento rispetto a adesso (16/12/2026): «tra 2 ore», «in corso», «domani», «tra 5 giorni».
  // Lo calcola il browser con l'ora di Bergamo; niente esce dalla pagina.
  const stato = document.getElementById("stato");
  if (stato) {
    const oggi = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
    const giorni = Math.round((Date.parse(e.data) - Date.parse(oggi)) / 864e5);
    let testo = "", acceso = false;
    if (giorni === 0) {
      testo = "Oggi";
      if (e.ora) {
        const inizio = romaUTC(e.data, e.ora);
        let fine = e.ora_fine ? romaUTC(e.data, e.ora_fine) : null;
        if (fine && fine <= inizio) fine = new Date(+fine + 864e5);
        const min = Math.round((inizio - Date.now()) / 6e4);
        if (min > 0) testo = min < 60 ? `Oggi, tra ${min} minuti` : `Oggi, tra ${Math.floor(min / 60)} h${min % 60 ? " " + (min % 60) + " min" : ""}`;
        else if (fine && Date.now() < fine) { testo = "In corso adesso"; acceso = true; }
        else if (!fine && min > -120) { testo = "È iniziato da poco"; acceso = true; }
        else testo = "Oggi, è già iniziato";
      }
      acceso ||= testo.startsWith("Oggi, tra");
    } else if (giorni === 1) testo = "Domani";
    else if (giorni > 1 && giorni < 60) testo = `Tra ${giorni} giorni`;
    if (testo) { stato.textContent = testo; stato.hidden = false; stato.classList.toggle("acceso", acceso || giorni === 0); }
  }

  // La barra in basso sul telefono: quando i bottoni grandi escono dallo schermo, fonte e Portami lì
  // restano a un pollice di distanza. Non c'è sopra la pagina finché si vedono quelli veri.
  const azioni = document.getElementById("azioni");
  const fonteBott = azioni?.querySelector("a.fonte"), portamiBott = azioni?.querySelector(".portami");
  if (azioni && (fonteBott || portamiBott) && "IntersectionObserver" in window) {
    const barra = document.createElement("div");
    barra.className = "barra-azioni";
    barra.setAttribute("aria-hidden", "true");
    for (const b of [fonteBott, portamiBott]) {
      if (!b) continue;
      const c = b.cloneNode(true);
      c.tabIndex = -1;
      if (c.classList.contains("fonte")) c.textContent = c.textContent.replace("Vai alla fonte", "Fonte");
      barra.append(c);
    }
    document.body.append(barra);
    new IntersectionObserver(([v]) => {
      const sotto = !v.isIntersecting && v.boundingClientRect.top < 0;
      barra.classList.toggle("su", sotto);
    }).observe(azioni);
  }
  document.querySelectorAll("a.fonte").forEach((a) => a.addEventListener("click", () => conta("fonte")));
  document.querySelectorAll(".portami").forEach((a) => a.addEventListener("click", () => conta("portami")));

  // «Portami lì»: su iPhone e iPad apre Apple Mappe, altrove Google Maps (app o sito). È un link:
  // finché non lo tocchi non parte niente.
  const portami = document.querySelector(".portami");
  const tuttiPortami = document.querySelectorAll(".portami");
  if (portami && /iphone|ipad|ipod/i.test(navigator.userAgent + (navigator.maxTouchPoints > 1 && /mac/i.test(navigator.platform) ? " ipad" : ""))) {
    tuttiPortami.forEach((p) => { p.href = "https://maps.apple.com/?daddr=" + encodeURIComponent(p.dataset.dest); });
  }

  for (const b of document.querySelectorAll("[data-azione]")) {
    b.hidden = false;
    b.addEventListener("click", () => {
      conta(b.dataset.azione);
      return b.dataset.azione === "condividi" ? condividi(b) : calendario();
    });
  }
})();
