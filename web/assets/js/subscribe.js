/* Subscribe page: sign up, sign in, and the signed-in account view. */
(function () {
  "use strict";
  const S = window.SUMER;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const PAYMENT_METHODS = [
    { code: "zaincash", key: "pay_zaincash" },
    { code: "qicard", key: "pay_qicard" },
    { code: "fib", key: "pay_fib" },
    { code: "visa", key: "pay_visa" },
    { code: "cash", key: "pay_cash" },
  ];
  const FALLBACK_PLANS = [
    { code: "monthly", subscribable: 1, priceIqd: 12000, nameAr: "الخطة الشهرية", nameEn: "Monthly plan", nameKu: "پلانی مانگانە" },
    { code: "unlimited", subscribable: 1, featured: 1, priceIqd: 25000, nameAr: "بلا حدود", nameEn: "Unlimited", nameKu: "بێ سنوور" },
  ];

  let plans = FALLBACK_PLANS;
  let profile = null;
  const wanted = new URLSearchParams(location.search).get("plan");

  /* ---------- Rendering helpers ---------- */
  function renderChoices() {
    $$("[data-plan-choices]").forEach((host) => {
      const checked = (host.querySelector("input:checked") || {}).value || wanted || (plans.find((p) => p.featured) || plans[0] || {}).code;
      host.innerHTML = plans
        .map(
          (p) =>
            '<label class="choice"><input type="radio" name="plan" value="' + S.escapeHtml(p.code) + '"' + (p.code === checked ? " checked" : "") + " />" +
            '<span class="choice-body"><b>' + S.escapeHtml(S.localized(p, "name")) + "</b>" +
            '<span class="amount">' + S.formatIqd(p.priceIqd) + " / " + S.t("per_month") + "</span>" +
            (p.featured ? "<small>" + S.t("plan_badge") + "</small>" : "") +
            "</span></label>"
        )
        .join("");
    });
    $$("[data-payment-choices]").forEach((host) => {
      const checked = (host.querySelector("input:checked") || {}).value || "zaincash";
      host.innerHTML = PAYMENT_METHODS.map(
        (m) =>
          '<label class="choice"><input type="radio" name="paymentMethod" value="' + m.code + '"' + (m.code === checked ? " checked" : "") + " />" +
          '<span class="choice-body"><b>' + S.t(m.key) + "</b></span></label>"
      ).join("");
    });
  }

  function setProgress(step) {
    $$("[data-progress] li").forEach((li) => {
      const n = Number(li.dataset.step);
      li.classList.toggle("done", n < step);
      li.classList.toggle("current", n === step);
    });
  }

  function show(view) {
    $$("[data-view]").forEach((el) => (el.hidden = el.dataset.view !== view));
  }

  function setTab(tab) {
    $$("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    $("#signup-form").hidden = tab !== "signup";
    $("#login-form").hidden = tab !== "login";
  }

  function statusPill(kind, status) {
    const map = {
      user: { pending: "warn", verified: "ok", blocked: "bad" },
      sub: { pending: "warn", active: "ok", cancelled: "bad", expired: "bad" },
      doc: { pending: "warn", approved: "ok", rejected: "bad" },
    };
    return '<span class="pill ' + (map[kind][status] || "") + '">' + S.t(kind + "_" + status) + "</span>";
  }

  function renderAccount() {
    if (!profile) return;
    const u = profile.user;
    $("[data-acc-name]").textContent = u.fullName;
    $("[data-acc-phone]").textContent = u.phone;
    $("[data-acc-email]").textContent = u.email;
    $("[data-acc-since]").textContent = S.formatDate(u.createdAt);
    const st = $("[data-acc-status]");
    st.outerHTML = statusPill("user", u.status).replace('class="pill', 'data-acc-status class="pill');

    const current = profile.subscriptions.find((s) => s.status === "pending" || s.status === "active");
    const subHost = $("[data-acc-sub]");
    if (current) {
      subHost.innerHTML =
        '<dl class="kv">' +
        "<dt>" + S.t("acc_plan") + "</dt><dd>" + S.escapeHtml(S.localized(current, "planName")) + " — " + S.formatIqd(current.priceIqd || 0) + "</dd>" +
        "<dt>" + S.t("acc_status") + "</dt><dd>" + statusPill("sub", current.status) + "</dd>" +
        "<dt>" + S.t("sec_payment") + "</dt><dd>" + S.t("pay_" + current.paymentMethod) + "</dd>" +
        (current.endsAt ? "<dt>" + S.t("acc_ends") + "</dt><dd>" + S.formatDate(current.endsAt) + "</dd>" : "") +
        "</dl>" +
        (current.status === "pending" ? '<p class="alert info">' + S.t("acc_sub_pending_note") + "</p>" : "") +
        '<div class="form-actions"><button type="button" class="btn btn-outline btn-sm" data-cancel="' + current.id + '">' + S.t("acc_cancel") + "</button></div>";
      $("#resubscribe-form").hidden = true;
    } else {
      subHost.innerHTML = '<p class="muted">' + S.t("acc_no_sub") + "</p>";
      $("#resubscribe-form").hidden = false;
    }

    const docsHost = $("[data-acc-docs]");
    docsHost.innerHTML = profile.documents.length
      ? profile.documents
          .map(
            (d) =>
              '<div class="doc-row"><div><b>' + S.t("doc_" + d.docType) + '</b><br /><small class="muted">' +
              S.escapeHtml(d.originalName) + " · " + S.formatDate(d.createdAt) + "</small></div>" + statusPill("doc", d.status) + "</div>"
          )
          .join("")
      : "";
    const approved = profile.documents.some((d) => d.status === "approved");
    $("#doc-form").hidden = approved;

    setProgress(u.status === "verified" ? 4 : profile.documents.length ? 3 : current ? 3 : 2);
  }

  /* ---------- Data ---------- */
  async function refreshProfile() {
    try {
      profile = await S.api("/api/me");
      show("account");
      renderAccount();
    } catch (err) {
      profile = null;
      show("auth");
      setProgress(1);
      if (err.status === 0) {
        const s = $("#signup-form [data-status]");
        s.className = "alert error";
        s.textContent = S.t("err_offline_signup");
      }
    }
  }

  S.loadSite().then((site) => {
    const subscribable = ((site && site.plans) || []).filter((p) => p.subscribable && p.active);
    if (subscribable.length) plans = subscribable;
    renderChoices();
  });
  renderChoices();
  setTab(location.hash === "#login" ? "login" : "signup");
  refreshProfile();

  document.addEventListener("sumer:lang", () => {
    renderChoices();
    renderAccount();
  });
  window.addEventListener("hashchange", () => {
    if (location.hash === "#login" || location.hash === "#signup") setTab(location.hash.slice(1));
  });
  $$("[data-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));

  /* ---------- Forms ---------- */
  async function submit(form, run) {
    const status = $("[data-status]", form);
    const btn = $("button[type=submit]", form);
    S.clearErrors(form);
    status.className = "alert";
    status.textContent = "";
    btn.classList.add("is-loading");
    try {
      await run();
    } catch (err) {
      S.showErrors(form, err.errors);
      status.className = "alert error";
      status.textContent = S.errorMessage(err);
    } finally {
      btn.classList.remove("is-loading");
    }
  }

  $("#signup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form).entries());
    const local = {};
    if (!d.fullName || d.fullName.trim().length < 3) local.fullName = ["required"];
    if (!d.phone || d.phone.replace(/\D/g, "").length < 10) local.phone = ["phone"];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(d.email || "")) local.email = ["email"];
    if ((d.password || "").length < 8) local.password = ["password"];
    if (d.password !== d.confirm) local.confirm = ["mismatch"];
    if (!d.acceptTerms) local.terms = ["required"];
    if (Object.keys(local).length) {
      S.clearErrors(form);
      return S.showErrors(form, local);
    }
    submit(form, async () => {
      profile = await S.api("/api/auth/register", {
        method: "POST",
        body: {
          fullName: d.fullName, phone: d.phone, email: d.email, password: d.password,
          plan: d.plan, paymentMethod: d.paymentMethod, acceptTerms: true,
        },
      });
      show("account");
      renderAccount();
      S.toast(S.t("signup_success"), "success");
      document.getElementById("account").scrollIntoView({ behavior: "smooth" });
    });
  });

  $("#login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form).entries());
    submit(form, async () => {
      profile = await S.api("/api/auth/login", { method: "POST", body: { identity: d.identity, password: d.password } });
      show("account");
      renderAccount();
      S.toast(S.t("login_success"), "success");
    });
  });

  $("#resubscribe-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form).entries());
    submit(form, async () => {
      profile = await S.api("/api/me/subscriptions", { method: "POST", body: { plan: d.plan, paymentMethod: d.paymentMethod } });
      renderAccount();
      S.toast(S.t("sub_requested"), "success");
    });
  });

  $("#doc-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const file = form.file.files[0];
    if (!file) return S.showErrors(form, { file: ["required"] });
    if (file.size > 5 * 1024 * 1024) return S.showErrors(form, { file: ["too_large"] });
    submit(form, async () => {
      profile = await S.api("/api/me/documents", { method: "POST", body: new FormData(form) });
      form.reset();
      renderAccount();
      S.toast(S.t("doc_success"), "success");
    });
  });

  document.addEventListener("click", async (e) => {
    const cancel = e.target.closest("[data-cancel]");
    if (cancel) {
      if (!confirm(S.t("acc_cancel_confirm"))) return;
      try {
        profile = await S.api("/api/me/subscriptions/" + cancel.dataset.cancel + "/cancel", { method: "POST" });
        renderAccount();
      } catch (err) {
        S.toast(S.errorMessage(err), "error");
      }
    }
    if (e.target.closest("[data-logout]")) {
      await S.api("/api/auth/logout", { method: "POST" }).catch(() => {});
      profile = null;
      show("auth");
      setTab("login");
      setProgress(1);
    }
  });
})();
