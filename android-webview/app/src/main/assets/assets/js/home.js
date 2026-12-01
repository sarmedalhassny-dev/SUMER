/* Home page: plans, zones and the business lead form. */
(function () {
  "use strict";
  const S = window.SUMER;

  // Used when the API is unreachable (e.g. the Android app offline).
  const FALLBACK_PLANS = [
    { code: "payg", featured: 0, subscribable: 0, priceIqd: null, unlockFeeIqd: 1000, perMinuteIqd: 150,
      nameAr: "حسب الاستخدام", nameEn: "Pay as you go", nameKu: "بەپێی بەکارهێنان",
      descAr: "ادفع رسوم فتح بسيطة ثم حسب الدقائق فقط. مثالي للرحلات المتفرقة.",
      descEn: "A small unlock fee, then pay per minute. Ideal for occasional rides.",
      descKu: "کرێی کردنەوەیەکی کەم، پاشان بەپێی خولەک. گونجاو بۆ گەشتی کاتی." },
    { code: "monthly", featured: 0, subscribable: 1, priceIqd: 12000, unlockFeeIqd: 0, perMinuteIqd: 100, period: "month",
      nameAr: "الخطة الشهرية", nameEn: "Monthly plan", nameKu: "پلانی مانگانە",
      descAr: "فتح مجاني لكل رحلة وسعر دقيقة مخفّض طوال الشهر.",
      descEn: "Free unlocks on every ride and a discounted per-minute rate all month.",
      descKu: "کردنەوەی بەخۆڕایی و نرخی خولەکی داشکاو بۆ هەموو مانگ." },
    { code: "unlimited", featured: 1, subscribable: 1, priceIqd: 25000, unlockFeeIqd: 0, perMinuteIqd: 0, period: "month",
      nameAr: "بلا حدود", nameEn: "Unlimited", nameKu: "بێ سنوور",
      descAr: "رحلات غير محدودة داخل مناطق الخدمة حتى 45 دقيقة للرحلة الواحدة.",
      descEn: "Unlimited rides inside service zones, up to 45 minutes per ride.",
      descKu: "گەشتی بێ سنوور لە ناوچەکانی خزمەتگوزاری تا 45 خولەک بۆ هەر گەشتێک." },
    { code: "business", featured: 0, subscribable: 0, priceIqd: null,
      nameAr: "للشركات", nameEn: "Business", nameKu: "بۆ کۆمپانیاکان",
      descAr: "أسطول مخصص، فاتورة شهرية موحدة، ولوحة تحكم وتقارير.",
      descEn: "Dedicated fleet, one monthly invoice, dashboard and reports.",
      descKu: "فلیتی تایبەت، یەک پسوولەی مانگانە، داشبۆرد و ڕاپۆرت." },
  ];

  let plans = FALLBACK_PLANS;
  let zones = null;

  function planCard(p) {
    const e = S.escapeHtml;
    let price, fine, cta;
    if (p.priceIqd) {
      price = "<strong>" + S.formatNumber(p.priceIqd) + "</strong><span>" + e(S.t("currency")) + " / " + e(S.t("per_month")) + "</span>";
      fine = p.perMinuteIqd ? S.t("plan_fine_minute", { n: S.formatNumber(p.perMinuteIqd) }) : S.t("plan_fine_unlimited");
      cta = '<a class="btn ' + (p.featured ? "btn-gold" : "btn-outline") + ' btn-block" href="subscribe.html?plan=' + e(p.code) + '">' + e(S.t("plan_cta_subscribe")) + "</a>";
    } else if (p.unlockFeeIqd != null) {
      price = "<strong>" + S.formatNumber(p.perMinuteIqd) + "</strong><span>" + e(S.t("currency")) + " / " + e(S.t("per_minute")) + "</span>";
      fine = S.t("plan_fine_unlock", { n: S.formatNumber(p.unlockFeeIqd) });
      cta = '<a class="btn btn-outline btn-block" href="#download">' + e(S.t("plan_cta_app")) + "</a>";
    } else {
      price = "<strong style=\"font-size:1.6rem\">" + e(S.t("plan_on_request")) + "</strong>";
      fine = S.t("plan_fine_business");
      cta = '<a class="btn btn-outline btn-block" href="#business">' + e(S.t("plan_cta_contact")) + "</a>";
    }
    return (
      '<article class="price-card' + (p.featured ? " featured" : "") + '">' +
      (p.featured ? '<span class="badge">' + e(S.t("plan_badge")) + "</span>" : "") +
      "<h3>" + e(S.localized(p, "name")) + "</h3>" +
      '<div class="price">' + price + "</div>" +
      "<p>" + e(S.localized(p, "desc")) + "</p>" +
      '<p class="fine">' + e(fine) + "</p>" +
      cta +
      "</article>"
    );
  }

  function renderPlans() {
    const host = document.querySelector("[data-plans]");
    if (host) host.innerHTML = plans.map(planCard).join("");
  }

  function renderZones() {
    const list = document.querySelector("[data-zone-list]");
    if (!zones || !list) return;
    list.innerHTML = zones.map((z) => '<li class="zone-chip">' + S.escapeHtml(S.localized(z, "name")) + "</li>").join("");
    const count = document.querySelector("[data-zone-count]");
    if (count) count.textContent = zones.length;
  }

  // ---- Trip cost calculator: monthly cost of each plan for the rider's habits ----
  const calc = document.querySelector("[data-calc]");
  function renderCalc() {
    if (!calc) return;
    const minutes = Number(calc.querySelector("#calc-min").value);
    const rides = Number(calc.querySelector("#calc-rides").value);
    calc.querySelector('[data-out="min"]').textContent = minutes;
    calc.querySelector('[data-out="rides"]').textContent = rides;
    const rows = plans
      .filter((p) => p.unlockFeeIqd != null || p.priceIqd)
      .map((p) => {
        const perRide = (p.unlockFeeIqd || 0) + (p.perMinuteIqd || 0) * minutes;
        return { plan: p, total: (p.priceIqd || 0) + perRide * rides };
      });
    if (!rows.length) return;
    const best = rows.reduce((a, b) => (b.total < a.total ? b : a));
    calc.querySelector("[data-calc-results]").innerHTML =
      rows
        .map(
          (r) =>
            '<div class="calc-row' + (r === best ? " best" : "") + '"><b>' + S.escapeHtml(S.localized(r.plan, "name")) +
            (r === best ? '<span class="tag">' + S.t("calc_best") + "</span>" : "") +
            "</b><strong>" + S.formatIqd(r.total) + "</strong></div>"
        )
        .join("") +
      '<p class="calc-note">' + S.t("calc_note") + "</p>";
  }
  if (calc) calc.querySelectorAll("input").forEach((i) => i.addEventListener("input", renderCalc));

  S.loadSite().then((site) => {
    if (site) {
      if (site.plans && site.plans.length) plans = site.plans;
      zones = site.zones || [];
    }
    renderPlans();
    renderZones();
    renderCalc();
  });
  document.addEventListener("sumer:lang", () => {
    renderPlans();
    renderZones();
    renderCalc();
  });

  // ---- 3D parallax: hero stage and tilt cards follow the pointer ----
  const fine = window.matchMedia && matchMedia("(pointer: fine)").matches;
  const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (fine && !calm) {
    const hero = document.querySelector("[data-hero]");
    const stage = document.querySelector("[data-stage]");
    if (hero && stage) {
      hero.addEventListener("pointermove", (e) => {
        const r = hero.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        stage.style.transform = "rotateY(" + x * 14 + "deg) rotateX(" + -y * 10 + "deg)";
      });
      hero.addEventListener("pointerleave", () => (stage.style.transform = ""));
    }
    document.querySelectorAll("[data-tilt]").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = "perspective(1000px) rotateY(" + x * 8 + "deg) rotateX(" + -y * 6 + "deg) scale(1.01)";
      });
      el.addEventListener("pointerleave", () => (el.style.transform = ""));
    });
  }

  // ---- Business lead form ----
  const form = document.getElementById("lead-form");
  if (form) {
    const status = form.querySelector("[data-form-status]");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      S.clearErrors(form);
      status.className = "alert";
      status.textContent = "";
      const data = Object.fromEntries(new FormData(form).entries());
      const local = {};
      if (!data.name || data.name.trim().length < 2) local.name = ["required"];
      if (!data.phone || data.phone.replace(/\D/g, "").length < 10) local.phone = ["phone"];
      if (Object.keys(local).length) return S.showErrors(form, local);

      const btn = form.querySelector("button[type=submit]");
      btn.classList.add("is-loading");
      try {
        await S.api("/api/leads", { method: "POST", body: Object.assign({ kind: "business" }, data) });
        form.reset();
        status.className = "alert success";
        status.textContent = S.t("lead_success");
      } catch (err) {
        S.showErrors(form, err.errors);
        status.className = "alert error";
        status.textContent = S.errorMessage(err);
      } finally {
        btn.classList.remove("is-loading");
      }
    });
  }
})();
