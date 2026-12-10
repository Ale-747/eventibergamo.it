/* Il traduttore delle pagine /en/: la stessa logica di lingua.py, sul DOM che disegna app.js.
   Testi interi fra due tag e alcuni attributi → EB_DIZ.esatte, se no EB_DIZ.schemi; i link interni
   prendono /en/ davanti. Quello che il dizionario non conosce (nomi, locali, note) resta com'è. */
(function () {
  if (document.documentElement.lang !== "en") return;
  var E = EB_DIZ.esatte, S = EB_DIZ.schemi.map(function (x) { return [new RegExp("^(?:" + x[0] + ")$"), x[1]]; });
  var LETTERE = /[A-Za-zÀ-ÿ]/, FILE = /^\/(?:media|dati|mappa|font|calendari|widget|en)\/|^\/[^?#]*\.[a-z0-9]{2,12}(?:[?#].*)?$/i;
  var ATTR = ["placeholder", "aria-label", "title", "alt"];
  function esatta(u) {
    if (Object.prototype.hasOwnProperty.call(E, u)) return E[u];
    var su = u[0] === u[0].toUpperCase(), alt = (su ? u[0].toLowerCase() : u[0].toUpperCase()) + u.slice(1);
    if (!Object.prototype.hasOwnProperty.call(E, alt)) return null;
    var t = E[alt];
    return (su ? t[0].toUpperCase() : t[0].toLowerCase()) + t.slice(1);
  }
  function pezzo(g, prof) {
    if (!g) return "";
    var t = prof < 6 ? testo(g, prof + 1) : esatta(g);
    return t == null ? g : t;
  }
  function testo(u, prof) {
    prof = prof || 0;
    var c = u.trim().split(/\s+/).join(" ");
    if (!c || !LETTERE.test(c)) return null;
    var t = esatta(c);
    if (t == null) {
      for (var i = 0; i < S.length; i++) {
        var m = S[i][0].exec(c);
        if (m) { t = S[i][1].replace(/\$(\d)/g, function (_, n) { return pezzo(m[+n], prof); }); if (t !== c) break; t = null; }
      }
    }
    if (t == null) {
      var P = EB_DIZ.parole || {}, pz = c.split(/([A-Za-zÀ-ÿ]+)/);
      if (pz.length > 1 && pz.every(function (p, i) { return i % 2 === 0 || Object.prototype.hasOwnProperty.call(P, p); }))
        t = pz.map(function (p, i) { return i % 2 ? P[p] : p; }).join("");
    }
    if (t == null || t === c) return null;
    return u.slice(0, u.length - u.trimStart().length) + t + u.slice(u.trimEnd().length);
  }
  function link(a) {
    var h = a.getAttribute("href");
    if (!h || h[0] !== "/" || h[1] === "/" || FILE.test(h) || a.classList.contains("lingua-alt")) return;
    a.setAttribute("href", "/en" + h);
  }
  function attributi(el) {
    for (var i = 0; i < ATTR.length; i++) {
      var v = el.getAttribute(ATTR[i]);
      if (v) { var t = testo(v); if (t != null && t !== v) el.setAttribute(ATTR[i], t); }
    }
    if (el.tagName === "A") link(el);
  }
  function nodo(n) {
    if (n.nodeType === 3) {
      var p = n.parentNode;
      if (p && (p.nodeName === "SCRIPT" || p.nodeName === "STYLE")) return;
      var t = testo(n.nodeValue);
      if (t != null && t !== n.nodeValue) n.nodeValue = t;
      return;
    }
    if (n.nodeType !== 1 || n.nodeName === "SCRIPT" || n.nodeName === "STYLE") return;
    attributi(n);
    var w = document.createTreeWalker(n, 5 /* elementi e testi */), x;
    while ((x = w.nextNode())) {
      if (x.nodeType === 3) nodo(x);
      else if (x.nodeName !== "SCRIPT" && x.nodeName !== "STYLE") attributi(x);
    }
  }
  window.ebTraduci = function (t) { var r = testo(String(t)); return r == null ? t : r; };
  new MutationObserver(function (lista) {
    lista.forEach(function (m) {
      if (m.type === "attributes") attributi(m.target);
      else if (m.type === "characterData") nodo(m.target);
      else m.addedNodes.forEach(nodo);
    });
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTR.concat("href") });
  document.addEventListener("DOMContentLoaded", function () { nodo(document.body); });
})();
