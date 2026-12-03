/* Portable chargers page: station map, venue filters, nearest station and live pricing. */
(function () {
  "use strict";
  const S = window.SUMER;

  const ICON = {
    mall: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M8 18h32l-3 22H11z"/><path d="M17 18v-4a7 7 0 0 1 14 0v4"/></svg>',
    complex: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M6 42V16l12-6v32M18 42V6l14 6v30M32 42V20l10 4v18M4 42h40"/></svg>',
    college: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M4 18 24 8l20 10-20 10z"/><path d="M12 22v10c0 3 5 6 12 6s12-3 12-6V22"/></svg>',
    hospital: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><rect x="6" y="10" width="36" height="32" rx="3"/><path d="M24 18v16M16 26h16"/></svg>',
    government: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M4 16 24 6l20 10zM10 20v16M24 20v16M38 20v16M4 42h40"/></svg>',
  };

  let stations = [];
  let filter = "";
  let activeId = null;
  let map = null;
  const markers = new Map();
  const list = document.querySelector("[data-stations]");

  if (window.L) {
    map = L.map("st-map", { zoomControl: false, scrollWheelZoom: false }).setView([33.31, 44.39], 12);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    map.on("click", () => map.scrollWheelZoom.enable());
  } else {
    document.getElementById("st-map").innerHTML = '<p class="muted text-center" style="padding:40px">' + S.t("map_unavailable") + "</p>";
  }

  const visible = () => stations.filter((s) => !filter || s.venueType === filter);
  const low = (s) => s.available <= 2;

  function pinIcon(s) {
    return L.divIcon({
      className: "",
      html: '<div class="st-pin' + (low(s) ? " low" : "") + (s.id === activeId ? " active" : "") + '"><span>' + s.available + "</span></div>",
      iconSize: [38, 38],
      iconAnchor: [4, 38],
      popupAnchor: [14, -36],
    });
  }

  function popup(s) {
    const e = S.escapeHtml;
    const dir = "https://www.google.com/maps/dir/?api=1&destination=" + s.lat + "," + s.lng;
    return (
      '<div class="st-pop"><b>' + e(S.localized(s, "name")) + "</b>" +
      "<p>" + e(S.localized(s, "address")) + "</p>" +
      '<div class="row"><span>🔋 ' + S.t("ch_avail_n", { n: s.available }) + "</span><span>⬚ " + S.t("ch_free_n", { n: s.freeSlots }) + "</span></div>" +
      "<p>🕘 " + hoursHtml(s.hours) + "</p>" +
      '<a href="' + dir + '" target="_blank" rel="noopener">' + S.t("ch_directions") + " ↗</a></div>"
    );
  }

  function hoursText(h) {
    return h === "00:00-24:00" ? S.t("ch_24h") : String(h || "").replace("-", " – ");
  }

  // Times stay left-to-right inside Arabic/Kurdish text.
  function hoursHtml(h) {
    return '<span dir="ltr">' + S.escapeHtml(hoursText(h)) + "</span>";
  }

  function renderMarkers() {
    if (!map) return;
    markers.forEach((m) => m.remove());
    markers.clear();
    const shown = visible();
    shown.forEach((s) => {
      const m = L.marker([s.lat, s.lng], { icon: pinIcon(s), title: S.localized(s, "name") })
        .bindPopup(popup(s))
        .on("click", () => select(s.id, false))
        .addTo(map);
      markers.set(s.id, m);
    });
    if (shown.length) map.fitBounds(L.latLngBounds(shown.map((s) => [s.lat, s.lng])), { padding: [40, 40], maxZoom: 14 });
  }

  function renderList() {
    const shown = visible();
    if (!shown.length) {
      list.innerHTML = '<li class="muted">' + S.t("ch_none") + "</li>";
      return;
    }
    list.innerHTML = shown
      .map(
        (s) =>
          '<li><button type="button" class="st-item' + (s.id === activeId ? " active" : "") + '" data-id="' + s.id + '">' +
          '<span class="st-ico">' + (ICON[s.venueType] || "") + "</span>" +
          "<span><b>" + S.escapeHtml(S.localized(s, "name")) + "</b><small>" + S.t("venue_" + s.venueType) + " · " + hoursHtml(s.hours) + "</small></span>" +
          '<span class="st-avail' + (low(s) ? " low" : "") + '"><strong>' + s.available + "</strong><span>" + S.t("ch_avail_short") + "</span></span>" +
          "</button></li>"
      )
      .join("");
    list.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => select(Number(b.dataset.id), true)));
  }

  function renderCounts() {
    const total = stations.reduce((n, s) => n + s.available, 0);
    document.querySelectorAll("[data-ch-total],[data-ch-available]").forEach((el) => (el.textContent = total));
    document.querySelectorAll("[data-ch-stations]").forEach((el) => (el.textContent = stations.length));
    document.querySelectorAll("[data-count]").forEach((el) => {
      el.textContent = stations.filter((s) => s.venueType === el.dataset.count).length;
    });
  }

  function select(id, fly) {
    activeId = id;
    markers.forEach((m, key) => {
      const s = stations.find((x) => x.id === key);
      if (s) m.setIcon(pinIcon(s));
    });
    list.querySelectorAll(".st-item").forEach((b) => b.classList.toggle("active", Number(b.dataset.id) === id));
    const m = markers.get(id);
    if (m && map) {
      if (fly) map.setView(m.getLatLng(), 15);
      m.openPopup();
    }
    const item = list.querySelector('.st-item[data-id="' + id + '"]');
    if (item && !fly) item.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function setFilter(type) {
    filter = type;
    document.querySelectorAll("[data-filter] .chip").forEach((c) => c.classList.toggle("active", c.dataset.type === type));
    activeId = null;
    renderList();
    renderMarkers();
  }

  document.querySelectorAll("[data-filter] .chip").forEach((c) => c.addEventListener("click", () => setFilter(c.dataset.type)));
  document.querySelectorAll("[data-venue]").forEach((v) =>
    v.addEventListener("click", () => {
      setFilter(v.dataset.venue);
      document.getElementById("stations").scrollIntoView({ behavior: "smooth" });
    })
  );

  function renderPrices(settings) {
    document.querySelectorAll("[data-ch-price]").forEach((el) => {
      const v = Number(settings && settings[el.dataset.chPrice]);
      if (Number.isFinite(v) && settings[el.dataset.chPrice] !== "") el.textContent = S.formatNumber(v);
    });
    const free = settings && settings.charger_free_minutes;
    const chip = document.querySelector(".ch-chip.c2 b");
    if (chip && free) chip.textContent = free;
  }

  S.loadSite().then((site) => {
    stations = (site && site.stations) || [];
    renderPrices(site && site.settings);
    renderCounts();
    if (!site) list.innerHTML = '<li class="alert error">' + S.t("err_network") + "</li>";
    else {
      renderList();
      renderMarkers();
    }
  });
  document.addEventListener("sumer:lang", () => {
    if (!stations.length) return;
    renderList();
    markers.forEach((m, id) => {
      const s = stations.find((x) => x.id === id);
      if (s) m.setPopupContent(popup(s));
    });
  });

  // ---- Nearest station with a power bank available ----
  const nearBtn = document.querySelector("[data-nearest]");
  const nearOut = document.querySelector("[data-nearest-out]");
  let me = null;
  nearBtn.addEventListener("click", () => {
    nearOut.className = "alert nearest info";
    nearOut.textContent = S.t("near_locating");
    if (!navigator.geolocation || !map) {
      nearOut.className = "alert nearest error";
      nearOut.textContent = S.t("near_error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = L.latLng(pos.coords.latitude, pos.coords.longitude);
        if (me) me.setLatLng(here);
        else me = L.circleMarker(here, { radius: 8, color: "#fff", weight: 3, fillColor: "#5f9a35", fillOpacity: 1 }).addTo(map);
        const candidates = stations.filter((s) => s.available > 0);
        if (!candidates.length) {
          nearOut.className = "alert nearest error";
          nearOut.textContent = S.t("ch_none");
          return;
        }
        const best = candidates
          .map((s) => ({ s, d: map.distance(here, [s.lat, s.lng]) }))
          .reduce((a, b) => (b.d < a.d ? b : a));
        if (filter && best.s.venueType !== filter) setFilter("");
        nearOut.className = "alert nearest success";
        nearOut.textContent = S.t("ch_near_result", {
          name: S.localized(best.s, "name"),
          km: (best.d / 1000).toFixed(1),
          n: best.s.available,
        });
        select(best.s.id, false);
        map.fitBounds(L.latLngBounds([here, [best.s.lat, best.s.lng]]), { padding: [50, 50], maxZoom: 15 });
      },
      () => {
        nearOut.className = "alert nearest error";
        nearOut.textContent = S.t("near_error");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
})();
