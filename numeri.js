/* /numeri/: la mappa dei luoghi sulla mappa vera del sito (MapLibre + bergamo.pmtiles, tutto da /mappa/,
   niente terzi: vedi /privacy/). I punti li scrive statico.py in #n-punti; senza JavaScript resta l'SVG. */
(function () {
  var box = document.getElementById("n-mappa-viva"), dati = document.getElementById("n-punti");
  if (!box || !dati) return;
  var BASE = location.origin + "/mappa/", EN = document.documentElement.lang === "en";
  function script(src) {
    return new Promise(function (ok, ko) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ko; document.head.append(s); });
  }
  function avvia() {
    var css = document.createElement("link"); css.rel = "stylesheet"; css.href = BASE + "maplibre-gl.css"; document.head.append(css);
    Promise.all([import(BASE + "maplibre-gl.mjs"), script(BASE + "pmtiles.js"), script(BASE + "basemaps.js")]).then(function (r) {
      var ml = r[0], punti = JSON.parse(dati.textContent);
      ml.addProtocol("pmtiles", new window.pmtiles.Protocol().tile);
      var tema = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      var acc = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#D8FA3C";
      var fondo = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#1F1D1B";
      var mx = punti.features.reduce(function (m, f) { return Math.max(m, f.properties.n); }, 1);
      box.hidden = false;
      var m = new ml.Map({
        container: box, bounds: [[9.25, 45.40], [10.30, 46.15]], maxZoom: 15, cooperativeGestures: true,
        attributionControl: { compact: true },
        style: { version: 8, glyphs: BASE + "font/{fontstack}/{range}.pbf", sprite: BASE + "sprite/" + tema,
          sources: { protomaps: { type: "vector", url: "pmtiles://" + BASE + "bergamo.pmtiles",
            attribution: '<a href="https://www.openstreetmap.org/copyright" rel="noopener">© OpenStreetMap</a> · <a href="https://protomaps.com" rel="noopener">Protomaps</a>' } },
          layers: window.basemaps.layers("protomaps", window.basemaps.namedFlavor(tema), { lang: EN ? "en" : "it" }) },
        locale: EN ? {} : { "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl + rotella per lo zoom",
          "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ + rotella per lo zoom",
          "CooperativeGesturesHandler.MobileHelpText": "Usa due dita per muovere la mappa",
          "NavigationControl.ZoomIn": "Avvicina", "NavigationControl.ZoomOut": "Allontana", "NavigationControl.ResetBearing": "Orienta a nord" },
      });
      m.addControl(new ml.NavigationControl({ showCompass: false }));
      var bb = punti.features.reduce(function (b, f) { var c = f.geometry.coordinates;
        return [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; }, [180, 90, -180, -90]);
      if (bb[0] < bb[2]) m.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 30, animate: false });
      m.on("load", function () {
        document.querySelector(".n-mappa")?.setAttribute("hidden", "");
        m.addSource("punti", { type: "geojson", data: punti });
        m.addLayer({ id: "punti", type: "circle", source: "punti", paint: {
          // area = eventi (raggio ∝ radice), da 3 a 22 px; cresce un po' con lo zoom
          "circle-radius": ["interpolate", ["linear"], ["zoom"],
            8, ["+", 3, ["*", 17, ["sqrt", ["/", ["get", "n"], mx]]]],
            13, ["+", 5, ["*", 26, ["sqrt", ["/", ["get", "n"], mx]]]]],
          "circle-color": acc, "circle-opacity": 0.62, "circle-stroke-color": fondo, "circle-stroke-width": 1.5 } });
        var pop = new ml.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "n-pop" });
        function mostra(e) {
          var f = e.features && e.features[0]; if (!f) return;
          m.getCanvas().style.cursor = "pointer";
          var p = f.properties;
          pop.setLngLat(f.geometry.coordinates).setText(p.t + ": " + p.n + (EN ? " events" : " eventi")).addTo(m);
        }
        m.on("mousemove", "punti", mostra);
        m.on("click", "punti", mostra);
        m.on("mouseleave", "punti", function () { m.getCanvas().style.cursor = ""; pop.remove(); });
      });
    }).catch(function () { box.hidden = true; });
  }
  // la mappa pesa: si carica quando ci si arriva vicino
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (v) { if (v[0].isIntersecting) { io.disconnect(); avvia(); } }, { rootMargin: "600px" });
    io.observe(box.parentNode);
  } else avvia();
})();
