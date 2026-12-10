"""La versione inglese del sito (dal 10/12/2026, voluta da Ale: tutto il sito, non una pagina a parte).

Ogni pagina che statico.py scrive in italiano (`/x/`) esce anche in inglese (`/en/x/`), con lo stesso
HTML passato per un dizionario: `i18n/en.json`. Due parti:
  - "esatte": un testo intero (fra due tag, o un attributo come placeholder / aria-label) → la sua traduzione;
  - "schemi": espressioni regolari su un testo intero, con $1, $2…; ogni pezzo catturato passa a sua
    volta per "esatte" (così «sabato 12 dicembre» diventa «Saturday 12 December» con tre voci e uno schema).
Quello che non è nel dizionario resta com'è: nomi degli eventi, locali, comuni, note delle fonti sono
dati e restano in italiano. Lo stesso dizionario lo usa il browser (`en.js`, generato da qui) per
quello che disegna app.js sulle pagine /en/.

Un testo nuovo nell'interfaccia → una voce in i18n/en.json. Per trovare quelli mancanti:
`python3 tools/prova-inglese.py` elenca i testi delle pagine /en/ rimasti in italiano.
"""
import html as H
import json
import pathlib
import re

QUI = pathlib.Path(__file__).resolve().parent
DIZ_FILE = QUI / "i18n" / "en.json"

# Gli indirizzi che restano uguali in inglese: file, dati, immagini.
_FILE = re.compile(r"^/(?:media|dati|mappa|font|calendari|widget|en)/|^/[^?#]*\.[a-z0-9]{2,12}(?:[?#].*)?$", re.I)
_TAG = re.compile(r"(<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->|<[^>]+>)", re.S | re.I)
_ATTR = re.compile(r'(\s(?:placeholder|aria-label|title|alt|data-tour-titolo)=")([^"]*)(")')
_HREF = re.compile(r'(\shref=")(/[^"]*)(")')
_LETTERE = re.compile(r"[A-Za-zÀ-ÿ]")

ESATTE, SCHEMI, PAROLE = {}, [], {}
_PEZZI = re.compile(r"([A-Za-zÀ-ÿ]+)")


def carica():
    global ESATTE, SCHEMI, PAROLE
    d = json.loads(DIZ_FILE.read_text(encoding="utf-8")) if DIZ_FILE.exists() else {}
    ESATTE = {k: v for k, v in (d.get("esatte") or {}).items() if not k.startswith("_")}
    SCHEMI = [(re.compile(a), b) for a, b in (d.get("schemi") or [])]
    PAROLE = {k: v for k, v in (d.get("parole") or {}).items() if not k.startswith("_")}
    return d


def _esatta(u):
    if u in ESATTE:
        return ESATTE[u]
    # stessa voce con l'iniziale maiuscola o minuscola
    alt = u[0].lower() + u[1:] if u[0].isupper() else u[0].upper() + u[1:]
    if alt in ESATTE:
        t = ESATTE[alt]
        return (t[0].upper() + t[1:]) if u[0].isupper() else (t[0].lower() + t[1:])
    return None


def _pezzo(g, prof):
    """Un pezzo catturato da uno schema: tradotto se il dizionario lo conosce (anche con un altro schema), se no com'è."""
    if not g:
        return g or ""
    t = traduci_testo(g, prof + 1) if prof < 6 else _esatta(g)
    return g if t is None else t


def traduci_testo(u, prof=0):
    """Un testo intero (già senza entità) → la traduzione, o None se il dizionario non lo conosce."""
    core = " ".join(u.split())
    if not core or not _LETTERE.search(core):
        return None
    t = _esatta(core)
    if t is None:
        for rx, rep in SCHEMI:
            m = rx.fullmatch(core)
            if m:
                t = re.sub(r"\$(\d)", lambda g: _pezzo(m.group(int(g.group(1))), prof), rep)
                if t != core:
                    break
                t = None     # questo schema non ha tradotto niente: si prova il prossimo
    if t is None:
        # terzo livello: un testo fatto solo di date e parolette («12–13, 19–20 dicembre, dalle 10:00»)
        pezzi = _PEZZI.split(core)
        if len(pezzi) > 1 and all(p in PAROLE for p in pezzi[1::2]):
            t = "".join(PAROLE.get(p, p) if i % 2 else p for i, p in enumerate(pezzi))
    if t is None or t == core:
        return None
    return u[: len(u) - len(u.lstrip())] + t + u[len(u.rstrip()):]


def _testo_html(seg):
    if not seg.strip():
        return seg
    t = traduci_testo(H.unescape(seg))
    return seg if t is None else H.escape(t, quote=False)


def link_en(href):
    if href.startswith("//") or _FILE.search(href):
        return href
    return "/en" + href


def _tag(tag):
    if tag.startswith(("<script", "<style", "<!--", "<SCRIPT")):
        return tag
    if tag.startswith("<a ") or tag.startswith("<link "):
        if 'rel="alternate"' not in tag and 'rel="canonical"' not in tag and 'rel="icon"' not in tag \
                and 'rel="manifest"' not in tag and 'rel="stylesheet"' not in tag and 'rel="preload"' not in tag \
                and 'rel="apple-touch-icon"' not in tag and 'class="lingua-alt"' not in tag:
            tag = _HREF.sub(lambda m: m.group(1) + link_en(m.group(2)) + m.group(3), tag)
    if tag.startswith("<form") and ' action="/' in tag:
        tag = re.sub(r'(\saction=")(/[^"]*)(")', lambda m: m.group(1) + link_en(m.group(2)) + m.group(3), tag)

    def attr(m):
        t = traduci_testo(H.unescape(m.group(2)))
        return m.group(0) if t is None else m.group(1) + H.escape(t) + m.group(3)
    tag = _ATTR.sub(attr, tag)
    if tag.startswith("<meta ") and re.search(r'(name="description"|property="og:(title|description)")', tag):
        tag = re.sub(r'(\scontent=")([^"]*)(")', attr, tag)
    return tag


# Il selettore di lingua in cima a ogni pagina: un link alla stessa pagina nell'altra lingua.
def selettore(lingua, percorso_it):
    it, en = percorso_it, "/en" + percorso_it
    return (f'<nav class="lingua" aria-label="Lingua / Language">'
            f'<a class="lingua-alt{" sel" if lingua == "it" else ""}" href="{it}" hreflang="it" lang="it"'
            f'{" aria-current=\"true\"" if lingua == "it" else ""}>IT</a>'
            f'<a class="lingua-alt{" sel" if lingua == "en" else ""}" href="{en}" hreflang="en" lang="en"'
            f'{" aria-current=\"true\"" if lingua == "en" else ""}>EN</a></nav>')


def alternate(base, percorso_it):
    return (f'<link rel="alternate" hreflang="it" href="{base}{percorso_it}">\n'
            f'<link rel="alternate" hreflang="en" href="{base}/en{percorso_it}">\n'
            f'<link rel="alternate" hreflang="x-default" href="{base}{percorso_it}">\n')


def segna_italiana(testo, base, percorso_it):
    testo = testo.replace("</head>", alternate(base, percorso_it) + "</head>", 1)
    # nella riga del marchio, accanto al profilo; se la pagina non ce l'ha, in cima
    sel = selettore("it", percorso_it)
    i = testo.find('<div class="marchio">')
    if i >= 0:
        j = testo.find("</div>", i)
        return testo[:j] + sel + testo[j:]
    return testo.replace("<body>\n", "<body>\n" + sel + "\n", 1)


def inglese(testo, base, percorso_it, en_js):
    """La pagina italiana (già con alternate e selettore) → la sua copia inglese."""
    testo = testo.replace('<html lang="it">', '<html lang="en">', 1)
    testo = testo.replace('content="it_IT"', 'content="en_GB"', 1)
    testo = testo.replace(f'<link rel="canonical" href="{base}{percorso_it}">',
                          f'<link rel="canonical" href="{base}/en{percorso_it}">', 1)
    testo = testo.replace(f'<meta property="og:url" content="{base}{percorso_it}">',
                          f'<meta property="og:url" content="{base}/en{percorso_it}">', 1)
    testo = testo.replace(selettore("it", percorso_it), selettore("en", percorso_it), 1)
    # en.js prima di tutto il resto: traduce quello che app.js disegna, mentre lo disegna
    testo = testo.replace("</head>", en_js + "\n</head>", 1)
    parti = _TAG.split(testo)
    for i, p in enumerate(parti):
        parti[i] = _tag(p) if i % 2 else _testo_html(p)
    return "".join(parti)


def scrivi_js(dest):
    """en.js: il dizionario + il traduttore del browser (i18n/traduttore.js). Riscritto solo se cambia."""
    d = carica()
    codice = (QUI / "i18n" / "traduttore.js").read_text(encoding="utf-8")
    js = ("/* Generato da lingua.py da i18n/en.json e i18n/traduttore.js: non si modifica a mano. */\n"
          "var EB_DIZ = " + json.dumps({"esatte": ESATTE, "schemi": [[r.pattern, b] for r, b in SCHEMI], "parole": PAROLE},
                                       ensure_ascii=False, separators=(",", ":")) + ";\n" + codice)
    if not dest.exists() or dest.read_text(encoding="utf-8") != js:
        dest.write_text(js, encoding="utf-8")
    return d


carica()
