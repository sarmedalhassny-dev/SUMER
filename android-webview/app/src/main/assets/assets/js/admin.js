/* SUMER admin dashboard. Talks to /api/admin/* using an HttpOnly session cookie. */
(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const view = $("#view");

  const esc = (v) =>
    String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (n) => new Intl.NumberFormat("en-US").format(n || 0);
  const date = (v) => {
    if (!v) return "—";
    const d = new Date(String(v).replace(" ", "T") + "Z");
    return isNaN(d) ? v : d.toLocaleString("ar-IQ", { dateStyle: "medium", timeStyle: "short", numberingSystem: "latn" });
  };

  const LABELS = {
    pending: "قيد المراجعة", verified: "موثّق", blocked: "موقوف", active: "فعّال", cancelled: "ملغى", expired: "منتهي",
    approved: "مقبولة", rejected: "مرفوضة", new: "جديد", contacted: "تم التواصل", closed: "مغلق",
    national: "البطاقة الوطنية", passport: "جواز السفر", driver: "إجازة السوق",
    zaincash: "زين كاش", qicard: "كي كارد", fib: "FIB", visa: "Visa/Mastercard", cash: "نقدًا",
    business: "شركات", contact: "تواصل",
  };
  const TONE = { pending: "warn", new: "warn", verified: "ok", active: "ok", approved: "ok", closed: "info", contacted: "info", blocked: "bad", cancelled: "bad", expired: "bad", rejected: "bad" };
  const pill = (s) => '<span class="pill ' + (TONE[s] || "") + '">' + esc(LABELS[s] || s) + "</span>";

  async function api(path, opts) {
    opts = Object.assign({ method: "GET", headers: {}, credentials: "same-origin" }, opts || {});
    if (opts.body && typeof opts.body !== "string") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    const data = (res.headers.get("content-type") || "").includes("json") ? await res.json().catch(() => null) : null;
    if (res.status === 401 && !path.endsWith("/login")) {
      showScreen("login");
      throw new Error("unauthenticated");
    }
    if (!res.ok) {
      const err = new Error((data && data.title) || "HTTP " + res.status);
      err.status = res.status;
      err.errors = data && data.errors;
      throw err;
    }
    return data;
  }

  let toastTimer;
  function toast(msg, kind) {
    let el = $(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.className = "toast " + (kind || "");
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
  }

  function showScreen(name) {
    $$("[data-screen]").forEach((el) => (el.hidden = el.dataset.screen !== name));
  }

  function table(columns, rows, empty) {
    if (!rows.length) return '<div class="table-wrap"><div class="empty">' + (empty || "لا توجد بيانات.") + "</div></div>";
    return (
      '<div class="table-wrap"><table><thead><tr>' +
      columns.map((c) => "<th>" + c.label + "</th>").join("") +
      "</tr></thead><tbody>" +
      rows.map((r) => "<tr>" + columns.map((c) => "<td" + (c.wrap ? ' class="wrap"' : "") + ">" + c.render(r) + "</td>").join("") + "</tr>").join("") +
      "</tbody></table></div>"
    );
  }

  function statusSelect(kind, id, current, options) {
    return (
      '<select data-status-change="' + kind + '" data-id="' + id + '">' +
      options.map((o) => '<option value="' + o + '"' + (o === current ? " selected" : "") + ">" + esc(LABELS[o] || o) + "</option>").join("") +
      "</select>"
    );
  }

  function head(title, extra) {
    return '<div class="content-head"><h1>' + title + "</h1><div>" + (extra || "") + "</div></div>";
  }

  async function refreshCounts() {
    try {
      const s = await api("/api/admin/stats");
      $$("[data-count]").forEach((el) => (el.textContent = s[el.dataset.count] ? s[el.dataset.count] : ""));
      return s;
    } catch (e) {
      return null;
    }
  }

  /* ---------- Views ---------- */
  const VIEWS = {
    async overview() {
      const s = await refreshCounts();
      if (!s) return;
      const days = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        const hit = s.signupsByDay.find((x) => x.day === d);
        days.push({ day: d.slice(5), count: hit ? hit.count : 0 });
      }
      const max = Math.max(1, ...days.map((d) => d.count));
      view.innerHTML =
        head("نظرة عامة") +
        '<div class="kpis">' +
        [
          ["إجمالي المستخدمين", s.users],
          ["بانتظار التحقق", s.usersPending],
          ["اشتراكات فعّالة", s.subscriptionsActive],
          ["اشتراكات قيد المراجعة", s.subscriptionsPending],
          ["وثائق بانتظار المراجعة", s.documentsPending],
          ["طلبات شركات جديدة", s.leadsNew],
          ["مناطق خدمة فعّالة", s.zonesActive],
          ["سكوترات متاحة", s.scootersAvailable],
          ["رحلات اليوم", s.ridesToday],
          ["محطات شواحن فعّالة", s.stationsActive],
          ["شواحن متاحة بالمحطات", s.powerbanksAvailable],
          ["شواحن مستأجرة الآن", s.chargersActive],
          ["إيراد شهري متوقع (د.ع)", num(s.monthlyRevenueIqd)],
        ]
          .map((k) => '<div class="kpi"><span>' + k[0] + "</span><strong>" + (typeof k[1] === "number" ? num(k[1]) : k[1]) + "</strong></div>")
          .join("") +
        "</div>" +
        '<div class="panel"><h3 style="font-size:1rem">التسجيلات خلال آخر 14 يومًا</h3>' +
        '<div class="bars">' + days.map((d) => '<div style="height:' + (d.count / max) * 100 + '%"><span>' + (d.count || "") + "</span></div>").join("") + "</div>" +
        '<div class="bars-labels">' + days.map((d) => "<span>" + d.day + "</span>").join("") + "</div></div>";
    },

    async users() {
      view.innerHTML =
        head("المستخدمون") +
        '<div class="toolbar"><input class="input" type="search" placeholder="بحث بالاسم أو الهاتف أو البريد" data-search /></div><div data-list></div>';
      const load = async (q) => {
        const rows = await api("/api/admin/users?q=" + encodeURIComponent(q || ""));
        $("[data-list]").innerHTML = table(
          [
            { label: "#", render: (r) => r.id },
            { label: "الاسم", render: (r) => esc(r.fullName) },
            { label: "الهاتف", render: (r) => '<span class="ltr">' + esc(r.phone) + "</span>" },
            { label: "البريد", render: (r) => '<span class="latin">' + esc(r.email) + "</span>" },
            { label: "آخر خطة", render: (r) => esc(r.lastPlan || "—") },
            { label: "وثائق", render: (r) => r.documents },
            { label: "الحالة", render: (r) => statusSelect("users", r.id, r.status, ["pending", "verified", "blocked"]) },
            { label: "التسجيل", render: (r) => date(r.createdAt) },
            { label: "", render: (r) => '<button class="btn btn-outline btn-sm" data-delete-user="' + r.id + '">حذف</button>' },
          ],
          rows,
          "لا يوجد مستخدمون بعد."
        );
      };
      let timer;
      $("[data-search]").addEventListener("input", (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => load(e.target.value), 250);
      });
      await load("");
    },

    async subscriptions() {
      await filteredList("الاشتراكات", "/api/admin/subscriptions", ["", "pending", "active", "cancelled", "expired"], (rows) =>
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "المشترك", render: (r) => esc(r.fullName) + '<br><small class="ltr muted">' + esc(r.phone) + "</small>" },
            { label: "الخطة", render: (r) => esc(r.planNameAr) + '<br><small class="muted">' + num(r.priceIqd) + " د.ع</small>" },
            { label: "الدفع", render: (r) => esc(LABELS[r.paymentMethod] || r.paymentMethod) },
            { label: "الحالة", render: (r) => statusSelect("subscriptions", r.id, r.status, ["pending", "active", "cancelled", "expired"]) },
            { label: "الفترة", render: (r) => (r.startsAt ? date(r.startsAt) + "<br>← " + date(r.endsAt) : "—") },
            { label: "الطلب", render: (r) => date(r.createdAt) },
          ],
          rows,
          "لا توجد اشتراكات."
        )
      );
    },

    async documents() {
      await filteredList("وثائق التحقق", "/api/admin/documents", ["pending", "", "approved", "rejected"], (rows) =>
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "المستخدم", render: (r) => esc(r.fullName) + '<br><small class="ltr muted">' + esc(r.phone) + "</small>" },
            { label: "النوع", render: (r) => esc(LABELS[r.docType]) },
            { label: "الملف", render: (r) => '<a href="/api/admin/documents/' + r.id + '/file" target="_blank" rel="noopener">' + esc(r.originalName) + "</a><br><small class='muted latin'>" + Math.round(r.sizeBytes / 1024) + " KB</small>" },
            { label: "الحالة", render: (r) => pill(r.status) },
            { label: "الرفع", render: (r) => date(r.createdAt) },
            {
              label: "إجراء",
              render: (r) =>
                '<button class="btn btn-gold btn-sm" data-doc="' + r.id + '" data-to="approved">قبول</button> ' +
                '<button class="btn btn-outline btn-sm" data-doc="' + r.id + '" data-to="rejected">رفض</button>',
            },
          ],
          rows,
          "لا توجد وثائق بهذه الحالة."
        )
      );
    },

    async leads() {
      await filteredList("طلبات الشركات والتواصل", "/api/admin/leads", ["", "new", "contacted", "closed"], (rows) =>
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "الاسم", render: (r) => esc(r.name) + (r.company ? '<br><small class="muted">' + esc(r.company) + "</small>" : "") },
            { label: "التواصل", render: (r) => '<a class="ltr" href="tel:' + esc(r.phone) + '">' + esc(r.phone) + "</a>" + (r.email ? '<br><small class="latin">' + esc(r.email) + "</small>" : "") },
            { label: "الأسطول", render: (r) => esc(r.fleetSize || "—") },
            { label: "ملاحظات", wrap: true, render: (r) => esc(r.message || "—") },
            { label: "الحالة", render: (r) => statusSelect("leads", r.id, r.status, ["new", "contacted", "closed"]) },
            { label: "التاريخ", render: (r) => date(r.createdAt) },
            { label: "", render: (r) => '<button class="btn btn-outline btn-sm" data-delete-lead="' + r.id + '">حذف</button>' },
          ],
          rows,
          "لا توجد طلبات."
        )
      );
    },

    async zones() {
      view.innerHTML =
        head("مناطق الخدمة", '<button class="btn btn-gold btn-sm" data-zone-new>منطقة جديدة</button>') +
        '<p class="muted">ارسم حدود المنطقة على الخريطة (مضلع أو مستطيل)، ثم احفظ. المناطق الفعّالة تظهر مباشرة في صفحة «مناطق الخدمة».</p>' +
        '<div class="zones-grid"><div data-zone-list></div><div class="panel" style="margin:0;padding:8px"><div id="zone-map"></div></div></div>';

      let zones = await api("/api/admin/zones");
      let selected = null;
      const map = L.map("zone-map").setView([33.3128, 44.3615], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
      const drawn = new L.FeatureGroup().addTo(map);
      const others = new L.FeatureGroup().addTo(map);
      map.addControl(
        new L.Control.Draw({
          position: "topright",
          draw: { polygon: { allowIntersection: false, showArea: true }, rectangle: true, polyline: false, circle: false, circlemarker: false, marker: false },
          edit: { featureGroup: drawn },
        })
      );
      const style = { color: "#a97a2c", weight: 2, fillColor: "#d4a24c", fillOpacity: 0.2 };
      const selStyle = { color: "#5f9a35", weight: 3, fillColor: "#7bc043", fillOpacity: 0.3 };

      function drawAll() {
        drawn.clearLayers();
        others.clearLayers();
        zones.forEach((z) => {
          if (!z.geojson) return;
          const layer = L.geoJSON(JSON.parse(z.geojson), { style: z.id === selected ? selStyle : style });
          if (z.id === selected) layer.eachLayer((l) => drawn.addLayer(l));
          else {
            layer.bindTooltip(z.nameAr);
            layer.on("click", () => select(z.id));
            others.addLayer(layer);
          }
        });
      }

      function list() {
        $("[data-zone-list]").innerHTML = zones.length
          ? zones
              .map(
                (z) =>
                  '<div class="zone-row' + (z.id === selected ? " active" : "") + '" data-zone="' + z.id + '">' +
                  '<input data-f="nameAr" value="' + esc(z.nameAr) + '" placeholder="الاسم بالعربية" />' +
                  '<input data-f="nameEn" value="' + esc(z.nameEn) + '" placeholder="English name" dir="ltr" />' +
                  '<input data-f="nameKu" value="' + esc(z.nameKu) + '" placeholder="ناوی کوردی" />' +
                  '<label class="checkbox" style="font-size:.85rem"><input type="checkbox" data-f="active"' + (z.active ? " checked" : "") + " /> فعّالة على الموقع</label>" +
                  '<div class="actions">' +
                  '<button class="btn btn-outline btn-sm" data-zone-select>' + (z.geojson ? "تعديل الحدود" : "ارسم الحدود") + "</button>" +
                  '<button class="btn btn-gold btn-sm" data-zone-save>حفظ</button>' +
                  '<button class="btn btn-outline btn-sm" data-zone-delete>حذف</button>' +
                  (z.geojson ? "" : ' <span class="pill warn">بدون حدود</span>') +
                  "</div></div>"
              )
              .join("")
          : '<div class="empty">لا توجد مناطق.</div>';
      }

      function select(id) {
        selected = id;
        list();
        drawAll();
        if (drawn.getLayers().length) map.fitBounds(drawn.getBounds(), { padding: [40, 40] });
        else toast("ارسم حدود المنطقة باستخدام أدوات الرسم في أعلى الخريطة.");
      }

      function currentGeo() {
        const layers = drawn.getLayers();
        if (!layers.length) return null;
        return layers[layers.length - 1].toGeoJSON();
      }

      map.on(L.Draw.Event.CREATED, (e) => {
        if (selected == null) {
          toast("اختر منطقة من القائمة أولًا أو أنشئ منطقة جديدة.", "error");
          return;
        }
        drawn.clearLayers();
        e.layer.setStyle && e.layer.setStyle(selStyle);
        drawn.addLayer(e.layer);
        toast("تم رسم الحدود. اضغط «حفظ» لتثبيتها.");
      });

      // Replace any handler left from a previous visit so actions don't fire twice.
      if (view._zoneHandler) view.removeEventListener("click", view._zoneHandler);
      view._zoneHandler = async (e) => {
        const row = e.target.closest("[data-zone]");
        const id = row ? Number(row.dataset.zone) : null;
        if (e.target.closest("[data-zone-new]")) {
          const res = await api("/api/admin/zones", { method: "POST", body: { nameAr: "منطقة جديدة", active: false } });
          zones = await api("/api/admin/zones");
          select(res.id);
        } else if (e.target.closest("[data-zone-select]")) {
          select(id);
        } else if (e.target.closest("[data-zone-save]")) {
          const body = {};
          $$("[data-f]", row).forEach((i) => (body[i.dataset.f] = i.type === "checkbox" ? i.checked : i.value));
          if (id === selected) {
            const geo = currentGeo();
            if (geo) body.geojson = geo;
          }
          await api("/api/admin/zones/" + id, { method: "PUT", body });
          zones = await api("/api/admin/zones");
          list();
          drawAll();
          toast("تم حفظ المنطقة.", "success");
        } else if (e.target.closest("[data-zone-delete]")) {
          if (!confirm("حذف هذه المنطقة نهائيًا؟")) return;
          await api("/api/admin/zones/" + id, { method: "DELETE" });
          zones = await api("/api/admin/zones");
          if (selected === id) selected = null;
          list();
          drawAll();
        }
      };
      view.addEventListener("click", view._zoneHandler);

      list();
      drawAll();
      const all = L.featureGroup([drawn, others]);
      if (all.getLayers().length && all.getBounds().isValid()) map.fitBounds(all.getBounds(), { padding: [30, 30] });
    },

    async kyc() {
      const DOC = { national: "البطاقة الوطنية", passport: "جواز السفر", driver: "إجازة السوق" };
      const V = { approved: ["مقبول", "ok"], review: ["مراجعة يدوية", "warn"], rejected: ["مرفوض", "bad"] };
      const AI = { approved: "الذكاء الاصطناعي: مقبول", needs_review: "الذكاء الاصطناعي: يحتاج مراجعة", rejected: "الذكاء الاصطناعي: مرفوض", unavailable: "الذكاء الاصطناعي غير مفعّل", error: "تعذّر فحص الذكاء الاصطناعي" };
      view.innerHTML =
        head("التوثيق (المستمسك + الصورة الحيّة)", '<select class="input" data-kyc-filter><option value="review">بانتظار المراجعة</option><option value="">الكل</option><option value="approved">مقبول</option><option value="rejected">مرفوض</option></select>') +
        '<p class="muted">الذكاء الاصطناعي يقرأ المستمسك ويتأكد إن الصورة حيّة. <b>مطابقة الوجه مع صورة المستمسك تتم هنا بالعين</b> — قارن الصورتين قبل القبول.</p><div data-kyc-list></div>';
      const load = async () => {
        const rows = await api("/api/admin/kyc?status=" + encodeURIComponent($("[data-kyc-filter]").value));
        $("[data-kyc-list]").innerHTML = rows.length
          ? rows.map((k) => {
              let ai = null;
              try { ai = k.aiJson ? JSON.parse(k.aiJson) : null; } catch (e) { ai = null; }
              const img = (w) => '<a href="/api/admin/kyc/' + k.id + "/" + w + '" target="_blank" rel="noopener"><img src="/api/admin/kyc/' + k.id + "/" + w + '" style="width:100%;height:170px;object-fit:cover;border-radius:12px;background:#111" alt="" /></a>';
              return (
                '<div class="panel" data-kyc="' + k.id + '"><div class="content-head" style="margin-bottom:10px"><h3 style="margin:0;font-size:1rem">' + esc(k.fullName) +
                ' <small class="ltr muted">' + esc(k.phone) + '</small></h3><span class="pill ' + V[k.status][1] + '">' + V[k.status][0] + "</span></div>" +
                '<div style="display:grid;grid-template-columns:repeat(' + (k.hasBack ? 3 : 2) + ',1fr);gap:10px">' + img("front") + (k.hasBack ? img("back") : "") + img("selfie") + "</div>" +
                '<p style="margin:10px 0 4px"><b>' + esc(DOC[k.docType] || k.docType) + "</b> · " + esc(AI[k.aiVerdict] || k.aiVerdict || "—") + " · " + date(k.createdAt) + "</p>" +
                (ai ? '<p class="muted" style="margin:0">الاسم المقروء: <b>' + esc(ai.full_name || "—") + "</b> · الرقم: " + esc(ai.document_number || "—") + " · الانتهاء: " + esc(ai.expiry_date || "—") +
                  " · تطابق الاسم: " + (ai.name_matches ? "✓" : "✗") + " · صورة حيّة: " + (ai.selfie_live ? "✓" : "✗") + (ai.issues && ai.issues.length ? " · ملاحظات: " + esc(ai.issues.join(", ")) : "") + "</p>" : "") +
                (k.reasonAr ? '<p class="muted" style="margin:4px 0 0">' + esc(k.reasonAr) + "</p>" : "") +
                '<div class="form-actions" style="justify-content:flex-start"><button class="btn btn-gold btn-sm" data-kyc-to="approved">قبول — الوجه مطابق</button> <button class="btn btn-outline btn-sm" data-kyc-to="rejected">رفض</button></div></div>'
              );
            }).join("")
          : '<div class="empty">لا توجد طلبات.</div>';
      };
      $("[data-kyc-filter]").addEventListener("change", load);
      if (view._kycHandler) view.removeEventListener("click", view._kycHandler);
      view._kycHandler = async (e) => {
        const b = e.target.closest("[data-kyc-to]");
        if (!b) return;
        try {
          await api("/api/admin/kyc/" + b.closest("[data-kyc]").dataset.kyc, { method: "PATCH", body: { status: b.dataset.kycTo } });
          toast(b.dataset.kycTo === "approved" ? "تم توثيق الحساب." : "تم رفض الطلب.", "success");
          refreshCounts();
          load();
        } catch (err) {
          toast("تعذّر التحديث.", "error");
        }
      };
      view.addEventListener("click", view._kycHandler);
      await load();
    },

    async parking() {
      const rows = await api("/api/admin/parking");
      const S = { approved: ["مقبول", "ok"], review: ["بانتظار المراجعة", "warn"], rejected: ["أُرسل رغم الرفض", "bad"] };
      view.innerHTML =
        head("صور ركن السكوترات") +
        '<p class="muted">كل رحلة تنتهي بصورة للسكوتر مربوط. الذكاء الاصطناعي يقيّم الصورة، والصور غير المقبولة تظهر هنا للمتابعة.</p>' +
        (rows.length
          ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px">' +
            rows.map((p) => {
              let ai = null;
              try { ai = p.aiJson ? JSON.parse(p.aiJson) : null; } catch (e) { ai = null; }
              return (
                '<div class="panel" style="margin:0;padding:10px"><a href="/api/admin/parking/' + p.id + '/photo" target="_blank" rel="noopener"><img src="/api/admin/parking/' + p.id + '/photo" alt="" style="width:100%;height:200px;object-fit:cover;border-radius:10px" /></a>' +
                '<p style="margin:8px 0 2px"><b class="latin">' + esc(p.scooterCode) + "</b> · " + esc(p.fullName) + ' <span class="pill ' + S[p.aiStatus][1] + '">' + S[p.aiStatus][0] + "</span></p>" +
                '<p class="muted" style="margin:0;font-size:.85rem">' + esc(p.zoneName || "بدون تحقق من المنطقة") + " · " + date(p.createdAt) + "</p>" +
                (ai ? '<p style="margin:6px 0 0;font-size:.85rem">' + esc(ai.reason_ar || "") + "</p>" : "") +
                "</div>"
              );
            }).join("") + "</div>"
          : '<div class="empty">لا توجد صور بعد.</div>');
    },

    async issues() {
      const K = { damaged: "تلف", battery: "البطارية", brakes: "الفرامل", lock: "القفل", parking: "ركن خاطئ", other: "أخرى" };
      const rows = await api("/api/admin/issues");
      view.innerHTML =
        head("بلاغات الأعطال") +
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "المبلّغ", render: (r) => esc(r.fullName || "—") + (r.phone ? '<br><small class="ltr muted">' + esc(r.phone) + "</small>" : "") },
            { label: "النوع", render: (r) => esc(K[r.kind] || r.kind) },
            { label: "السكوتر", render: (r) => '<span class="latin">' + esc(r.scooterCode || "—") + "</span>" },
            { label: "ملاحظة", wrap: true, render: (r) => esc(r.note || "—") },
            { label: "الحالة", render: (r) => statusSelect("issues", r.id, r.status, ["new", "contacted", "closed"]) },
            { label: "التاريخ", render: (r) => date(r.createdAt) },
          ],
          rows,
          "لا توجد بلاغات."
        );
    },

    async stations() {
      const VENUES = { mall: "مول", complex: "مجمع سكني", college: "جامعة / كلية", hospital: "مستشفى", government: "دائرة حكومية" };
      view.innerHTML =
        head("محطات الشواحن المحمولة", '<button class="btn btn-gold btn-sm" data-st-new>محطة جديدة</button>') +
        '<p class="muted">اسحب الدبوس على الخريطة لتغيير موقع المحطة، أو اضغط على الخريطة بعد «محطة جديدة» لتحديد مكانها. التعديلات تظهر مباشرة في الموقع والتطبيق.</p>' +
        '<div class="panel" style="padding:8px"><div id="st-admin-map" style="height:380px;border-radius:12px"></div></div>' +
        '<div data-st-list></div>';

      let stations = await api("/api/admin/stations");
      let placing = false;
      const map = L.map("st-admin-map").setView([33.31, 44.39], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
      const pins = L.featureGroup().addTo(map);

      function drawPins() {
        pins.clearLayers();
        stations.forEach((s) => {
          L.marker([s.lat, s.lng], { draggable: true, opacity: s.active ? 1 : 0.5, title: s.nameAr })
            .bindTooltip(s.nameAr + " — " + s.available + "/" + s.slotsTotal)
            .on("dragend", async (e) => {
              const p = e.target.getLatLng();
              await api("/api/admin/stations/" + s.id, { method: "PUT", body: { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) } });
              s.lat = p.lat;
              s.lng = p.lng;
              toast("تم تحديث موقع «" + s.nameAr + "».", "success");
            })
            .addTo(pins);
        });
      }

      function render() {
        $("[data-st-list]").innerHTML = table(
          [
            { label: "الرمز", render: (s) => '<span class="latin">' + esc(s.code) + "</span>" },
            { label: "الاسم", render: (s) => '<input class="input" data-f="nameAr" value="' + esc(s.nameAr) + '" style="min-width:180px" /><br><input class="input" data-f="nameEn" dir="ltr" value="' + esc(s.nameEn) + '" style="min-width:180px;margin-top:4px" />' },
            { label: "النوع", render: (s) => '<select class="input" data-f="venueType">' + Object.keys(VENUES).map((k) => '<option value="' + k + '"' + (k === s.venueType ? " selected" : "") + ">" + VENUES[k] + "</option>").join("") + "</select>" },
            { label: "متاح / السعة", render: (s) => '<input class="input" type="number" min="0" data-f="available" value="' + s.available + '" style="width:70px" /> / <input class="input" type="number" min="1" max="200" data-f="slotsTotal" value="' + s.slotsTotal + '" style="width:70px" />' },
            { label: "الدوام", render: (s) => '<input class="input" data-f="hours" dir="ltr" value="' + esc(s.hours) + '" style="width:120px" />' },
            { label: "فعّالة", render: (s) => '<input type="checkbox" data-f="active"' + (s.active ? " checked" : "") + " />" },
            { label: "", render: (s) => '<button class="btn btn-gold btn-sm" data-st-save>حفظ</button> <button class="btn btn-outline btn-sm" data-st-locate>على الخريطة</button> <button class="btn btn-outline btn-sm" data-st-del>حذف</button>' },
          ],
          stations,
          "لا توجد محطات."
        );
        $$("[data-st-list] tbody tr").forEach((tr, i) => (tr.dataset.id = stations[i].id));
      }

      async function reload() {
        stations = await api("/api/admin/stations");
        render();
        drawPins();
      }

      map.on("click", async (e) => {
        if (!placing) return;
        placing = false;
        map.getContainer().style.cursor = "";
        const name = prompt("اسم المحطة بالعربية:", "محطة جديدة");
        if (!name) return;
        try {
          await api("/api/admin/stations", { method: "POST", body: { nameAr: name, venueType: "mall", lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6), slotsTotal: 12, available: 6 } });
          toast("تمت إضافة المحطة. عدّل نوعها وتفاصيلها من الجدول.", "success");
          await reload();
        } catch (err) {
          toast("تعذّرت الإضافة.", "error");
        }
      });

      if (view._stHandler) view.removeEventListener("click", view._stHandler);
      view._stHandler = async (e) => {
        if (e.target.closest("[data-st-new]")) {
          placing = true;
          map.getContainer().style.cursor = "crosshair";
          toast("اضغط على الخريطة لتحديد مكان المحطة الجديدة.");
          return;
        }
        const tr = e.target.closest("tr[data-id]");
        if (!tr) return;
        const id = Number(tr.dataset.id);
        const s = stations.find((x) => x.id === id);
        try {
          if (e.target.closest("[data-st-save]")) {
            const body = {};
            $$("[data-f]", tr).forEach((i) => (body[i.dataset.f] = i.type === "checkbox" ? i.checked : i.type === "number" ? Number(i.value) : i.value));
            await api("/api/admin/stations/" + id, { method: "PUT", body });
            toast("تم حفظ المحطة.", "success");
            await reload();
          } else if (e.target.closest("[data-st-locate]")) {
            map.setView([s.lat, s.lng], 16);
            map.getContainer().scrollIntoView({ behavior: "smooth", block: "center" });
          } else if (e.target.closest("[data-st-del]")) {
            if (!confirm("حذف المحطة «" + s.nameAr + "»؟")) return;
            const res = await api("/api/admin/stations/" + id, { method: "DELETE" });
            toast(res.deactivated ? "للمحطة سجل إيجارات، فتم إيقافها بدل حذفها." : "تم حذف المحطة.", "success");
            await reload();
          }
        } catch (err) {
          toast("تعذّر تنفيذ العملية.", "error");
        }
      };
      view.addEventListener("click", view._stHandler);

      render();
      drawPins();
      if (pins.getLayers().length) map.fitBounds(pins.getBounds(), { padding: [30, 30] });
    },

    async fleet() {
      const [scooters, rides, rentals] = await Promise.all([
        api("/api/admin/scooters"),
        api("/api/admin/rides"),
        api("/api/admin/charger-rentals"),
      ]);
      const ST = { available: ["متاح", "ok"], in_use: ["بالرحلة", "info"], maintenance: ["صيانة", "bad"], ended: ["منتهية", "info"], active: ["جارية", "ok"], returned: ["مُرجَع", "info"] };
      const tag = (s) => '<span class="pill ' + ((ST[s] || [])[1] || "") + '">' + ((ST[s] || [])[0] || esc(s)) + "</span>";
      const mins = (m) => (m == null ? "—" : num(m) + " د");
      const iqd = (v) => (v == null ? "—" : num(v) + " د.ع");
      view.innerHTML =
        head("الأسطول والرحلات") +
        '<h3 style="font-size:1rem">آخر الرحلات</h3>' +
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "الراكب", render: (r) => esc(r.fullName) + '<br><small class="ltr muted">' + esc(r.phone) + "</small>" },
            { label: "السكوتر", render: (r) => '<span class="latin">' + esc(r.scooterCode) + "</span>" },
            { label: "الخطة", render: (r) => esc(r.planCode) },
            { label: "الحالة", render: (r) => tag(r.status) },
            { label: "البداية", render: (r) => date(r.startedAt) },
            { label: "المدة", render: (r) => mins(r.minutes) },
            { label: "المبلغ", render: (r) => iqd(r.costIqd) },
          ],
          rides.slice(0, 50),
          "لا توجد رحلات بعد."
        ) +
        '<h3 style="font-size:1rem;margin-top:28px">إيجارات الشواحن</h3>' +
        table(
          [
            { label: "#", render: (r) => r.id },
            { label: "المستأجر", render: (r) => esc(r.fullName) + '<br><small class="ltr muted">' + esc(r.phone) + "</small>" },
            { label: "من", render: (r) => esc(r.stationNameAr) },
            { label: "أُرجع إلى", render: (r) => esc(r.returnNameAr || "—") },
            { label: "الحالة", render: (r) => tag(r.status) },
            { label: "البداية", render: (r) => date(r.startedAt) },
            { label: "المدة", render: (r) => mins(r.minutes) },
            { label: "المبلغ", render: (r) => iqd(r.costIqd) },
          ],
          rentals.slice(0, 50),
          "لا توجد إيجارات بعد."
        ) +
        '<h3 style="font-size:1rem;margin-top:28px">السكوترات (' + scooters.length + ")</h3>" +
        table(
          [
            { label: "الرمز", render: (s) => '<span class="latin">' + esc(s.code) + "</span>" },
            { label: "البطارية", render: (s) => '<span class="latin">' + s.battery + "%</span>" },
            { label: "الحالة", render: (s) => tag(s.status) },
            {
              label: "",
              render: (s) =>
                s.status === "in_use"
                  ? ""
                  : '<button class="btn btn-outline btn-sm" data-scooter="' + s.id + '" data-to="' + (s.status === "maintenance" ? "available" : "maintenance") + '">' +
                    (s.status === "maintenance" ? "إرجاع للخدمة" : "إرسال للصيانة") + "</button>" +
                    (s.battery < 100 ? ' <button class="btn btn-outline btn-sm" data-scooter="' + s.id + '" data-charge>شحن 100%</button>' : ""),
            },
            { label: "آخر تحديث", render: (s) => date(s.updatedAt) },
          ],
          scooters,
          "لا توجد سكوترات."
        );
      if (view._fleetHandler) view.removeEventListener("click", view._fleetHandler);
      view._fleetHandler = async (e) => {
        const b = e.target.closest("[data-scooter]");
        if (!b) return;
        try {
          await api("/api/admin/scooters/" + b.dataset.scooter, { method: "PATCH", body: b.hasAttribute("data-charge") ? { battery: 100 } : { status: b.dataset.to } });
          toast("تم التحديث.", "success");
          go("fleet");
        } catch (err) {
          toast("تعذّر التحديث.", "error");
        }
      };
      view.addEventListener("click", view._fleetHandler);
    },

    async plans() {
      const plans = await api("/api/admin/plans");
      view.innerHTML =
        head("الخطط والأسعار") +
        '<p class="muted">الأسعار بالدينار العراقي وتظهر فورًا في الصفحة الرئيسية وصفحة الاشتراك. اترك الحقل فارغًا لعدم تغييره.</p>' +
        plans
          .map(
            (p) =>
              '<form class="panel" data-plan="' + esc(p.code) + '">' +
              '<div class="content-head" style="margin-bottom:12px"><h3 style="margin:0;font-size:1.05rem">' + esc(p.nameAr) + ' <small class="muted latin">(' + esc(p.code) + ")</small></h3>" +
              '<div style="display:flex;gap:14px"><label class="checkbox"><input type="checkbox" name="active"' + (p.active ? " checked" : "") + " /> فعّالة</label>" +
              '<label class="checkbox"><input type="checkbox" name="featured"' + (p.featured ? " checked" : "") + " /> مميزة</label></div></div>" +
              '<div class="plan-edit">' +
              field("priceIqd", "السعر الشهري", p.priceIqd, "number") +
              field("unlockFeeIqd", "رسوم الفتح", p.unlockFeeIqd, "number") +
              field("perMinuteIqd", "سعر الدقيقة", p.perMinuteIqd, "number") +
              field("nameAr", "الاسم (عربي)", p.nameAr) +
              field("nameEn", "Name (EN)", p.nameEn) +
              field("nameKu", "ناو (کوردی)", p.nameKu) +
              "</div>" +
              '<div class="plan-edit mt-2">' +
              area("descAr", "الوصف (عربي)", p.descAr) +
              area("descEn", "Description (EN)", p.descEn) +
              area("descKu", "وەسف (کوردی)", p.descKu) +
              "</div>" +
              '<div class="form-actions"><button class="btn btn-gold btn-sm" type="submit">حفظ الخطة</button></div></form>'
          )
          .join("");
      $$("[data-plan]").forEach((form) =>
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const body = { active: form.active.checked, featured: form.featured.checked };
          ["priceIqd", "unlockFeeIqd", "perMinuteIqd"].forEach((k) => {
            if (fd.get(k) !== "") body[k] = Number(fd.get(k));
          });
          ["nameAr", "nameEn", "nameKu", "descAr", "descEn", "descKu"].forEach((k) => (body[k] = fd.get(k)));
          try {
            await api("/api/admin/plans/" + form.dataset.plan, { method: "PUT", body });
            toast("تم حفظ الخطة.", "success");
          } catch (err) {
            toast("تعذّر الحفظ: " + err.message, "error");
          }
        })
      );
      function field(name, label, value, type) {
        return '<div class="field"><label>' + label + '</label><input name="' + name + '" type="' + (type || "text") + '" value="' + esc(value == null ? "" : value) + '" /></div>';
      }
      function area(name, label, value) {
        return '<div class="field"><label>' + label + '</label><textarea name="' + name + '" rows="2">' + esc(value) + "</textarea></div>";
      }
    },

    async settings() {
      const s = await api("/api/admin/settings");
      const groups = [
        ["التواصل", [["support_email", "بريد الدعم"], ["support_phone", "هاتف الدعم"], ["whatsapp", "رقم واتساب (دولي)"]]],
        ["روابط التطبيق", [["app_store_url", "رابط App Store"], ["play_store_url", "رابط Google Play"]]],
        ["التواصل الاجتماعي", [["instagram_url", "Instagram"], ["linkedin_url", "LinkedIn"], ["x_url", "X"]]],
        ["أسعار الشواحن المحمولة (د.ع)", [["charger_free_minutes", "دقائق مجانية"], ["charger_hour_iqd", "سعر الساعة"], ["charger_day_cap_iqd", "الحد الأقصى باليوم"], ["charger_deposit_iqd", "الرصيد المطلوب بالمحفظة"]]],
        ["أرقام الصفحة الرئيسية", [["stat_trips", "عدد الرحلات"], ["stat_satisfaction", "نسبة الرضا"], ["stat_arrival_min", "دقائق الوصول"], ["max_speed_kmh", "السرعة القصوى (كم/س)"], ["range_km", "المدى (كم)"], ["min_age", "العمر الأدنى"]]],
      ];
      view.innerHTML =
        head("إعدادات الموقع") +
        '<form id="settings-form">' +
        groups
          .map(
            (g) =>
              '<div class="panel"><h3 style="font-size:1rem">' + g[0] + '</h3><div class="form-grid">' +
              g[1]
                .map(
                  (f) =>
                    '<div class="field"><label for="s-' + f[0] + '">' + f[1] + '</label><input id="s-' + f[0] + '" name="' + f[0] + '" value="' + esc(s[f[0]]) + '"' +
                    (f[0].endsWith("_url") || f[0].includes("email") ? ' dir="ltr"' : "") + ' /><span class="error"></span></div>'
                )
                .join("") +
              "</div></div>"
          )
          .join("") +
        '<div class="form-actions"><button class="btn btn-gold" type="submit">حفظ الإعدادات</button></div></form>';
      $("#settings-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        $$(".field", form).forEach((f) => f.classList.remove("invalid"));
        try {
          await api("/api/admin/settings", { method: "PUT", body: Object.fromEntries(new FormData(form).entries()) });
          toast("تم حفظ الإعدادات.", "success");
        } catch (err) {
          Object.keys(err.errors || {}).forEach((k) => {
            const f = form.querySelector('[name="' + k + '"]').closest(".field");
            f.classList.add("invalid");
            f.querySelector(".error").textContent = "رابط غير صالح — يجب أن يبدأ بـ https://";
          });
          toast("تعذّر الحفظ.", "error");
        }
      });
    },

    async account() {
      const me = await api("/api/admin/me");
      view.innerHTML =
        head("حساب المدير") +
        '<form class="panel" id="pw-form" style="max-width:520px"><p>المستخدم: <b class="latin">' + esc(me.username) + "</b></p>" +
        '<div class="field"><label>كلمة المرور الحالية</label><input type="password" name="currentPassword" autocomplete="current-password" required /><span class="error"></span></div>' +
        '<div class="field mt-2"><label>كلمة المرور الجديدة (10 أحرف على الأقل)</label><input type="password" name="newPassword" autocomplete="new-password" minlength="10" required /><span class="error"></span></div>' +
        '<div class="form-actions"><button class="btn btn-gold" type="submit">تغيير كلمة المرور</button></div></form>';
      $("#pw-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await api("/api/admin/password", { method: "POST", body: Object.fromEntries(new FormData(e.currentTarget).entries()) });
          e.currentTarget.reset();
          toast("تم تغيير كلمة المرور. احذف ملف admin-initial-password.txt إن كان موجودًا.", "success");
        } catch (err) {
          toast(err.errors && err.errors.currentPassword ? "كلمة المرور الحالية غير صحيحة." : "كلمة المرور الجديدة قصيرة.", "error");
        }
      });
    },
  };

  async function filteredList(title, url, statuses, render) {
    view.innerHTML =
      head(title) +
      '<div class="toolbar"><select class="input" data-filter>' +
      statuses.map((s) => '<option value="' + s + '">' + (s ? LABELS[s] : "الكل") + "</option>").join("") +
      "</select></div><div data-list></div>";
    const load = async () => {
      const rows = await api(url + "?status=" + encodeURIComponent($("[data-filter]").value));
      $("[data-list]").innerHTML = render(rows);
    };
    $("[data-filter]").addEventListener("change", load);
    view._reload = load;
    await load();
  }

  /* ---------- Global actions ---------- */
  view.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-status-change]");
    if (!sel) return;
    try {
      await api("/api/admin/" + sel.dataset.statusChange + "/" + sel.dataset.id, { method: "PATCH", body: { status: sel.value } });
      toast("تم تحديث الحالة.", "success");
      refreshCounts();
    } catch (err) {
      toast("تعذّر التحديث.", "error");
    }
  });

  view.addEventListener("click", async (e) => {
    const doc = e.target.closest("[data-doc]");
    const delUser = e.target.closest("[data-delete-user]");
    const delLead = e.target.closest("[data-delete-lead]");
    try {
      if (doc) {
        await api("/api/admin/documents/" + doc.dataset.doc, { method: "PATCH", body: { status: doc.dataset.to } });
        toast(doc.dataset.to === "approved" ? "تم قبول الوثيقة وتوثيق الحساب." : "تم رفض الوثيقة.", "success");
        refreshCounts();
        view._reload && view._reload();
      } else if (delUser) {
        if (!confirm("حذف المستخدم وكل بياناته ووثائقه نهائيًا؟")) return;
        await api("/api/admin/users/" + delUser.dataset.deleteUser, { method: "DELETE" });
        delUser.closest("tr").remove();
        refreshCounts();
      } else if (delLead) {
        if (!confirm("حذف هذا الطلب؟")) return;
        await api("/api/admin/leads/" + delLead.dataset.deleteLead, { method: "DELETE" });
        delLead.closest("tr").remove();
        refreshCounts();
      }
    } catch (err) {
      toast("تعذّر تنفيذ العملية.", "error");
    }
  });

  async function go(name) {
    if (!VIEWS[name]) name = "overview";
    $$("[data-nav]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.nav === name)));
    view._reload = null;
    view.innerHTML = '<div class="skeleton"></div>';
    if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
    try {
      await VIEWS[name]();
    } catch (err) {
      if (err.message !== "unauthenticated") view.innerHTML = '<div class="alert error">تعذّر تحميل البيانات: ' + esc(err.message) + "</div>";
    }
  }

  $$("[data-nav]").forEach((b) => b.addEventListener("click", () => go(b.dataset.nav)));

  $("[data-logout]").addEventListener("click", async () => {
    await api("/api/admin/logout", { method: "POST" }).catch(() => {});
    showScreen("login");
  });

  $("#admin-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const status = $("[data-status]", form);
    status.className = "alert";
    status.textContent = "";
    try {
      await api("/api/admin/login", { method: "POST", body: Object.fromEntries(new FormData(form).entries()) });
      form.reset();
      start();
    } catch (err) {
      status.className = "alert error";
      status.textContent = err.status === 429 ? "محاولات كثيرة، انتظر دقيقة." : err.status ? "بيانات الدخول غير صحيحة." : "تعذّر الاتصال بالخادم.";
    }
  });

  async function start() {
    showScreen("app");
    await go(location.hash.slice(1) || "overview");
    refreshCounts();
  }

  api("/api/admin/me")
    .then((me) => {
      // Local mode: opened on this computer, no login needed — hide sign-out and password screens.
      if (me && me.localMode) {
        $("[data-logout]").hidden = true;
        $('[data-nav="account"]').hidden = true;
      }
      return start();
    })
    .catch(() => showScreen("login"));
})();
