"""Le pagine aggiunte il 10/12/2026 (idee 1–22 del report di quel giorno), separate da statico.py
perché quello è già lungo. Le chiama `statico.costruisci()`, che passa se stesso (`usa(S)`): le
funzioni di guscio (pagina, esc, marchio, piede…) sono le sue, così le pagine restano uguali alle altre.

    /gratis/ /bambini/ /concerti/ /aperitivi/   pagine di intento (solo eventi in arrivo)
    /serate-fisse/                              le serate che tornano ogni settimana, dall'archivio
    /artisti/ e /artista/<slug>/                dj e artisti nominati nei titoli (≥ 2 serate)
    /numeri/                                    Bergamo in numeri: quello che abbiamo pubblicato
    /calendari/ e /calendari/*.ics              calendari da abbonare (categoria, zona, locale)
    /locandine/                                 il muro delle locandine ufficiali
    /per-i-locali/ e /widget/<slug>/            il blocchetto da incollare sul sito del locale
    /segnala/                                   il form delle segnalazioni: profili IG e siti (Worker in ../segnala/, dal 18/12/2026)
    /en/                                        la versione inglese (interfaccia; titoli originali)

Regole di sempre: niente dati inventati (tutto viene dall'archivio), niente immagini dei concorrenti
(le locandine sono quelle di /dati/locandine.json, già filtrate da tools/locandine_sito.py), niente
servizi di terzi caricati nelle pagine.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

S = None            # il modulo statico, passato da costruisci()
ROMA = ZoneInfo("Europe/Rome")
CAL_PER_URL = {}    # "/categoria/dj/" → "/calendari/categoria-dj.ics": il bottone sulle pagine aggregate


def usa(modulo):
    global S
    S = modulo


def slug(t):
    s = unicodedata.normalize("NFKD", str(t or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:60]


def minuti(ora):
    """Minuti dall'inizio del giorno; prima delle 5 è la notte dopo (00:30 = 24:30)."""
    if not ora or not re.match(r"^\d{1,2}[:.]\d\d", ora):
        return None
    h, m = int(ora[:2].rstrip(":.")), int(ora[-2:])
    return h * 60 + m + (1440 if h < 5 else 0)


# ------------------------------------------------------------------ intento

INTENTI = [
    {"slug": "gratis", "h1": "Gratis", "em": "a Bergamo",
     "titolo": "Eventi gratis a Bergamo e provincia: cosa fare senza spendere | Eventibergamo",
     "descr": "Gli eventi a ingresso libero a Bergamo e provincia nei prossimi giorni: solo quelli che la fonte "
              "dice gratis. Dove il prezzo non è pubblicato non li mettiamo qui.",
     "ok": lambda e: (e.get("prezzo") or {}).get("tipo") == "gratis"},
    {"slug": "bambini", "h1": "Con i bambini", "em": "a Bergamo",
     "titolo": "Eventi per bambini e famiglie a Bergamo: i prossimi | Eventibergamo",
     "descr": "Spettacoli, laboratori, letture e feste per bambini e famiglie a Bergamo e provincia, "
              "con orario, luogo e prezzo dove le fonti lo dicono.",
     "ok": lambda e: e.get("categoria") in ("famiglia", "laboratorio") and not _adulti(e)
           or any(re.search(r"bambin|famigl|kids|bimb|per piccoli", k, re.I) for k in e.get("keyword") or [])},
    {"slug": "concerti", "h1": "Concerti", "em": "a Bergamo",
     "titolo": "Concerti a Bergamo e provincia: i prossimi live | Eventibergamo",
     "descr": "I prossimi concerti e live a Bergamo e provincia, dai club ai teatri alle piazze: chi suona, "
              "dove, a che ora e quanto costa.",
     "ok": lambda e: e.get("categoria") in ("live", "classica")},
    {"slug": "aperitivi", "h1": "Aperitivi", "em": "a Bergamo",
     "titolo": "Aperitivi a Bergamo: serate, dj set e musica all'ora dell'aperitivo | Eventibergamo",
     "descr": "Aperitivi con musica, dj set e serate nei locali di Bergamo e provincia: quelli che le fonti "
              "annunciano, con orario e luogo.",
     "ok": lambda e: e.get("categoria") == "aperitivo"
           or any(re.search(r"aperitiv|apericena|spritz", k, re.I) for k in e.get("keyword") or [])},
]


def _adulti(e):
    return bool(re.search(r"\b(18\+|vm ?18|adulti)\b", e.get("nome", ""), re.I))


def pagine_intento(radice, tutti, dati, base, oggi, ordina):
    urls = []
    for p in INTENTI:
        ev = ordina([e for e in tutti if p["ok"](e)])
        html = S.pagina_aggregata("intento", p["slug"], p["h1"], ev, dati, base, oggi, p["descr"],
                                  titolo=p["titolo"], em=p["em"], occhiello="Cosa fare",
                                  url=f"/{p['slug']}/", solo_futuri=True)
        S.scrivi(radice / p["slug"] / "index.html", html)
        urls.append((f"/{p['slug']}/", oggi, "daily", "0.8"))
    return urls


# ------------------------------------------------------------------ serate fisse

GIORNI_PLURALE = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabati", "domeniche"]
CAT_FISSE = {"dj", "live", "danza", "aperitivo", "torneo", "cena"}
NO_FISSE = {"mostra", "cinema", "visita", "mercatino", "sagra"}


def _nome_base(n):
    n = unicodedata.normalize("NFKD", n).encode("ascii", "ignore").decode().lower()
    n = re.sub(r"\b\d{1,2}[/.]\d{1,2}\b|\b\d{4}\b|\bvol\.? ?\d+|#\d+|\bed(izione)?\.? ?\d+", " ", n)
    return " ".join(re.sub(r"[^a-z ]+", " ", n).split())


def serate_fisse(tutti, oggi, etichette):
    """Ridà le serate che tornano: stesso posto, stesso giorno della settimana, almeno 3 volte in
    settimane diverse (per nome), o almeno 4 (per categoria: un locale che il sabato fa sempre dj
    set con nomi diversi). Una cosa aperta tutti i giorni (mostre, mercatini) non è una serata fissa.
    Vale solo se è successa nelle ultime 3 settimane o è in programma."""
    limite = (S.d(oggi) - timedelta(days=21)).isoformat()
    per_luogo = defaultdict(list)
    for e in tutti:
        if e.get("luogo") and e.get("luogo", "").casefold() != (e.get("comune") or "").casefold():
            per_luogo[e["luogo"]].append(e)
    voci, presi = [], set()

    def aggiungi(gruppo, titolo, tipo):
        date_ = sorted({e["_data"] for e in gruppo})
        settimane = {S.d(x).isocalendar()[:2] for x in date_}
        futuri = sorted((e for e in gruppo if e["_data"] >= oggi), key=lambda e: e["_data"])
        if date_[-1] < limite:
            return
        voci.append({"titolo": titolo, "tipo": tipo, "luogo": gruppo[0]["luogo"], "comune": gruppo[0].get("comune"),
                     "zona": gruppo[0].get("zona"), "wd": S.d(date_[0]).weekday(), "n": len(settimane),
                     "dal": date_[0], "ultimo": max(x for x in date_ if x <= oggi) if date_[0] <= oggi else None,
                     "prossimo": futuri[0] if futuri else None, "ora": Counter(e.get("ora") for e in gruppo if e.get("ora")).most_common(1),
                     "categoria": gruppo[0].get("categoria")})
        presi.update(id(e) for e in gruppo)

    for luogo, ev in per_luogo.items():
        # Serate: dalle 17 in poi (o senza ora), e niente mostre, film, visite, mercatini.
        ev = [e for e in ev if e.get("categoria") not in NO_FISSE
              and (not e.get("ora") or (minuti(e["ora"]) or 0) >= 17 * 60)]
        per_nome = defaultdict(list)
        for e in ev:
            per_nome[_nome_base(e["nome"])].append(e)
        for nb, gruppo in per_nome.items():
            if not nb or len(nb) < 4:
                continue
            wds = Counter(S.d(e["_data"]).weekday() for e in gruppo)
            if len(wds) >= 3:          # tutti i giorni: una mostra, un mercatino
                continue
            for wd, _ in wds.items():
                g = [e for e in gruppo if S.d(e["_data"]).weekday() == wd]
                if len({S.d(e["_data"]).isocalendar()[:2] for e in g}) >= 3:
                    nomi = Counter(e["nome"] for e in g)
                    aggiungi(g, nomi.most_common(1)[0][0], "nome")
        per_cat = defaultdict(list)
        for e in ev:
            if id(e) not in presi and e.get("categoria") in CAT_FISSE:
                per_cat[(S.d(e["_data"]).weekday(), e["categoria"])].append(e)
        for (wd, cat), g in per_cat.items():
            if len({S.d(e["_data"]).isocalendar()[:2] for e in g}) >= 4:
                aggiungi(g, etichette.get(cat, cat), "categoria")
    return sorted(voci, key=lambda v: (v["wd"], -v["n"], v["luogo"]))


def pagina_serate_fisse(voci, dati, icone, base, oggi):
    sezioni, chips = [], []
    for wd in range(7):
        del_giorno = [v for v in voci if v["wd"] == wd]
        if not del_giorno:
            continue
        nome_g = S.GIORNI_IT[wd]
        chips.append(f'<a class="chip" href="#wd-{wd}">{S.esc(nome_g.capitalize())}</a>')
        righe = []
        for v in del_giorno:
            luogo = S.luogo_html(v["luogo"])
            ora = f' · di solito alle {S.esc(v["ora"][0][0])}' if v["ora"] else ""
            if v["prossimo"]:
                p = v["prossimo"]
                dest = (f'/evento/{p["_pagina"]}/' if p.get("_pagina") else S.url_giorno(p["_data"]))
                quando = (f'<a class="prossima" href="{dest}">Prossima: {S.esc(S.data_breve(p["_data"]))} — '
                          f'{S.esc(p["nome"])}</a>')
            else:
                quando = f'<span class="prossima muta">Ultima vista: {S.esc(S.data_breve(v["ultimo"]))}</span>' if v["ultimo"] else ""
            righe.append(f'''<li class="fissa">
        <div class="corpo"><div class="nome"><i>{S.esc(icone.get(v["categoria"], "✨"))}</i>{S.esc(v["titolo"])}</div>
        <div class="dove">{luogo} {S.zona_html(v.get("zona"))}</div>
        <div class="fissa-meta">Trovata {v["n"]} {S.esc(GIORNI_PLURALE[wd])} dal {S.esc(S.data_corta(v["dal"]))}{ora}</div>
        {quando}</div></li>''')
        sezioni.append(f'<section class="giorno" id="wd-{wd}"><h2>Il {S.esc(nome_g)}</h2>'
                       f'<ul class="lista fisse">{"".join(righe)}</ul></section>')
    corpo = f'''  <main class="guscio" id="app">
    <header>
      {S.testata_su(dati)}
      <nav class="tabs" aria-label="Sezioni"><a class="tab" href="/stasera/">Stasera</a></nav>
      <div class="occhiello"><span>Ogni settimana</span></div>
      <h1>Serate<em>fisse</em></h1>
      <div class="pillola">{len(voci)} appuntamenti che tornano</div>
      <p class="sommario">Karaoke, quiz, dj set, jam e serate a tema che i locali di Bergamo e provincia ripetono
        lo stesso giorno della settimana. Le ricaviamo da tutto quello che abbiamo pubblicato: una serata entra
        se l'abbiamo trovata almeno tre settimane diverse, lo stesso giorno e nello stesso posto. È un'abitudine,
        non una promessa: prima di andare controlla la prossima data.</p>
      <div class="chips">{"".join(chips)}</div>
    </header>
    {"".join(sezioni) or '<p class="vuoto">Ancora niente: servono qualche settimana di eventi.</p>'}
    {S.piede_statico(dati)}
  </main>'''
    return S.pagina("Serate fisse a Bergamo: karaoke, quiz, dj set ogni settimana | Eventibergamo",
                    S.taglia(f"{len(voci)} serate che tornano ogni settimana a Bergamo e provincia: karaoke, quiz, "
                             "dj set, jam session. Giorno, locale e prossima data."),
                    base + "/serate-fisse/", corpo,
                    ld_json=S.ld(S.briciole(base, [("Eventibergamo", "/"), ("Serate fisse", "/serate-fisse/")])))


# ------------------------------------------------------------------ artisti

_PAT_ART = re.compile(r"(?:^|\b)(?:dj|con|feat\.?|ft\.?|w/)\s+((?:dj\s+)?[A-ZÀ-Ü0-9][\wÀ-ü'’&.\-]*"
                      r"(?:\s+(?:[A-ZÀ-Ü0-9&][\wÀ-ü'’.\-]*|de|di|da|the|of))*)")
_NO_ART = re.compile(r"\b(bergamo|run|orchestra|band|gruppo|coro|amici|ospiti|cena|menu|ingresso|live|serata|"
                     r"capodanno|natale|aperitivo|musica|party|lucia|spettacolo|babbo)\b", re.I)
MIN_ARTISTA = 2


def artisti(tutti):
    """{slug: {"nome", "eventi"}}: nomi dopo «dj», «con», «feat.» nei titoli, di almeno due parole
    (o «Dj Nome»), trovati in almeno MIN_ARTISTA serate. Il nome è quello scritto dalle fonti."""
    cand = Counter()
    grafie = defaultdict(Counter)
    for e in tutti:
        for m in _PAT_ART.finditer(e["nome"]):
            for p in re.split(r"\s+(?:e|&|\+|x)\s+|,\s*", m.group(1).strip(" -.&")):
                p = p.strip(" -.")
                parole = p.split()
                if not (2 <= len(parole) <= 4) or _NO_ART.search(p) or parole[-1].lower() in ("e", "di", "da", "de"):
                    continue
                k = p.casefold()
                cand[k] += 1
                grafie[k][p] += 1
    out = {}
    for k in cand:
        pat = re.compile(r"(?<![\w])" + re.escape(k) + r"(?![\w])", re.I)
        ev = [e for e in tutti if pat.search(e["nome"])]
        if len({(e["_data"], e.get("luogo")) for e in ev}) >= MIN_ARTISTA:
            nome = grafie[k].most_common(1)[0][0]
            out[slug(nome)] = {"nome": nome, "eventi": ev}
    return out


def pagine_artisti(radice, arts, dati, base, oggi, ordina):
    urls = []
    for s, a in sorted(arts.items()):
        ev = ordina(a["eventi"])
        luoghi = Counter(e.get("luogo") for e in ev if e.get("luogo")).most_common(2)
        dove = " e ".join(l for l, _ in luoghi)
        S.scrivi(radice / "artista" / s / "index.html",
                 S.pagina_aggregata("artista", s, a["nome"], ev, dati, base, oggi,
                                    f"Le date di {a['nome']} a Bergamo e provincia che abbiamo pubblicato"
                                    f"{', soprattutto a ' + dove if dove else ''}: prima le prossime, poi quelle passate. "
                                    "Il nome è come lo scrivono le fonti nel titolo della serata.",
                                    titolo=f"{a['nome']}: prossime date a Bergamo | Eventibergamo",
                                    em="a Bergamo", occhiello="Artista", url=f"/artista/{s}/"))
        urls.append((f"/artista/{s}/", oggi, "weekly", "0.5"))
    voci = "".join(
        f'<li><a href="/artista/{s}/">{S.esc(a["nome"])}</a> <small>{len(a["eventi"])} serate'
        f'{" · prossima " + S.esc(S.data_corta(min(e["_data"] for e in a["eventi"] if e["_data"] >= oggi))) if any(e["_data"] >= oggi for e in a["eventi"]) else ""}</small></li>'
        for s, a in sorted(arts.items(), key=lambda kv: kv[1]["nome"].casefold()))
    corpo = f'''  <main class="guscio" id="app">
    <header>
      {S.testata_su(dati)}
      <nav class="tabs" aria-label="Sezioni"><a class="tab" href="/discoteche/">Discoteche</a></nav>
      <div class="occhiello"><span>Chi suona</span></div>
      <h1>Dj e<em>artisti</em></h1>
      <div class="pillola">{len(arts)} nomi</div>
      <p class="sommario">Dj, cantanti e band che i titoli delle serate nominano almeno {MIN_ARTISTA} volte, ognuno con le sue date
        passate e future a Bergamo e provincia. I nomi sono quelli scritti dalle fonti.</p>
    </header>
    <section class="giorno"><ul class="locali-disco">{voci}</ul></section>
    {S.piede_statico(dati)}
  </main>'''
    S.scrivi(radice / "artisti" / "index.html",
             S.pagina("Dj e artisti a Bergamo: le loro prossime date | Eventibergamo",
                      "Dj, cantanti e band che suonano a Bergamo e provincia, ognuno con le sue date passate e future.",
                      base + "/artisti/", corpo,
                      ld_json=S.ld(S.briciole(base, [("Eventibergamo", "/"), ("Artisti", "/artisti/")]))))
    urls.append(("/artisti/", oggi, "weekly", "0.5"))
    return urls


# ------------------------------------------------------------------ numeri

def _barre(voci, titolo, nota=""):
    """Barre orizzontali, una serie sola: il numero scritto accanto, quindi la tabella è il grafico."""
    if not voci:
        return ""
    massimo = max(n for _, n, _ in voci) or 1
    righe = "".join(
        f'<li title="{S.esc(et)}: {n}"><span class="b-et">{link and f"<a href={chr(34)}{link}{chr(34)}>{S.esc(et)}</a>" or S.esc(et)}</span>'
        f'<span class="b-barra"><span style="width:{max(2, round(100 * n / massimo))}%"></span></span><b>{n}</b></li>'
        for et, n, link in voci)
    return (f'<section class="giorno numeri-blocco"><h2>{S.esc(titolo)}</h2>'
            f'{f"<p class=numeri-nota>{nota}</p>" if nota else ""}<ul class="barre">{righe}</ul></section>')


# ------------------------------------------------------------------ Bergamo in numeri
# Sei domande, sei forme (rifatta il 10/12/2026: prima erano sette volte le stesse barre).
#   ogni giorno quanti?            → calendario a riquadri (sequenziale, una tinta)
#   a che ora comincia la serata?  → mappa di calore giorno × ora
#   come cambia ogni categoria?    → piccoli multipli, una colonnina per settimana, ognuno con la sua scala
#   dove?                          → mappa a punti dei luoghi, area = numero di eventi
#   quanto costa?                  → una barra 100% (gratis / a pagamento / n.d.) + colonne di puntini per fascia di prezzo
#   chi ne fa di più?              → classifica a barre (l'unica)
# Tutto SVG o HTML scritto qui, nessuna libreria. Colori solo dal tema del sito (--acc, --hot, --mut), che cambiano
# da soli fra chiaro e scuro; la tinta sequenziale è --acc mescolato alla carta in 5 gradini. Ogni grafico ha i
# numeri al passaggio (data-tip, script in fondo alla pagina) e una tabella da aprire.

GRADINI = (0, 22, 42, 64, 84, 100)   # % di --acc nella carta: 0 = nessun evento


def _gradino(n, soglie):
    if not n:
        return 0
    for k, s in enumerate(soglie, 1):
        if n <= s:
            return k
    return len(soglie) + 1


def _soglie(valori, quante=4):
    v = sorted(x for x in valori if x)
    if not v:
        return [1] * quante
    return [v[min(len(v) - 1, int(len(v) * q / (quante + 1)))] for q in range(1, quante + 1)]


def _tabella(intest, righe):
    corpo = "".join("<tr>" + "".join(f"<td>{S.esc(str(c))}</td>" for c in r) + "</tr>" for r in righe)
    return (f'<details class="n-dati"><summary>Vedi i numeri in tabella</summary><div class="n-tab"><table><thead><tr>'
            + "".join(f"<th>{S.esc(h)}</th>" for h in intest) + f"</tr></thead><tbody>{corpo}</tbody></table></div></details>")


def _legenda_seq(soglie):
    pezzi = [f'<span><i style="--k:{GRADINI[0]}%"></i>0</span>']
    prima = 1
    for k, s in enumerate(soglie, 1):
        pezzi.append(f'<span><i style="--k:{GRADINI[k]}%"></i>{prima}{"–" + str(s) if s > prima else ""}</span>')
        prima = s + 1
    pezzi.append(f'<span><i style="--k:{GRADINI[-1]}%"></i>{prima}+</span>')
    return '<p class="n-leg">' + "".join(pezzi) + "</p>"


def _calendario(per_giorno, dal, al):
    """Un riquadro per giorno, settimane in colonna (lunedì in alto)."""
    d0 = S.d(dal) - timedelta(days=S.d(dal).weekday())
    d1 = S.d(al)
    soglie = _soglie(per_giorno.values())
    lato, passo, sx, sy = 14, 17, 34, 18
    celle, mesi, col, x = [], [], 0, d0
    mese_prec = None
    while x <= d1:
        iso = x.isoformat()
        c = (x - d0).days // 7
        r = x.weekday()
        if x.month != mese_prec and r == 0 or (mese_prec is None):
            mesi.append(f'<text x="{sx + c * passo}" y="11" class="n-t">{S.MESI_IT[x.month - 1][:3]}</text>')
            mese_prec = x.month
        if iso >= dal:
            n = per_giorno.get(iso, 0)
            k = _gradino(n, soglie)
            tip = f"{S.nome_giorno(iso).capitalize()} {x.day} {S.MESI_IT[x.month - 1]}: {n} eventi"
            celle.append(f'<a href="{S.url_giorno(iso)}" data-tip="{S.esc(tip)}"><rect x="{sx + c * passo}" y="{sy + r * passo}" '
                         f'width="{lato}" height="{lato}" rx="3" style="--k:{GRADINI[k]}%"/></a>')
        col = c
        x += timedelta(days=1)
    etich = "".join(f'<text x="0" y="{sy + r * passo + 11}" class="n-t">{g}</text>'
                    for r, g in ((0, "lun"), (2, "mer"), (4, "ven"), (6, "dom")))
    w = sx + (col + 1) * passo
    h = sy + 7 * passo
    return (f'<svg class="n-cal" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" '
            f'aria-label="Calendario degli eventi per giorno">{etich}{"".join(mesi)}{"".join(celle)}</svg>'), soglie


def _ore(passati):
    """Righe = giorni della settimana, colonne = ore d'inizio dalle 9 alle 2 di notte."""
    ore = list(range(9, 27))
    m = Counter()
    for e in passati:
        o = (e.get("ora") or "")[:2]
        if not o.isdigit():
            continue
        h = int(o) + (24 if int(o) < 5 else 0)
        if 9 <= h <= 26:
            m[(S.d(e["_data"]).weekday() + (-1 if h >= 24 else 0)) % 7, h] += 1
    soglie = _soglie(m.values())
    lw, cw, ch, sy = 34, 17, 17, 16
    celle = []
    for r in range(7):
        for c, h in enumerate(ore):
            n = m[(r, h)]
            k = _gradino(n, soglie)
            tip = f"{S.GIORNI_IT[r].capitalize()}, alle {h % 24:02d}: {n} eventi"
            celle.append(f'<rect x="{lw + c * cw}" y="{sy + r * ch}" width="{cw - 2}" height="{ch - 2}" rx="2" '
                         f'style="--k:{GRADINI[k]}%" data-tip="{S.esc(tip)}"/>')
    testa = "".join(f'<text x="{lw + c * cw + (cw - 2) / 2}" y="10" class="n-t" text-anchor="middle">{h % 24}</text>'
                    for c, h in enumerate(ore) if h % 3 == 0)
    righe = "".join(f'<text x="0" y="{sy + r * ch + 12}" class="n-t">{S.GIORNI_IT[r][:3]}</text>' for r in range(7))
    w, h = lw + len(ore) * cw, sy + 7 * ch
    picco = max(m.items(), key=lambda kv: kv[1]) if m else None
    tab = [(S.GIORNI_IT[r].capitalize(), *[m[(r, h)] for h in ore]) for r in range(7)]
    svg = (f'<svg class="n-ore" viewBox="0 0 {w} {h}" role="img" aria-label="Eventi per giorno della settimana e ora di inizio">'
           f'{testa}{righe}{"".join(celle)}</svg>')
    return svg, soglie, picco, ["Giorno"] + [f"{h % 24}" for h in ore], tab


def _multipli(passati, cat_tutte, dal, al):
    """Una schedina per categoria: colonnine settimanali, ciascuna con la sua scala."""
    lun0 = S.d(dal) - timedelta(days=S.d(dal).weekday())
    nsett = (S.d(al) - lun0).days // 7 + 1
    per = {}
    for e in passati:
        c = e.get("categoria")
        if c:
            per.setdefault(c, [0] * nsett)[(S.d(e["_data"]) - lun0).days // 7] += 1
    top = sorted(per, key=lambda c: -sum(per[c]))[:8]
    w, h = 160, 44
    bw = w / nsett
    carte, tab = [], []
    for c in top:
        v = per[c]
        mx = max(v) or 1
        ip = v.index(mx)
        col = "".join(
            f'<rect x="{i * bw + 0.6:.1f}" y="{h - max(1.5, h * n / mx):.1f}" width="{bw - 1.2:.1f}" height="{max(1.5, h * n / mx):.1f}" rx="1.5"'
            f'{" class=\"picco\"" if i == ip else ""} data-tip="{S.esc(f"settimana del {(lun0 + timedelta(weeks=i)).day} {S.MESI_IT[(lun0 + timedelta(weeks=i)).month - 1]}: {n}")}"/>'
            for i, n in enumerate(v))
        et = cat_tutte.get(c, {}).get("etichetta", c)
        ic = cat_tutte.get(c, {}).get("icona", "")
        link = f"/categoria/{c}/" if (S.QUI / "categoria" / c / "index.html").exists() else None
        nome = f'<a href="{link}">{S.esc(et)}</a>' if link else S.esc(et)
        carte.append(f'<div class="n-mini"><p><i>{S.esc(ic)}</i>{nome}</p><b>{sum(v)}</b>'
                     f'<svg viewBox="0 0 {w} {h}" preserveAspectRatio="none" role="img" aria-label="{S.esc(et)}: eventi per settimana">{col}</svg>'
                     f'<small>massimo {mx} a settimana</small></div>')
        tab.append((et, sum(v), mx))
    return '<div class="n-multi">' + "".join(carte) + "</div>", tab


def _mappa(passati):
    """I luoghi su un piano lat/lon (scala corretta col coseno): area del cerchio = eventi."""
    punti = {}
    for e in passati:
        ll = S.LUOGHI.get(S.chiave_luogo(e))
        if not ll or len(ll) < 2:
            continue
        lat, lon = float(ll[0]), float(ll[1])
        if not (45.3 < lat < 46.3 and 9.2 < lon < 10.5):
            continue
        k = (round(lat, 3), round(lon, 3))
        p = punti.setdefault(k, {"n": 0, "nome": (e.get("sede") or e.get("luogo") or "").split(",")[0].strip(), "comune": e.get("comune") or ""})
        p["n"] += 1
    if len(punti) < 5:
        return "", []
    lats = [k[0] for k in punti]
    lons = [k[1] for k in punti]
    la0, la1, lo0, lo1 = min(lats) - .03, max(lats) + .03, min(lons) - .04, max(lons) + .04
    cosl = math.cos(math.radians((la0 + la1) / 2))
    W = 640
    H = round(W * (la1 - la0) / ((lo1 - lo0) * cosl))
    X = lambda lo: (lo - lo0) / (lo1 - lo0) * W
    Y = lambda la: (la1 - la) / (la1 - la0) * H
    mx = max(p["n"] for p in punti.values())
    cerchi = []
    for (la, lo), p in sorted(punti.items(), key=lambda kv: -kv[1]["n"]):
        r = 2.5 + 16 * math.sqrt(p["n"] / mx)
        tip = f'{p["nome"]}{", " + p["comune"] if p["comune"] and p["comune"] != p["nome"] else ""}: {p["n"]} eventi'
        cerchi.append(f'<circle cx="{X(lo):.1f}" cy="{Y(la):.1f}" r="{r:.1f}" data-tip="{S.esc(tip)}"/>')
    # i comuni con più eventi, scritti sulla mappa
    per_comune = Counter()
    pos = {}
    for (la, lo), p in punti.items():
        per_comune[p["comune"]] += p["n"]
        pos.setdefault(p["comune"], []).append((la, lo, p["n"]))
    nomi = []
    for c, n in per_comune.most_common(9):
        if not c:
            continue
        pp = pos[c]
        tot = sum(x[2] for x in pp)
        la = sum(x[0] * x[2] for x in pp) / tot
        lo = sum(x[1] * x[2] for x in pp) / tot
        nomi.append(f'<text x="{X(lo) + 10:.1f}" y="{Y(la) - 10:.1f}" class="n-com">{S.esc(c)}</text>')
    svg = (f'<svg class="n-mappa" viewBox="0 0 {W} {H}" role="img" aria-label="Mappa dei luoghi degli eventi">'
           f'{"".join(reversed(cerchi))}{"".join(nomi)}</svg>')
    # la mappa vera (numeri.js): gli stessi punti in GeoJSON; l'SVG sopra resta per chi non ha JavaScript
    geo = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lo, la]},
         "properties": {"n": p["n"], "t": p["nome"] + (", " + p["comune"] if p["comune"] and p["comune"] != p["nome"] else "")}}
        for (la, lo), p in sorted(punti.items(), key=lambda kv: kv[1]["n"])]}
    svg += ('<div class="n-mappa-viva" id="n-mappa-viva" hidden role="region" aria-label="Mappa dei luoghi degli eventi"></div>'
            '<script type="application/json" id="n-punti">' + json.dumps(geo, ensure_ascii=False).replace("</", "<\\/") + "</script>")
    tab = [(c, n) for c, n in per_comune.most_common(15) if c]
    return svg, tab


def _prezzi(passati):
    tipi = Counter((e.get("prezzo") or {}).get("tipo") or "nd" for e in passati)
    tot = len(passati) or 1
    gratis, nd = tipi["gratis"], tipi["nd"]
    paga = tot - gratis - nd
    parti = [("gratis", "Gratis", gratis), ("paga", "A pagamento", paga), ("nd", "Prezzo non pubblicato", nd)]
    barra = "".join(f'<span class="n-p-{k}" style="flex:{n}" data-tip="{S.esc(f"{t}: {n} ({round(100 * n / tot)}%)")}">'
                    f'<b>{round(100 * n / tot)}%</b><small>{S.esc(t)}</small></span>' for k, t, n in parti if n)
    fasce = [(0, 5), (5, 10), (10, 15), (15, 20), (20, 30), (30, 50), (50, 10 ** 6)]
    valori = []
    for e in passati:
        pr = e.get("prezzo") or {}
        if pr.get("tipo") in ("fisso", "da") and pr.get("valore"):
            try:
                valori.append(float(pr["valore"]))
            except (TypeError, ValueError):
                pass
    conta = [sum(1 for v in valori if a < v <= b or (a == 0 and v == 0)) for a, b in fasce]
    et = [f"fino a {b} €" if a == 0 else (f"oltre {a} €" if b > 1000 else f"{a + 1}–{b} €") for a, b in fasce]
    colonne = "".join(
        f'<div class="n-col" data-tip="{S.esc(f"{e}: {n} eventi")}"><div class="n-pun">{"<i></i>" * n}</div><b>{n}</b><small>{S.esc(e)}</small></div>'
        for e, n in zip(et, conta))
    valori.sort()
    med = valori[len(valori) // 2] if valori else None
    return barra, colonne, med, list(zip(et, conta)), parti


def _classifica(top):
    mx = max((n for _, n, _ in top), default=1) or 1
    return '<ol class="n-class">' + "".join(
        f'<li data-tip="{S.esc(f"{et}: {n} eventi")}"><span class="n-pos">{i}</span>'
        f'<span class="n-nome">{f"<a href={chr(34)}{l}{chr(34)}>{S.esc(et)}</a>" if l else S.esc(et)}</span>'
        f'<span class="n-bar"><span style="width:{max(3, round(100 * n / mx))}%"></span></span><b>{n}</b></li>'
        for i, (et, n, l) in enumerate(top, 1)) + "</ol>"


SUGGERIMENTO = """<div class="n-tip" id="n-tip" role="status" hidden></div>
<script>/* i numeri al passaggio del mouse (o al tocco) sui grafici di /numeri/ */
(function(){var t=document.getElementById("n-tip");if(!t)return;var cur=null;
function su(el,x,y){t.textContent=el.getAttribute("data-tip");t.hidden=false;var r=t.getBoundingClientRect();
var L=Math.min(Math.max(8,x-r.width/2),innerWidth-r.width-8),T=y-r.height-14;if(T<8)T=y+18;t.style.left=L+"px";t.style.top=T+"px";}
function giu(){t.hidden=true;if(cur)cur.classList.remove("n-su");cur=null;}
document.addEventListener("pointermove",function(e){var el=e.target.closest&&e.target.closest("[data-tip]");
if(!el||!el.closest(".numeri")){if(e.pointerType==="mouse")giu();return;}
if(cur!==el){if(cur)cur.classList.remove("n-su");cur=el;el.classList.add("n-su");}su(el,e.clientX,e.clientY);});
document.addEventListener("pointerdown",function(e){var el=e.target.closest&&e.target.closest(".numeri [data-tip]");if(!el){giu();return;}
if(cur)cur.classList.remove("n-su");cur=el;el.classList.add("n-su");su(el,e.clientX,e.clientY);});
addEventListener("scroll",giu,{passive:true});})();</script>"""


def pagina_numeri(tutti, giorni, dati, cat_tutte, base, oggi):
    passati = [e for e in tutti if e["_data"] <= oggi]
    dal = giorni[0]["data"] if giorni else oggi
    per_giorno = Counter(e["_data"] for e in passati)
    locali = Counter()
    for e in passati:
        l = (e.get("luogo") or "").strip()
        if l and l.casefold() != (e.get("comune") or "").casefold():
            locali[S.LOCALI.get(l) or l] += 1
    nomi_pag = {v: k for k, v in S.PAGINE_LOCALI.items()}
    top_locali = [(nomi_pag.get(k, k), n, f"/locale/{k}/" if k in nomi_pag else None) for k, n in locali.most_common(12)]
    n_comuni = len({e.get("comune") for e in passati if e.get("comune")})
    giorno_top = max(per_giorno.items(), key=lambda kv: kv[1]) if per_giorno else (oggi, 0)
    wd = Counter(S.d(e["_data"]).weekday() for e in passati)
    n_sett = Counter(S.d(g).weekday() for g in per_giorno)
    media_wd = {i: wd[i] / (n_sett[i] or 1) for i in range(7)}
    wd_top = max(media_wd, key=media_wd.get)

    cal, soglie_cal = _calendario(per_giorno, dal, oggi)
    ore_svg, soglie_ore, picco, ore_int, ore_tab = _ore(passati)
    multi, multi_tab = _multipli(passati, cat_tutte, dal, oggi)
    mappa, mappa_tab = _mappa(passati)
    barra, colonne, med, prezzi_tab, parti = _prezzi(passati)
    tot = len(passati) or 1

    tessere = "".join(f'<div class="cifra"><b>{v}</b><span>{S.esc(t)}</span></div>' for v, t in (
        (f"{len(passati):,}".replace(",", "."), "eventi pubblicati"),
        (n_comuni, "comuni"),
        (f"{len(locali):,}".replace(",", "."), "locali e luoghi"),
        (round(len(passati) / max(1, len(per_giorno))), "eventi al giorno, in media"),
        (f"{round(100 * parti[0][2] / tot)}%", "a ingresso gratis")))
    g_top = f"{S.nome_giorno(giorno_top[0])} {S.d(giorno_top[0]).day} {S.MESI_IT[S.d(giorno_top[0]).month - 1]}"
    picco_txt = (f"Il momento più pieno è il {S.GIORNI_IT[picco[0][0]]} alle {picco[0][1] % 24}: {picco[1]} eventi cominciati a quell'ora."
                 if picco else "")
    corpo = f'''  <main class="guscio numeri" id="app">
    <header>
      {S.testata_su(dati)}
      <nav class="tabs" aria-label="Sezioni"><a class="tab" href="/archivio/">Archivio</a></nav>
      <div class="occhiello"><span>Dati aperti</span></div>
      <h1>Bergamo<em>in numeri</em></h1>
      <p class="sommario">Cosa succede a Bergamo e provincia, contato su tutti gli eventi che abbiamo pubblicato dal
        {S.esc(S.data_lunga(dal))} a oggi ({S.esc(S.data_lunga(oggi))}). Sono gli eventi che le fonti annunciano e che
        abbiamo trovato noi: non è un censimento. Se li citi, scrivi «fonte: eventibergamo.it».</p>
      <div class="cifre">{tessere}</div>
    </header>

    <section class="numeri-blocco">
      <h2>Ogni giorno, quanti eventi</h2>
      <p class="numeri-nota">Un quadratino per giorno, più è acceso più eventi. Il giorno più pieno: {S.esc(g_top)}, con {giorno_top[1]}.
        In media il giorno più ricco è il {S.esc(S.GIORNI_IT[wd_top])} ({round(media_wd[wd_top])} eventi). Tocca un giorno per aprirlo.</p>
      <div class="n-scorri">{cal}</div>
      {_legenda_seq(soglie_cal)}
      {_tabella(["Giorno", "Eventi in media"], [(S.GIORNI_IT[i].capitalize(), round(media_wd[i], 1)) for i in range(7)])}
    </section>

    <section class="numeri-blocco">
      <h2>A che ora comincia</h2>
      <p class="numeri-nota">Giorni della settimana per ora d'inizio (dalle 9 alle 2 di notte; dopo mezzanotte conta la sera prima).
        {S.esc(picco_txt)}</p>
      <div class="n-scorri">{ore_svg}</div>
      {_legenda_seq(soglie_ore)}
      {_tabella(ore_int, ore_tab)}
    </section>

    <section class="numeri-blocco">
      <h2>Categoria per categoria, settimana per settimana</h2>
      <p class="numeri-nota">Le otto categorie più presenti. Ogni colonnina è una settimana; ognuna ha la sua scala, per vedere
        quando cresce e quando cala, e in evidenza la settimana più piena.</p>
      {multi}
      {_tabella(["Categoria", "Eventi", "Settimana più piena"], multi_tab)}
    </section>

    {f'''<section class="numeri-blocco">
      <h2>Dove</h2>
      <p class="numeri-nota">Ogni cerchio è un luogo, più è grande più eventi ci abbiamo pubblicato. Scritti i comuni più attivi.</p>
      <div class="n-mappa-box">{mappa}</div>
      {_tabella(["Comune", "Eventi"], mappa_tab)}
    </section>''' if mappa else ""}

    <section class="numeri-blocco">
      <h2>Quanto costa</h2>
      <div class="n-barra">{barra}</div>
      <p class="numeri-nota">Quando il prezzo c'è, a quanto è (il prezzo intero o il «da»){f": la metà degli eventi costa fino a {med:g} €".replace(".", ",") if med else ""}.
        Un pallino è un evento.</p>
      <div class="n-colonne">{colonne}</div>
      {_tabella(["Fascia", "Eventi"], prezzi_tab)}
    </section>

    <section class="numeri-blocco">
      <h2>I locali con più eventi</h2>
      {_classifica(top_locali)}
    </section>

    <p class="minuto">Aggiornato a ogni giro del sito.</p>
    {S.piede_statico(dati)}
  </main>'''
    data_ld = {"@context": "https://schema.org", "@type": "Dataset",
               "name": "Eventi a Bergamo e provincia pubblicati da Eventibergamo",
               "description": f"{len(passati)} eventi a Bergamo e provincia dal {dal} al {oggi}: data, ora, luogo, comune, zona, categoria, prezzo, fonte.",
               "url": base + "/numeri/", "spatialCoverage": "Provincia di Bergamo", "temporalCoverage": f"{dal}/{oggi}",
               "isAccessibleForFree": True}
    return S.pagina("Bergamo in numeri: quando, dove e quanto costano gli eventi | Eventibergamo",
                    S.taglia(f"{len(passati)} eventi a Bergamo e provincia dal {S.data_corta(dal)}: giorno per giorno, a che ora "
                             "cominciano, le categorie, la mappa dei locali, quanti sono gratis."),
                    base + "/numeri/", corpo, coda=SUGGERIMENTO + f'\n<script src="/numeri.js?v={S._impronta("numeri.js")}"></script>',
                    ld_json=S.ld(data_ld, S.briciole(base, [("Eventibergamo", "/"), ("Bergamo in numeri", "/numeri/")])))


# ------------------------------------------------------------------ calendari .ics

def _ics_testo(t):
    return re.sub(r"([\\;,])", r"\\\1", str(t or "")).replace("\n", "\\n")


def _piega(riga):
    b = riga.encode("utf-8")
    if len(b) <= 74:
        return riga
    pezzi, cur = [], b""
    for ch in riga:
        c = ch.encode("utf-8")
        if len(cur) + len(c) > (74 if not pezzi else 73):
            pezzi.append(cur.decode("utf-8"))
            cur = b""
        cur += c
    pezzi.append(cur.decode("utf-8"))
    return "\r\n ".join(pezzi)


def _utc(data, ora):
    x = datetime.fromisoformat(f"{data}T{ora[:2]}:{ora[-2:]}").replace(tzinfo=ROMA)
    if int(ora[:2]) < 5:
        x += timedelta(days=1)
    return x.astimezone(ZoneInfo("UTC"))


def file_ics(nome, eventi, base):
    righe = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//eventibergamo.it//calendari//IT", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", f"X-WR-CALNAME:{_ics_testo(nome)}", "X-WR-TIMEZONE:Europe/Rome",
             "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"]
    fmt = lambda x: x.strftime("%Y%m%dT%H%M%SZ")
    for e in eventi:
        data = e["_data"]
        url = base + (f'/evento/{e["_pagina"]}/' if e.get("_pagina") else S.url_giorno(data))
        uid = (e.get("_pagina") or f'{data}-{slug(e["nome"])[:40]}') + "@eventibergamo.it"
        stamp = (e.get("_visto") or data).replace("-", "").replace(":", "")
        stamp = (stamp + "T000000")[:15] if "T" not in stamp else (stamp + "00")[:15]
        righe += ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{stamp}Z"]
        if e.get("ora") and re.match(r"^\d\d:\d\d$", e["ora"]):
            inizio = _utc(data, e["ora"])
            if e.get("ora_fine") and re.match(r"^\d\d:\d\d$", e["ora_fine"]):
                fine = datetime.fromisoformat(f"{data}T{e['ora_fine']}").replace(tzinfo=ROMA).astimezone(ZoneInfo("UTC"))
                while fine <= inizio:
                    fine += timedelta(days=1)
            else:
                fine = inizio + timedelta(hours=4 if e.get("categoria") == "dj" else 2)
            righe += [f"DTSTART:{fmt(inizio)}", f"DTEND:{fmt(fine)}"]
        else:
            dopo = (S.d(data) + timedelta(days=1)).isoformat()
            righe += [f"DTSTART;VALUE=DATE:{data.replace('-', '')}", f"DTEND;VALUE=DATE:{dopo.replace('-', '')}"]
        prezzo = S.prezzo_a_parole(e.get("prezzo"))
        righe += [f"SUMMARY:{_ics_testo(e['nome'])}", f"LOCATION:{_ics_testo(e.get('luogo') or e.get('comune'))}",
                  f"DESCRIPTION:{_ics_testo(prezzo + '. Orari e fonte: ' + url)}", f"URL:{url}", "END:VEVENT"]
    righe.append("END:VCALENDAR")
    return "\r\n".join(_piega(r) for r in righe) + "\r\n"


def calendari(radice, tutti, dati, base, oggi, cat_ok, zone_ok, per_locale, etichette):
    """Un .ics per categoria, zona, locale con pagina, più dj set e gratis. Dentro: gli eventi da 30
    giorni fa in avanti. Il calendario del telefono li riscarica da solo (ogni 12 ore circa)."""
    da = (S.d(oggi) - timedelta(days=30)).isoformat()
    vivi = lambda ev: sorted((e for e in ev if e["_data"] >= da), key=lambda e: (e["_data"], e.get("ora") or ""))
    gruppi = [("Cosa", "gratis", "Eventi gratis", [e for e in tutti if (e.get("prezzo") or {}).get("tipo") == "gratis"], "/gratis/")]
    gruppi += [("Categoria", f"categoria-{c}", et, ev, f"/categoria/{c}/") for c, et, ev in cat_ok]
    gruppi += [("Zona", f"zona-{s}", f"Eventi {S.zone_mod.EM[z]}", ev, f"/zona/{s}/") for s, z, ev in zone_ok]
    gruppi += [("Locale", f"locale-{s}", l, per_locale[l], f"/locale/{s}/") for l, s in S.PAGINE_LOCALI.items()]
    cartella = radice / "calendari"
    cartella.mkdir(exist_ok=True)
    tenuti = set()
    blocchi = defaultdict(list)
    CAL_PER_URL.clear()
    host = base.split("://", 1)[-1]
    for tipo, nome_f, titolo, ev, pagina_url in gruppi:
        ev = vivi(ev)
        if not ev:
            continue
        f = f"{nome_f}.ics"
        tenuti.add(f)
        S.scrivi(cartella / f, file_ics(f"{titolo} · Eventibergamo", ev, base))
        CAL_PER_URL[pagina_url] = f"/calendari/#{nome_f}"
        webcal = f"webcal://{host}/calendari/{f}"
        google = "https://calendar.google.com/calendar/render?cid=" + webcal.replace(":", "%3A").replace("/", "%2F")
        prossimi = sum(1 for e in ev if e["_data"] >= oggi)
        blocchi[tipo].append(
            f'''<li id="{nome_f}"><div class="cal-nome"><b>{S.esc(titolo)}</b><small>{prossimi} in arrivo · <a href="{pagina_url}">la pagina</a></small></div>
          <div class="cal-azioni"><a class="bott" href="{webcal}">iPhone, Mac, Outlook</a><a class="bott" href="{google}" rel="noopener nofollow">Google Calendar</a>
          <button type="button" class="bott" data-copia="{base}/calendari/{f}">Copia link</button></div></li>''')
    # Chi si era abbonato alle zone di prima (fino al 2/1/2027) continua a riceverle: stesso file, comuni delle nuove.
    for prima, nuove in S.zone_mod.VECCHIE.items():
        f = f"zona-{prima.lower()}.ics"
        tenuti.add(f)
        S.scrivi(cartella / f, file_ics(f"Eventi: {' e '.join(nuove)} · Eventibergamo",
                                        vivi([e for _, z, ev in zone_ok if z in nuove for e in ev]), base))
    for vecchio in cartella.glob("*.ics"):
        if vecchio.name not in tenuti:
            vecchio.unlink()
    sezioni = "".join(f'<section class="giorno"><h2>{S.esc(t)}</h2><ul class="calendari">{"".join(v)}</ul></section>'
                      for t, v in (("Le più cercate", blocchi["Cosa"]), ("Per categoria", blocchi["Categoria"]),
                                   ("Per zona", blocchi["Zona"]), ("Per locale", blocchi["Locale"])) if v)
    copia = '''<script>document.addEventListener("click",function(e){var b=e.target.closest("[data-copia]");if(!b)return;
navigator.clipboard&&navigator.clipboard.writeText(b.dataset.copia).then(function(){var t=b.textContent;b.textContent="Copiato";setTimeout(function(){b.textContent=t},1800)});});</script>'''
    corpo = f'''  <main class="guscio" id="app">
    <header>
      {S.testata_su(dati)}
            <div class="occhiello"><span>Nel tuo calendario</span></div>
      <h1>Calendari<em>da abbonare</em></h1>
      <p class="sommario">Scegli cosa ti interessa, aggiungilo una volta al calendario del telefono e le date nuove
        arrivano da sole: tutti i dj set del tuo locale, i concerti, gli eventi gratis, la tua zona. Il calendario
        riscarica il file ogni qualche ora (Google anche una volta al giorno). Per toglierlo basta eliminare il
        calendario dal telefono. Niente account, niente email: è un file pubblico, uguale per tutti.</p>
    </header>
    {sezioni}
    {S.piede_statico(dati)}
  </main>'''
    S.scrivi(cartella / "index.html",
             S.pagina("Calendari degli eventi di Bergamo da aggiungere al telefono | Eventibergamo",
                      "Aggiungi al calendario del telefono gli eventi di Bergamo che ti interessano: per locale, "
                      "categoria o zona, si aggiornano da soli.", base + "/calendari/", corpo, coda=copia,
                      ld_json=S.ld(S.briciole(base, [("Eventibergamo", "/"), ("Calendari", "/calendari/")]))))
    return [("/calendari/", oggi, "weekly", "0.5")], len(tenuti)


# ------------------------------------------------------------------ locandine

def pagina_locandine(giorni, locandine, dati, base, oggi):
    sezioni, n = [], 0
    viste = set()
    for g in giorni:
        if g["data"] < oggi:
            continue
        carte = []
        for e in S.ordina_giorno(S.tutti_del_giorno(g)):
            src = locandine.get(f'{g["data"]}|{e["nome"]}')
            if not src or src in viste:
                continue
            viste.add(src)
            dest = f'/evento/{e["_pagina"]}/' if e.get("_pagina") else S.url_giorno(g["data"])
            testo, _ = S.badge_prezzo(e.get("prezzo"))
            carte.append(f'''<a class="vcarta" href="{dest}"><div class="vimg"><img src="{S.esc(src)}" alt="Locandina: {S.esc(e["nome"])}" loading="lazy" decoding="async">{
                f'<span class="vprezzo">{S.esc(testo)}</span>' if testo != "n.d." else ""}</div>
        <div class="vtesto"><small>{S.esc(e.get("ora") or "")}{" · " if e.get("ora") else ""}{S.esc(e.get("comune") or "")}</small><b>{S.esc(e["nome"])}</b></div></a>''')
        if carte:
            n += len(carte)
            sezioni.append(f'<section class="giorno" data-d="{g["data"]}"><h2><a href="{S.url_giorno(g["data"])}">'
                           f'{S.esc(S.data_lunga(g["data"]))}</a></h2><div class="muro">{"".join(carte)}</div></section>')
    nascondi = ('<script>(function(){var o=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());'
                'document.querySelectorAll("section[data-d]").forEach(function(s){if(s.dataset.d<o)s.hidden=true;});})();</script>')
    corpo = f'''  <main class="guscio" id="app">
    <header>
      {S.testata_su(dati)}
      <nav class="tabs" aria-label="Sezioni"><a class="tab" href="/discoteche/">Discoteche</a></nav>
      <div class="occhiello"><span>Da sfogliare</span></div>
      <h1>Le<em>locandine</em></h1>
      <div class="pillola">{n} serate</div>
      <p class="sommario">Le locandine ufficiali dei prossimi eventi, giorno per giorno: solo quelle pubblicate dal
        locale o dall'organizzatore. Tocca una locandina per orario, prezzo e fonte.</p>
    </header>
    {"".join(sezioni) or '<p class="vuoto">Per i prossimi giorni non abbiamo locandine.</p>'}
    {S.piede_statico(dati)}
  </main>'''
    return S.pagina("Locandine degli eventi a Bergamo: le prossime serate | Eventibergamo",
                    "Sfoglia le locandine ufficiali delle prossime serate a Bergamo e provincia: dj set, concerti, feste.",
                    base + "/locandine/", corpo, coda=nascondi,
                    ld_json=S.ld(S.briciole(base, [("Eventibergamo", "/"), ("Locandine", "/locandine/")])))


# ------------------------------------------------------------------ widget per i locali

WIDGET_CSS = """*{box-sizing:border-box;margin:0;padding:0}
body{font:15px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#fff;color:#141110;padding:12px}
@media (prefers-color-scheme:dark){body:not(.chiaro){background:#141110;color:#EFE9DE}body:not(.chiaro) .w-e{border-color:#2B2723}body:not(.chiaro) .w-p{color:#8C877D}body:not(.chiaro) a{color:#D8FA3C}}
body.scuro{background:#141110;color:#EFE9DE}body.scuro .w-e{border-color:#2B2723}body.scuro .w-p{color:#8C877D}body.scuro a{color:#D8FA3C}
h1{font-size:13px;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px}
ul{list-style:none}.w-e{display:grid;grid-template-columns:62px 1fr;gap:10px;padding:9px 0;border-top:1px solid #E5DCCB}
.w-d{font-weight:700;font-size:13px;line-height:1.2}.w-d small{display:block;font-weight:400}
a{color:#C8202B;text-decoration:none;font-weight:700}a:hover{text-decoration:underline}
.w-p{font-size:13px;color:#7A7268}.w-piede{margin-top:10px;font-size:12px}"""


def pagine_widget(radice, per_locale, dati, base, oggi):
    urls = []
    nascondi = ('<script>(function(){var u=new URLSearchParams(location.search).get("tema");'
                'if(u==="chiaro"||u==="scuro")document.body.classList.add(u);'
                'var o=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date()),n=0;'
                'document.querySelectorAll("li[data-d]").forEach(function(l){var v=l.dataset.d>=o&&n<6;l.hidden=!v;if(v)n++;});'
                'if(!n)document.getElementById("vuoto").hidden=false;})();</script>')
    elenco = []
    for l, s in sorted(S.PAGINE_LOCALI.items(), key=lambda kv: kv[0].casefold()):
        ev = sorted((e for e in per_locale[l] if e["_data"] >= oggi), key=lambda e: (e["_data"], e.get("ora") or ""))[:12]
        righe = "".join(
            f'''<li class="w-e" data-d="{e["_data"]}"><div class="w-d">{S.esc(S.nome_giorno(e["_data"])[:3].capitalize())} {S.d(e["_data"]).day}/{S.d(e["_data"]).month}<small>{S.esc(e.get("ora") or "")}</small></div>
<div><a href="{base}{f'/evento/{e["_pagina"]}/' if e.get("_pagina") else S.url_giorno(e["_data"])}">{S.esc(e["nome"])}</a><div class="w-p">{S.esc(S.prezzo_a_parole(e.get("prezzo")))}</div></div></li>'''
            for e in ev)
        nome = l.rpartition(", ")[0] or l
        html = f'''<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prossimi eventi — {S.esc(nome)}</title><meta name="robots" content="noindex">
<base target="_blank"><style>{WIDGET_CSS}</style></head><body>
<h1>Prossimi eventi</h1><ul>{righe}</ul><p class="w-p" id="vuoto" hidden>Nessun evento in programma per ora.</p>
<p class="w-piede"><a href="{base}/locale/{s}/" rel="noopener">Tutte le date su Eventibergamo ↗</a></p>
{nascondi}</body></html>
'''
        S.scrivi(radice / "widget" / s / "index.html", html)
        elenco.append((s, l))
    opzioni = "".join(f'<option value="{s}">{S.esc(l)}</option>' for s, l in elenco)
    script = f'''<script>(function(){{var sel=document.getElementById("w-locale"),tema=document.getElementById("w-tema"),
cod=document.getElementById("w-codice"),anteprima=document.getElementById("w-anteprima");
function aggiorna(){{var src="{base}/widget/"+sel.value+"/"+(tema.value?"?tema="+tema.value:"");
cod.value='<iframe src="'+src+'" title="Prossimi eventi" width="100%" height="420" style="border:0;max-width:480px" loading="lazy"></iframe>';
anteprima.src="/widget/"+sel.value+"/"+(tema.value?"?tema="+tema.value:"");}}
sel.addEventListener("change",aggiorna);tema.addEventListener("change",aggiorna);aggiorna();
document.getElementById("w-copia").addEventListener("click",function(){{cod.select();navigator.clipboard&&navigator.clipboard.writeText(cod.value);this.textContent="Copiato";}});}})();</script>'''
    corpo = f'''  <main class="guscio testo-lungo" id="app">
    <header>
      {S.testata_su(dati)}
      <div class="occhiello"><span>Per locali e organizzatori</span></div>
      <h1>I tuoi eventi<em>sul tuo sito</em></h1>
      <p class="sommario">Hai un locale con una pagina su Eventibergamo? Incolla questo blocchetto nel tuo sito e
        mostrerà da solo le tue prossime serate, aggiornate ogni giorno. Gratis, senza account, senza cookie e senza
        pubblicità: dentro non c'è nessun contatore.</p>
    </header>
    <section class="widget-fai">
      <label for="w-locale"><b>Il tuo locale</b></label>
      <select id="w-locale">{opzioni}</select>
      <label for="w-tema"><b>Colori</b></label>
      <select id="w-tema"><option value="">Come il dispositivo di chi guarda</option><option value="chiaro">Sempre chiaro</option><option value="scuro">Sempre scuro</option></select>
      <label for="w-codice"><b>Il codice da incollare</b></label>
      <textarea id="w-codice" rows="4" readonly></textarea>
      <p><button type="button" class="bott pieno" id="w-copia">Copia il codice</button></p>
      <h2>Anteprima</h2>
      <iframe id="w-anteprima" title="Anteprima del widget" width="100%" height="420" style="border:0;max-width:480px;background:var(--carta);border-radius:14px"></iframe>
    </section>
    <section>
      <h2>Il tuo locale non c'è?</h2>
      <p>Una pagina ce l'hanno i locali con almeno {S.MIN_LOCALE} eventi pubblicati. Se le tue serate mancano o hanno un
        errore, scrivici: le aggiungiamo dalle tue fonti (sito, Instagram).</p>
      <h2>Privacy</h2>
      <p>Il blocchetto è una pagina di eventibergamo.it dentro il tuo sito: non scrive cookie e non conta le visite.
        Come ogni pagina, la serve GitHub Pages, che vede l'indirizzo IP di chi la carica (vedi la nostra
        <a href="/privacy/">informativa</a>). Se il tuo sito chiede il consenso per i contenuti di terzi, trattalo
        come un contenuto incorporato.</p>
    </section>
    {S.piede_statico(dati)}
  </main>'''
    S.scrivi(radice / "per-i-locali" / "index.html",
             S.pagina("Widget eventi per locali: le tue serate sul tuo sito | Eventibergamo",
                      "Un blocchetto gratuito da incollare sul sito del tuo locale: mostra le prossime serate, "
                      "aggiornate ogni giorno, senza cookie.", base + "/per-i-locali/", corpo, coda=script))
    urls.append(("/per-i-locali/", oggi, "monthly", "0.3"))
    return urls, len(elenco)


# ------------------------------------------------------------------ segnala
#
# /segnala/ (dal 18/12/2026, Ale): chi vuole ci segnala una fonte, cioè un profilo Instagram o un sito che pubblica
# eventi della provincia. Niente eventi singoli (Ale, 18/12/2026: la gente non guarda se l'evento c'è già, solo rumore).
# Il form manda al Worker Cloudflare in ../segnala/ (Turnstile, limiti, validazione: lì le regole vere; qui solo
# l'aiuto a compilare). La ricorrente `segnalazioni` controlla la fonte prima di aggiungerla (tools/segnalazioni.py).
# Niente dati di chi segnala. Turnstile si carica solo al passo «Invia», così chi apre la pagina e basta non contatta
# Cloudflare. I testi che il JavaScript mostra stanno nell'HTML (span nascosti data-m): lingua.py li traduce in /en/.

SEGNALA_JS = r'''<script>
(function(){
var F=document.getElementById("form-segnala");if(!F)return;
var W=F.dataset.worker,K=F.dataset.chiave,EN=document.documentElement.lang==="en";
var t0=Date.now(),tipo="",widget=null,token="",dati=null;
function C(p){try{window.conta&&window.conta("segnala/"+p);}catch(e){}}
function M(k){var e=document.querySelector('[data-m="'+k+'"]');return e?e.textContent:k;}
function $(id){return document.getElementById(id);}
function passo(n){F.querySelectorAll(".passo").forEach(function(p){p.hidden=p.dataset.passo!==String(n);});
  var h=F.querySelector('.passo[data-passo="'+n+'"] h2');if(h){h.setAttribute("tabindex","-1");h.focus();}}
F.querySelectorAll("[data-tipo]").forEach(function(b){b.addEventListener("click",function(){
  tipo=b.dataset.tipo;C("scelta-"+tipo);F.querySelectorAll(".campi").forEach(function(c){c.hidden=c.dataset.per!==tipo;});passo(2);});});
F.querySelectorAll("[data-indietro]").forEach(function(b){b.addEventListener("click",function(){passo(+b.dataset.indietro);});});
function val(id){var e=$(id);return e?e.value.trim():"";}
function https(u){try{var x=new URL(u);return x.protocol==="https:"&&x.hostname.indexOf(".")>0;}catch(e){return false;}}
function errore(id,k){var e=$(id);e.setCustomValidity(M(k));e.reportValidity();e.addEventListener("input",function(){e.setCustomValidity("");},{once:true});return null;}
function raccogli(){
  var d={tipo:tipo};
  if(tipo==="instagram"){
    var h=val("s-handle").toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//,"").replace(/^@/,"").replace(/[\/?#].*$/,"");
    if(!/^(?!.*\.\.)(?!\.)[a-z0-9._]{1,30}$/.test(h)||/\.$/.test(h))return errore("s-handle","e-handle");
    d.handle=h;if(val("s-comune-i"))d.comune=val("s-comune-i");if(val("s-note-i"))d.note=val("s-note-i");
  }else{
    if(!https(val("s-url")))return errore("s-url","e-url");
    if(/(^|\.)(instagram\.com|facebook\.com|tiktok\.com)$/.test(new URL(val("s-url")).hostname))return errore("s-url","e-social");
    d.url=val("s-url");if(val("s-note-s"))d.note=val("s-note-s");
  }
  return d;
}
function riga(k,v){return v?"<dt>"+M(k)+"</dt><dd>"+String(v).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];})+"</dd>":"";}
$("s-avanti").addEventListener("click",function(){
  dati=raccogli();if(!dati)return;
  $("s-riepilogo").innerHTML=riga("r-profilo",dati.handle&&"@"+dati.handle)+riga("r-sito",dati.url)+
    riga("r-comune",dati.comune)+riga("r-note",dati.note);
  passo(3);C("controlla-"+tipo);caricaTurnstile();});
function caricaTurnstile(){
  if(widget!==null||!window.turnstile&&document.getElementById("ts-js"))return;
  if(!window.turnstile){var s=document.createElement("script");s.id="ts-js";s.async=true;
    s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.onload=caricaTurnstile;s.onerror=function(){stato("e-rete");};document.head.appendChild(s);return;}
  widget=turnstile.render("#s-turnstile",{sitekey:K,action:"segnala",language:EN?"en":"it",appearance:"interaction-only",
    callback:function(t){token=t;$("s-invia").disabled=false;},
    "expired-callback":function(){token="";$("s-invia").disabled=true;},
    "error-callback":function(){token="";$("s-invia").disabled=true;stato("e-bot");}});}
function stato(k,ok){var e=$("s-stato");e.textContent=M(k);e.className="minuto "+(ok?"ok":"no");}
$("s-invia").addEventListener("click",function(){
  if(!dati||!token)return;var b=this;b.disabled=true;stato("invio");
  var corpo=Object.assign({},dati,{cf_turnstile:token,t:Date.now()-t0,sito_web:val("s-sito-web")});
  fetch(W,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(corpo),credentials:"omit",referrerPolicy:"no-referrer"})
  .then(function(r){return r.json().catch(function(){return{};}).then(function(j){return{r:r,j:j};});})
  .then(function(x){
    if(x.r.ok){F.reset();dati=null;passo(4);C("inviata-"+tipo);return;}
    C("rifiutata-"+x.r.status);
    var e=$("s-stato");e.className="minuto no";
    e.textContent=x.r.status===429?M("e-troppe"):x.r.status===403?M("e-bot"):(!EN&&x.j.errore)?x.j.errore:M("e-generico");
    token="";if(window.turnstile&&widget!==null)turnstile.reset(widget);})
  .catch(function(){stato("e-rete");b.disabled=false;});});
$("s-ancora").addEventListener("click",function(){tipo="";if(window.turnstile&&widget!==null)turnstile.reset(widget);token="";$("s-invia").disabled=true;$("s-stato").textContent="";passo(1);});
F.addEventListener("submit",function(e){e.preventDefault();});
F.hidden=false;var n=document.getElementById("senza-js");if(n)n.hidden=true;
})();
</script>'''

SEGNALA_MSG = {
    "e-handle": "Scrivi il nome del profilo, per esempio @nomelocale.",
    "e-url": "Serve l'indirizzo del sito, che inizia con https://.",
    "e-social": "Questo è un social: un profilo Instagram si segnala come profilo.",
    "e-troppe": "Hai mandato tante segnalazioni in poco tempo: riprova tra un po'.",
    "e-bot": "Il controllo anti-bot non è andato: ricarica la pagina e riprova.",
    "e-rete": "Non riusciamo a raggiungere il server: controlla la connessione e riprova.",
    "e-generico": "Qualcosa non va nei dati: controlla i campi e riprova.",
    "invio": "Invio in corso…",
    "r-comune": "Comune", "r-profilo": "Profilo", "r-sito": "Sito", "r-note": "Note",
}


def pagina_segnala(radice, dati, base, oggi):
    """La pagina /segnala/. Ridà le voci per la sitemap (vuote se manca la configurazione)."""
    cfg = dati.get("segnala") or {}
    if not cfg.get("worker") or not cfg.get("turnstile_site_key"):
        print("  ! segnala: manca worker o turnstile_site_key in config.json → niente /segnala/")
        return []
    E = S.esc
    msg = "".join(f'<span data-m="{k}">{E(v)}</span>' for k, v in SEGNALA_MSG.items())

    def campo(id_, etichetta, tipo="text", aiuto="", extra="", obbl=True):
        a = f'<small class="aiuto">{aiuto}</small>' if aiuto else ""
        f_ = "" if obbl else ' <span class="facolt">(se lo sai)</span>'
        return (f'<label for="{id_}"><b>{etichetta}</b>{f_}</label>{a}'
                f'<input id="{id_}" type="{tipo}" {extra}{" required" if obbl else ""}>')

    def note(id_):
        return (f'<label for="{id_}"><b>Note</b> <span class="facolt">(facoltative)</span></label>'
                f'<textarea id="{id_}" rows="3" maxlength="300"></textarea>')

    corpo = f'''  <main class="guscio testo-lungo">
    <header>
      {S.testata_su(dati, scorciatoie=False)}
      <div class="occhiello"><span>Segnala</span></div>
      <h1>Ci manca qualcuno?<em>Diccelo</em></h1>
      <p class="sommario">Un locale, un'associazione o un organizzatore che pubblica i suoi eventi su Instagram, o un sito
        con il calendario degli eventi della provincia: segnalacelo in tre passi. Lo controlliamo e, se va, da quel giorno
        leggiamo i suoi eventi tutti i giorni.</p>
    </header>
    <p id="senza-js" class="minuto">Per mandare una segnalazione serve JavaScript acceso. In alternativa scrivici dai contatti in fondo alla pagina.</p>
    <form id="form-segnala" class="form-segnala" hidden novalidate data-worker="{E(cfg["worker"])}"
          data-chiave="{E(cfg["turnstile_site_key"])}">
      <div class="messaggi" hidden>{msg}</div>
      <div class="esca" aria-hidden="true"><label for="s-sito-web">Sito web</label><input id="s-sito-web" tabindex="-1" autocomplete="off"></div>

      <section class="passo" data-passo="1">
        <h2>1 · Cosa vuoi segnalare?</h2>
        <div class="scelte">
          <button type="button" class="scelta" data-tipo="instagram"><b>Un profilo Instagram</b><small>Un locale o un organizzatore che pubblica i suoi eventi</small></button>
          <button type="button" class="scelta" data-tipo="sito"><b>Un sito di eventi</b><small>Un portale, un calendario, la pagina eventi di un comune o di un locale</small></button>
        </div>
        <p class="avviso-3"><strong>Almeno 3 giorni prima.</strong> Se vuoi che un evento compaia su Eventibergamo, segnalaci il profilo o il sito che lo pubblica almeno 3 giorni prima dell'evento: ci serve il tempo per controllare la fonte e leggere i suoi eventi.</p>
        <p class="minuto">Non raccogliamo eventi singoli: se un evento manca, segnalaci il profilo o il sito di chi lo organizza.</p>
      </section>

      <section class="passo" data-passo="2" hidden>
        <h2>2 · I dettagli</h2>
        <div class="campi" data-per="instagram" hidden>
          {campo("s-handle", "Profilo Instagram", aiuto="Il nome del profilo (@nomelocale) o il suo link", extra='maxlength="120" autocomplete="off" autocapitalize="none"')}
          {campo("s-comune-i", "Comune", aiuto="Dove si trova il locale o dove organizza", extra='maxlength="60"', obbl=False)}
          {note("s-note-i")}
        </div>
        <div class="campi" data-per="sito" hidden>
          {campo("s-url", "Indirizzo del sito", "url", aiuto="La pagina dove sono elencati gli eventi", extra='maxlength="500" placeholder="https://"')}
          {note("s-note-s")}
        </div>
        <p class="tasti"><button type="button" class="bott" data-indietro="1">← Indietro</button>
          <button type="button" class="bott pieno" id="s-avanti">Avanti →</button></p>
      </section>

      <section class="passo" data-passo="3" hidden>
        <h2>3 · Controlla e invia</h2>
        <dl class="riepilogo" id="s-riepilogo"></dl>
        <div id="s-turnstile" class="turnstile"></div>
        <p class="minuto">Per fermare i bot questo passo usa Cloudflare Turnstile: vedi sotto.</p>
        <p class="tasti"><button type="button" class="bott" data-indietro="2">← Correggi</button>
          <button type="button" class="bott pieno" id="s-invia" disabled>Invia la segnalazione</button></p>
        <p id="s-stato" class="minuto" role="status" aria-live="polite"></p>
      </section>

      <section class="passo" data-passo="4" hidden>
        <h2>Grazie!</h2>
        <p>La segnalazione è arrivata. La controlliamo e, se torna tutto, nei prossimi giorni i suoi eventi compaiono sul sito.
          Non ti avvisiamo: non sappiamo chi sei, ed è giusto così.</p>
        <p class="tasti"><button type="button" class="bott pieno" id="s-ancora">Segnala altro</button></p>
      </section>
    </form>

    <section>
      <h2>Cosa succede dopo</h2>
      <p>Ogni segnalazione la apriamo noi. Un profilo o un sito entra fra le nostre fonti solo se è della provincia di
        Bergamo, è attivo e pubblica eventi con data; se lo leggiamo già, o se è una pagina che raccoglie gli eventi di altri,
        non lo aggiungiamo. Da lì in poi i suoi eventi li prendiamo come tutti gli altri, sempre dalla fonte. Non pubblichiamo
        mai le tue note.</p>
      <h2>I tuoi dati</h2>
      <p>Non ti chiediamo nome, email o altro: la segnalazione è anonima. Per fermare i bot e chi manda troppe segnalazioni,
        all'ultimo passo il browser carica Cloudflare Turnstile, e il nostro server su Cloudflare tiene per 7 giorni
        un'impronta cifrata del tuo indirizzo IP (non l'indirizzo), che cambia ogni giorno.
        Dettagli nella <a href="/privacy/">privacy</a>.</p>
    </section>
    {S.piede_statico(dati)}
  </main>'''
    S.scrivi(radice / "segnala" / "index.html",
             S.pagina("Segnala un locale o un sito di eventi a Bergamo | Eventibergamo",
                      "Un locale su Instagram o un sito con gli eventi di Bergamo e provincia che non trovi qui? "
                      "Segnalacelo: lo controlliamo e leggiamo i suoi eventi ogni giorno.",
                      base + "/segnala/", corpo, tema="settimana", coda=SEGNALA_JS))
    return [("/segnala/", oggi, "monthly", "0.4")]


# ------------------------------------------------------------------ English

GIORNI_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MESI_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
           "October", "November", "December"]
CAT_EN = {"dj": "DJ sets & parties", "live": "Live music", "sagra": "Village festivals", "mostra": "Exhibitions",
          "cinema": "Film screenings", "mercatino": "Markets", "famiglia": "For kids", "aperitivo": "Aperitivo & bar nights",
          "sport": "Sport & outdoors", "teatro": "Theatre & shows", "laboratorio": "Workshops", "torneo": "Games & quizzes",
          "danza": "Dance", "visita": "Guided tours", "incontro": "Talks & books", "altro": "Other", "cena": "Dinners & tastings",
          "classica": "Classical, choirs & bands", "natale": "Christmas & Santa Lucia"}
ZONE_EN = {"Bergamo città": "Bergamo city", "Hinterland": "Around Bergamo", "Isola": "Isola", "Bassa": "Lowlands",
           "Val Seriana": "Val Seriana", "Val Brembana e Imagna": "Val Brembana & Imagna"}


def _prezzo_en(p):
    p = p or {}
    t, v = p.get("tipo"), p.get("valore")
    if t == "gratis":
        return "free", "gratis"
    if t == "fisso" and v is not None:
        return f"€{v:g}", "pay"
    if t == "da" and v is not None:
        return f"from €{v:g}", "pay"
    if t == "range" and p.get("min") is not None:
        return f"€{p['min']:g}–{p.get('max', '')}", "pay"
    return "n/a", "nd"


def calendario_mese(anno, mese, giorni_mese, oggi, meteo):
    """La griglia del mese, lunedì → domenica: ogni giorno col numero di eventi e il link."""
    conta = {g["data"]: len(S.tutti_del_giorno(g)) for g in giorni_mese}
    primo = date(anno, mese, 1)
    dopo = date(anno + (mese == 12), mese % 12 + 1, 1)
    celle = ['<span class="cal-vuota"></span>'] * primo.weekday()
    x = primo
    while x < dopo:
        iso = x.isoformat()
        n = conta.get(iso, 0)
        m = meteo.get(iso)
        icona = f'<i title="{S.esc(m["testo"])}, {m["min"]}–{m["max"]}°">{m["icona"]}</i>' if m and iso >= oggi else ""
        classi = "cal-g" + (" passato" if iso < oggi else "") + (" senza" if not n else "")
        dentro = f'<b>{x.day}</b>{icona}<small>{n if n else ""}</small>'
        celle.append(f'<a class="{classi}" data-d="{iso}" href="{S.url_giorno(iso)}" aria-label="{S.esc(S.data_lunga(iso))}: {n} eventi">{dentro}</a>'
                     if n else f'<span class="{classi}" data-d="{iso}">{dentro}</span>')
        x += timedelta(days=1)
    testa = "".join(f"<span>{g[:3]}</span>" for g in S.GIORNI_IT)
    oggi_js = ('<script>(function(){var o=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());'
               'var c=document.querySelector(\'.cal-mese [data-d="\'+o+\'"]\');if(c)c.classList.add("oggi");})();</script>')
    return (f'<div class="cal-mese" role="group" aria-label="Calendario del mese"><div class="cal-testa">{testa}</div>'
            f'<div class="cal-griglia">{"".join(celle)}</div></div>{oggi_js}')


# ------------------------------------------------------------------ Capodanno a confronto

def tabella_capodanno(notte, icone):
    """Le serate del 31 dicembre in una tabella: dove, ora, prezzo, cosa c'è (le parole chiave scritte
    con la fonte aperta). Si ordina per prezzo o per ora; sul telefono ogni riga è una scheda."""
    righe = []
    for e in notte:
        p = e.get("prezzo") or {}
        val = p.get("valore") if p.get("tipo") in ("fisso", "da") else (0 if p.get("tipo") == "gratis" else None)
        testo, cls = S.badge_prezzo(p)
        cosa = ", ".join(k for k in (e.get("keyword") or []) if k.casefold() != "capodanno") or ""
        dest = f'/evento/{e["_pagina"]}/' if e.get("_pagina") else (e.get("_link") or e.get("fonte") or "")
        nome = f'<a href="{S.esc(dest)}">{S.esc(e["nome"])}</a>' if dest else S.esc(e["nome"])
        righe.append(f'''<tr data-prezzo="{'' if val is None else val}" data-ora="{minuti(e.get('ora')) or ''}" data-zona="{S.esc(e.get('zona') or '')}">
        <th scope="row" data-label="Serata"><i>{S.esc(icone.get(e.get("categoria"), "✨"))}</i> {nome}</th>
        <td data-label="Dove">{S.esc(e.get("luogo") or e.get("comune") or "")}</td>
        <td data-label="Ora">{S.esc(e.get("ora") or "—")}</td>
        <td data-label="Prezzo"><span class="{cls}">{S.esc(testo)}</span></td>
        <td data-label="Cosa c'è">{S.esc(cosa) or '<span class="muta">—</span>'}</td></tr>''')
    if len(righe) < 3:
        return ""
    script = '''<script>(function(){var t=document.getElementById("confronto");if(!t)return;var b=t.querySelector("tbody");
var righe=[].slice.call(b.rows);function ord(k){righe.sort(function(x,y){var a=x.dataset[k],c=y.dataset[k];
if(a===""&&c==="")return 0;if(a==="")return 1;if(c==="")return -1;return a-c;}).forEach(function(r){b.appendChild(r);});}
t.querySelectorAll("[data-ordina]").forEach(function(x){x.addEventListener("click",function(){
t.querySelectorAll("[data-ordina]").forEach(function(y){y.setAttribute("aria-pressed",y===x);y.classList.toggle("sel",y===x);});ord(x.dataset.ordina);});});
t.querySelectorAll("[data-zona-f]").forEach(function(x){x.addEventListener("click",function(){var on=x.getAttribute("aria-pressed")!=="true";
t.querySelectorAll("[data-zona-f]").forEach(function(y){y.setAttribute("aria-pressed",false);y.classList.remove("sel");});
if(on){x.setAttribute("aria-pressed",true);x.classList.add("sel");}righe.forEach(function(r){r.hidden=on&&r.dataset.zona!==x.dataset.zonaF;});});});})();</script>'''
    zone = "".join(f'<button type="button" class="chip" data-zona-f="{z}" aria-pressed="false">{z}</button>' for z in S.ZONE_SLUG)
    return f'''<section class="giorno" id="confronto"><h2>Le serate a confronto</h2>
    <p class="spec-nota">Prezzo e contenuto come li pubblicano locali e organizzatori. «n.d.» = prezzo non pubblicato:
      spesso si sa solo prenotando. Ordina:</p>
    <div class="chips"><button type="button" class="chip sel" data-ordina="ora" aria-pressed="true">Per ora</button>
      <button type="button" class="chip" data-ordina="prezzo" aria-pressed="false">Dal meno caro</button>{zone}</div>
    <div class="tabella-scorre"><table class="confronto"><thead><tr><th scope="col">Serata</th><th scope="col">Dove</th>
      <th scope="col">Ora</th><th scope="col">Prezzo</th><th scope="col">Cosa c'è</th></tr></thead>
      <tbody>{"".join(righe)}</tbody></table></div></section>{script}'''
