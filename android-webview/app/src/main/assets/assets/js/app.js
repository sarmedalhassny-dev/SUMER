/* SUMER — shared site runtime: i18n, header/footer, API, site data. */
(function () {
  "use strict";

  const DICT = window.SUMER_I18N || { ar: {}, en: {}, ku: {} };
  const LANGS = [
    { code: "ar", label: "العربية", short: "AR", dir: "rtl", locale: "ar-IQ" },
    { code: "en", label: "English", short: "EN", dir: "ltr", locale: "en-US" },
    { code: "ku", label: "کوردی", short: "KU", dir: "rtl", locale: "ckb-IQ" },
  ];
  const STORAGE_LANG = "sumer_lang";
  // API base: same origin by default; the Android app can set <meta name="sumer-api" content="https://...">.
  const apiMeta = document.querySelector('meta[name="sumer-api"]');
  const API_BASE = ((apiMeta && apiMeta.content) || "").replace(/\/$/, "");

  document.documentElement.classList.add("js");

  const storage = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch (e) {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch (e) {
        /* private mode — ignore */
      }
    },
  };

  let lang = "ar";
  const originals = new WeakMap();

  function t(key, vars) {
    let text = (DICT[lang] && DICT[lang][key]) || DICT.ar[key] || key;
    if (vars) {
      Object.keys(vars).forEach((k) => {
        text = text.replace(new RegExp("\\{" + k + "\\}", "g"), vars[k]);
      });
    }
    return text;
  }

  function translateTree(root) {
    root.querySelectorAll("[data-i18n]").forEach((el) => {
      if (!originals.has(el)) originals.set(el, { text: el.innerHTML });
      const key = el.dataset.i18n;
      const value = lang === "ar" ? null : DICT[lang] && DICT[lang][key];
      // Arabic is authored in the HTML itself; other languages come from the dictionary.
      if (value) el.innerHTML = value;
      else el.innerHTML = originals.get(el).text;
    });
    root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      const store = originals.get(el) || {};
      el.dataset.i18nAttr.split(";").forEach((pair) => {
        const [attr, key] = pair.split(":").map((s) => s.trim());
        if (!attr || !key) return;
        if (!(("attr:" + attr) in store)) store["attr:" + attr] = el.getAttribute(attr) || "";
        const value = lang === "ar" ? null : DICT[lang] && DICT[lang][key];
        el.setAttribute(attr, value || store["attr:" + attr] || t(key));
      });
      originals.set(el, store);
    });
  }

  function setLanguage(code, persist) {
    const meta = LANGS.find((l) => l.code === code) || LANGS[0];
    lang = meta.code;
    document.documentElement.lang = meta.code === "ku" ? "ckb" : meta.code;
    document.documentElement.dir = meta.dir;
    translateTree(document);
    document.querySelectorAll("[data-lang-option]").forEach((btn) => {
      btn.setAttribute("aria-checked", btn.dataset.langOption === lang ? "true" : "false");
    });
    const current = document.querySelector("[data-lang-current]");
    if (current) current.textContent = meta.short;
    if (persist) storage.set(STORAGE_LANG, lang);
    document.dispatchEvent(new CustomEvent("sumer:lang", { detail: { lang } }));
  }

  function initialLanguage() {
    const fromUrl = new URLSearchParams(location.search).get("lang");
    if (fromUrl && LANGS.some((l) => l.code === fromUrl)) return fromUrl;
    const stored = storage.get(STORAGE_LANG);
    if (stored && LANGS.some((l) => l.code === stored)) return stored;
    const nav = (navigator.language || "").toLowerCase();
    if (nav.startsWith("en")) return "en";
    if (nav.startsWith("ckb") || nav.startsWith("ku")) return "ku";
    return "ar";
  }

  /* ---------- Formatting ---------- */
  function locale() {
    return (LANGS.find((l) => l.code === lang) || LANGS[0]).locale;
  }

  function formatNumber(n) {
    // Latin digits everywhere keep prices and phone numbers unambiguous.
    return new Intl.NumberFormat("en-US").format(n);
  }

  function formatIqd(n) {
    return formatNumber(n) + " " + t("currency");
  }

  function formatDate(value) {
    if (!value) return "—";
    const d = new Date(String(value).replace(" ", "T") + (String(value).endsWith("Z") ? "" : "Z"));
    if (isNaN(d)) return value;
    return d.toLocaleDateString(locale(), { year: "numeric", month: "short", day: "numeric", numberingSystem: "latn" });
  }

  function localized(obj, base) {
    const suffix = lang.charAt(0).toUpperCase() + lang.slice(1);
    return obj[base + suffix] || obj[base + "Ar"] || "";
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }

  /* ---------- API ---------- */
  async function api(path, options) {
    const opts = Object.assign({ method: "GET", credentials: "same-origin", headers: {} }, options || {});
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== "string") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch(API_BASE + path, opts);
    } catch (e) {
      const err = new Error("network");
      err.status = 0;
      throw err;
    }
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json().catch(() => null) : null;
    if (!res.ok) {
      const err = new Error((data && data.title) || "http_" + res.status);
      err.status = res.status;
      err.errors = (data && data.errors) || {};
      throw err;
    }
    return data;
  }

  let sitePromise = null;
  function loadSite() {
    if (!sitePromise) {
      // Static hosting (e.g. GitHub Pages) has no API: fall back to a bundled snapshot.
      sitePromise = api("/api/site")
        .catch(() => fetch("assets/data/site.json").then((r) => (r.ok ? r.json() : null)))
        .catch(() => null);
    }
    return sitePromise;
  }

  /* ---------- Toast ---------- */
  let toastTimer = null;
  function toast(message, kind) {
    let el = document.querySelector(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.className = "toast " + (kind || "");
    el.textContent = message;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 4200);
  }

  /* ---------- Form helpers ---------- */
  function clearErrors(form) {
    form.querySelectorAll(".field.invalid").forEach((f) => f.classList.remove("invalid"));
    form.querySelectorAll(".field .error").forEach((e) => (e.textContent = ""));
  }

  function showErrors(form, errors) {
    let first = null;
    Object.keys(errors || {}).forEach((name) => {
      const input = form.querySelector('[name="' + name + '"]');
      const field = input ? input.closest(".field") : form.querySelector('[data-field="' + name + '"]');
      if (!field) return;
      field.classList.add("invalid");
      const box = field.querySelector(".error");
      const code = (errors[name] && errors[name][0]) || "required";
      if (box) box.textContent = t("err_" + code);
      if (!first) first = input || field;
    });
    if (first && first.focus) first.focus();
  }

  function errorMessage(err) {
    if (!err) return t("err_generic");
    if (err.status === 0) return t("err_network");
    if (err.status === 429) return t("err_rate");
    if (err.status === 401 && err.message === "invalid_credentials") return t("err_login");
    if (err.status === 403 && err.message === "blocked") return t("err_blocked");
    if (err.status === 409) return t("err_subscription_exists");
    if (err.status === 400 && err.errors && Object.keys(err.errors).length) return t("err_check_fields");
    return t("err_generic");
  }

  /* ---------- Icons ---------- */
  const ICONS = {
    globe:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.4 3 14.6 0 18M12 3c-3 3.4-3 14.6 0 18"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    instagram:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" fill="currentColor"/></svg>',
    linkedin:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 8.8H3.6V20h2.9zM5 3.8a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4zM20.4 13.6c0-3-1.6-4.9-4.2-4.9-1.3 0-2.3.7-2.8 1.4V8.8h-2.8V20h2.9v-5.8c0-1.5.7-2.6 2-2.6s1.9 1 1.9 2.6V20h2.9z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.8 3h3.1l-6.8 7.8 8 10.2h-6.3l-4.9-6.4L5.3 21H2.2l7.3-8.4L1.8 3h6.4l4.4 5.9zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>',
    whatsapp:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.2A9.8 9.8 0 003.6 17l-1.4 4.8 5-1.3A9.8 9.8 0 1012 2.2zm0 17.8c-1.5 0-3-.4-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1112 20zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 01-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 00-.7.3 2.8 2.8 0 00-.9 2.1 4.9 4.9 0 001 2.6 11.2 11.2 0 004.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.2.2-.6.2-1 .1-1.2z"/></svg>',
    apple:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.7 13.9c0 2.3 2 3 2.1 3-.1.1-.4 1.1-1.1 2.2-.7 1-1.4 1.9-2.5 2-1.1 0-1.4-.7-2.7-.7s-1.6.6-2.7.7c-1 0-1.9-1.1-2.5-2-1.4-2-2.5-5.6-1-8.1.7-1.2 2-2 3.4-2 1 0 2 .7 2.6.7.6 0 1.8-.9 3-.7.5 0 1.9.2 2.8 1.5-.1 0-1.7 1-1.7 3zm-2.2-8.2c.6-.7.9-1.6.8-2.6-.8 0-1.8.5-2.4 1.2-.5.6-1 1.6-.9 2.5.9.1 1.9-.5 2.5-1.1z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M4 3.5l9.4 8.5L4 20.5z" fill="#34a853"/><path d="M4 3.5L17 10.6l-3.6 1.4z" fill="#4285f4"/><path d="M4 20.5l13-7.1-3.6-1.4z" fill="#ea4335"/><path d="M17 10.6l3 1.4-3 1.4-3.6-1.4z" fill="#fbbc05"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/></svg>',
    phone:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/></svg>',
  };

  /* ---------- Header & footer ---------- */
  const NAV = [
    { href: "index.html", key: "nav_home", ar: "الرئيسية", page: "home" },
    { href: "index.html#pricing", key: "nav_pricing", ar: "الأسعار", page: "pricing" },
    { href: "cities.html", key: "nav_cities", ar: "مناطق الخدمة", page: "cities" },
    { href: "charge.html", key: "nav_chargers", ar: "شواحن محمولة", page: "charge" },
    { href: "index.html#business", key: "nav_business", ar: "للشركات", page: "business" },
    { href: "about.html", key: "nav_about", ar: "من نحن", page: "about" },
  ];

  function renderHeader() {
    const slot = document.querySelector("[data-site-header]");
    if (!slot) return;
    const page = document.body.dataset.page || "";
    const links = NAV.map(
      (n) =>
        '<a href="' + n.href + '" data-i18n="' + n.key + '"' + (n.page === page ? ' aria-current="page"' : "") + ">" + n.ar + "</a>"
    ).join("");
    slot.outerHTML =
      '<header class="site-header">' +
      '<div class="container bar">' +
      '<a class="brand" href="index.html" aria-label="SUMER">' +
      '<img class="brand-seal" src="assets/img/logo-seal-192.png" width="44" height="44" alt="" />' +
      '<span class="brand-name"><img class="wordmark" src="assets/img/wordmark-gold.png" width="116" height="20" alt="SUMER" /><small data-i18n="brand_tagline">سومر للتنقّل الذكي</small></span>' +
      "</a>" +
      '<nav class="main-nav" id="main-nav" aria-label="Main" data-i18n-attr="aria-label:nav_label">' +
      links +
      '<a class="btn btn-gold nav-cta" href="subscribe.html" data-i18n="nav_subscribe">اشترك الآن</a>' +
      "</nav>" +
      '<div class="header-actions">' +
      '<div class="lang-switch">' +
      '<button class="icon-btn" type="button" aria-haspopup="true" aria-expanded="false" data-lang-toggle aria-label="Language" data-i18n-attr="aria-label:lang_label">' +
      ICONS.globe +
      '<span class="visually-hidden" data-lang-current>AR</span></button>' +
      '<div class="lang-menu" role="menu">' +
      LANGS.map(
        (l) =>
          '<button type="button" role="menuitemradio" aria-checked="false" data-lang-option="' + l.code + '">' + l.label + "<small>" + l.short + "</small></button>"
      ).join("") +
      "</div></div>" +
      '<a class="icon-btn" href="subscribe.html#account" aria-label="Account" data-i18n-attr="aria-label:nav_account">' + ICONS.user + "</a>" +
      '<a class="btn btn-gold btn-sm" href="subscribe.html" data-i18n="nav_subscribe">اشترك الآن</a>' +
      '<button class="icon-btn menu-toggle" type="button" aria-controls="main-nav" aria-expanded="false" aria-label="Menu" data-i18n-attr="aria-label:nav_menu">' +
      ICONS.menu +
      "</button>" +
      "</div></div></header>";

    const header = document.querySelector(".site-header");
    const langSwitch = header.querySelector(".lang-switch");
    const langToggle = header.querySelector("[data-lang-toggle]");
    const nav = header.querySelector(".main-nav");
    const menuToggle = header.querySelector(".menu-toggle");

    const closeLang = () => {
      langSwitch.classList.remove("open");
      langToggle.setAttribute("aria-expanded", "false");
    };
    const closeMenu = () => {
      nav.classList.remove("open");
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.innerHTML = ICONS.menu;
    };

    langToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = langSwitch.classList.toggle("open");
      langToggle.setAttribute("aria-expanded", String(open));
    });
    header.querySelectorAll("[data-lang-option]").forEach((btn) =>
      btn.addEventListener("click", () => {
        setLanguage(btn.dataset.langOption, true);
        closeLang();
      })
    );
    menuToggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(open));
      menuToggle.innerHTML = open ? ICONS.close : ICONS.menu;
    });
    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeMenu));
    document.addEventListener("click", (e) => {
      if (!langSwitch.contains(e.target)) closeLang();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeLang();
        closeMenu();
      }
    });
  }

  function renderFooter() {
    const slot = document.querySelector("[data-site-footer]");
    if (!slot) return;
    slot.outerHTML =
      '<footer class="site-footer">' +
      '<div class="container footer-grid">' +
      "<div>" +
      '<a class="brand" href="index.html"><img class="brand-seal" src="assets/img/logo-seal-192.png" width="44" height="44" alt="" />' +
      '<span class="brand-name"><img class="wordmark" src="assets/img/wordmark-gold.png" width="116" height="20" alt="SUMER" /><small data-i18n="brand_tagline">سومر للتنقّل الذكي</small></span></a>' +
      '<p data-i18n="footer_about">من أرض اختُرعت فيها العجلة، نبني تنقّلًا كهربائيًا حضريًا آمنًا ونظيفًا للعراق.</p>' +
      '<div class="socials" data-socials></div>' +
      "</div>" +
      "<div><h4 data-i18n=\"footer_explore\">استكشف</h4><ul>" +
      '<li><a href="index.html#how" data-i18n="nav_how">كيف تعمل</a></li>' +
      '<li><a href="index.html#pricing" data-i18n="nav_pricing">الأسعار</a></li>' +
      '<li><a href="cities.html" data-i18n="nav_cities">مناطق الخدمة</a></li>' +
      '<li><a href="charge.html" data-i18n="nav_chargers">شواحن محمولة</a></li>' +
      '<li><a href="about.html" data-i18n="nav_about">من نحن</a></li>' +
      "</ul></div>" +
      "<div><h4 data-i18n=\"footer_account\">الحساب</h4><ul>" +
      '<li><a href="subscribe.html" data-i18n="nav_subscribe">اشترك الآن</a></li>' +
      '<li><a href="subscribe.html#login" data-i18n="footer_login">تسجيل الدخول</a></li>' +
      '<li><a href="index.html#business" data-i18n="nav_business">للشركات</a></li>' +
      '<li><a href="index.html#faq" data-i18n="footer_faq">الأسئلة الشائعة</a></li>' +
      "</ul></div>" +
      "<div><h4 data-i18n=\"footer_contact\">تواصل معنا</h4><ul data-contact>" +
      "</ul></div>" +
      "</div>" +
      '<div class="container footer-bottom">' +
      '<span>© <span class="latin">' + new Date().getFullYear() + '</span> SUMER. <span data-i18n="footer_rights">جميع الحقوق محفوظة.</span></span>' +
      '<span data-i18n="footer_made">صُنع بفخر في بغداد</span>' +
      "</div></footer>";
  }

  function applySettings(settings) {
    if (!settings) return;
    const contact = document.querySelector("[data-contact]");
    if (contact) {
      const items = [];
      if (settings.support_phone)
        items.push('<li><a href="tel:' + escapeHtml(settings.support_phone.replace(/\s+/g, "")) + '"><span class="ltr">' + escapeHtml(settings.support_phone) + "</span></a></li>");
      if (settings.whatsapp)
        items.push('<li><a href="https://wa.me/' + escapeHtml(settings.whatsapp.replace(/\D/g, "")) + '" target="_blank" rel="noopener" data-i18n="footer_whatsapp">واتساب</a></li>');
      if (settings.support_email)
        items.push('<li><a href="mailto:' + escapeHtml(settings.support_email) + '" class="latin">' + escapeHtml(settings.support_email) + "</a></li>");
      contact.innerHTML = items.join("");
      translateTree(contact);
    }
    const socials = document.querySelector("[data-socials]");
    if (socials) {
      socials.innerHTML = [
        ["instagram_url", "instagram", "Instagram"],
        ["linkedin_url", "linkedin", "LinkedIn"],
        ["x_url", "x", "X"],
      ]
        .filter(([key]) => settings[key])
        .map(([key, icon, label]) => '<a href="' + escapeHtml(settings[key]) + '" target="_blank" rel="noopener" aria-label="' + label + '">' + ICONS[icon] + "</a>")
        .join("");
    }
    document.querySelectorAll("[data-store]").forEach((el) => {
      const url = settings[el.dataset.store === "apple" ? "app_store_url" : "play_store_url"];
      if (url) {
        el.setAttribute("href", url);
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener");
        el.classList.remove("soon");
        el.removeAttribute("aria-disabled");
      } else {
        el.removeAttribute("href");
        el.classList.add("soon");
        el.setAttribute("aria-disabled", "true");
      }
    });
    document.querySelectorAll("[data-setting]").forEach((el) => {
      const value = settings[el.dataset.setting];
      if (value) el.textContent = value;
    });
  }

  function storeBadges() {
    return (
      '<a class="store-badge soon" data-store="apple" aria-disabled="true">' + ICONS.apple +
      '<span><small data-i18n="store_apple_small">Download on the</small><b>App Store</b></span></a>' +
      '<a class="store-badge soon" data-store="google" aria-disabled="true">' + ICONS.play +
      '<span><small data-i18n="store_google_small">Get it on</small><b>Google Play</b></span></a>'
    );
  }

  /* ---------- Reveal on scroll ---------- */
  function initReveal() {
    const items = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px" }
    );
    items.forEach((el) => io.observe(el));
  }

  /* ---------- Boot ---------- */
  window.SUMER = {
    t,
    api,
    loadSite,
    toast,
    clearErrors,
    showErrors,
    errorMessage,
    formatIqd,
    formatNumber,
    formatDate,
    localized,
    escapeHtml,
    translate: translateTree,
    icons: ICONS,
    get lang() {
      return lang;
    },
  };

  renderHeader();
  renderFooter();
  document.querySelectorAll("[data-store-badges]").forEach((el) => (el.innerHTML = storeBadges()));
  setLanguage(initialLanguage(), false);
  initReveal();
  initExtras();
  loadSite().then((site) => {
    if (!site) return;
    applySettings(site.settings);
    const wa = document.querySelector(".fab.wa");
    const number = (site.settings.whatsapp || "").replace(/\D/g, "");
    if (wa && number) {
      wa.href = "https://wa.me/" + number;
      wa.hidden = false;
    }
  });

  /* Reading progress, compact header on scroll, WhatsApp and back-to-top buttons. */
  function initExtras() {
    const bar = document.createElement("div");
    bar.className = "progress-bar";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);

    const stack = document.createElement("div");
    stack.className = "fab-stack";
    stack.innerHTML =
      '<a class="fab wa" hidden target="_blank" rel="noopener" aria-label="WhatsApp" data-i18n-attr="aria-label:footer_whatsapp">' + ICONS.whatsapp + "</a>" +
      '<button class="fab top" type="button" aria-label="Back to top" data-i18n-attr="aria-label:back_to_top">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>';
    document.body.appendChild(stack);
    translateTree(stack);
    const top = stack.querySelector(".fab.top");
    top.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

    const header = document.querySelector(".site-header");
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, y / max) : 0) + ")";
      if (header) header.classList.toggle("scrolled", y > 20);
      top.classList.toggle("show", y > 700);
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    update();
  }

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("service-worker.js").catch(() => {}));
  }
})();
