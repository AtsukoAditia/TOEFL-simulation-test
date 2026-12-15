/**
 * bottomnav.js — shared topbar + bottom navigation mobile + theme sync + PWA install.
 * Mount: #topbar-mount (nav desktop + mobile sheet) dan #bottomnav-mount (mobile).
 * Active page ditandai otomatis dari pathname.
 */
(function () {
  "use strict";

  var rawPath = location.pathname.split("/").pop() || "index";
  var path = rawPath.replace(/\.html$/i, "") || "index";

  /* ── Theme sync lintas semua halaman ── */
  function readSavedTheme() {
    try {
      var raw = localStorage.getItem("toefl.theme");
      if (!raw) return "light";
      var clean = String(raw).replace(/^"|"$/g, "").trim();
      return clean === "dark" ? "dark" : "light";
    } catch (e) {
      return "light";
    }
  }

  function applyTheme(t) {
    var mode = t === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", mode);
    try {
      localStorage.setItem("toefl.theme", JSON.stringify(mode));
    } catch (e) { /* noop */ }
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", mode === "dark" ? "#081226" : "#EFF6FF");
    syncThemeIcons(mode);
    return mode;
  }

  function syncThemeIcons(mode) {
    var moon = document.getElementById("ic-moon");
    var sun = document.getElementById("ic-sun");
    if (moon && sun) {
      moon.style.display = mode === "dark" ? "" : "none";
      sun.style.display = mode === "dark" ? "none" : "";
    }
  }

  function bindThemeToggle() {
    var btn = document.getElementById("theme-toggle-btn");
    var cur = readSavedTheme();
    syncThemeIcons(cur);
    if (!btn || btn.dataset.themeBound === "1") return;
    btn.dataset.themeBound = "1";
    btn.addEventListener("click", function () {
      var now = document.documentElement.getAttribute("data-theme");
      applyTheme(now === "dark" ? "light" : "dark");
    });
  }

  // Apply immediately to avoid flash on secondary pages
  applyTheme(readSavedTheme());

  window.ToeflTheme = {
    get: readSavedTheme,
    set: applyTheme,
    toggle: function () {
      var now = document.documentElement.getAttribute("data-theme");
      return applyTheme(now === "dark" ? "light" : "dark");
    },
    bind: bindThemeToggle
  };

  /* ── Topbar (untuk halaman sekunder yang punya #topbar-mount) ── */
  function buildTopbar() {
    var mount = document.getElementById("topbar-mount");
    if (!mount) return;
    var isHome = path === "index";
    var isPanduan = path === "panduan" || path.indexOf("cara-") === 0 || path.indexOf("tips-") === 0 || path.indexOf("jadwal-") === 0 || path.indexOf("target-") === 0;
    var isLeaderboard = path === "leaderboard";
    var isAccount = path === "account";

    mount.innerHTML =
      '<nav class="topnav">' +
        '<a class="brand" href="/">' +
          '<span class="brand-mark"><img src="assets/logo-64.png" alt="Logo TOEFL Yuk" width="38" height="38" /></span>' +
          '<span class="brand-text"><b>TOEFL Yuk</b><span>Latihan ITP Gratis</span></span>' +
        '</a>' +
        '<div class="topnav-links">' +
          '<a class="nav-link' + (isHome ? " active" : "") + '" href="/#mulai">Mulai</a>' +
          '<a class="nav-link" href="/#panduan">Panduan</a>' +
          '<a class="nav-link' + (isPanduan ? " active" : "") + '" href="/panduan"' + (isPanduan ? ' aria-current="page"' : "") + '>Artikel</a>' +
          '<a class="nav-link' + (isLeaderboard ? " active" : "") + '" href="/leaderboard"' + (isLeaderboard ? ' aria-current="page"' : "") + '>Peringkat</a>' +
          '<span id="nav-user-slot"></span>' +
          '<button class="hamburger-btn" id="hamburger-btn" aria-label="Buka menu" aria-expanded="false" aria-controls="mobile-menu">' +
            '<svg class="hb-open" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>' +
            '<svg class="hb-close" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="display:none"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>' +
          '</button>' +
          '<button class="theme-toggle-btn" id="theme-toggle-btn" aria-label="Toggle light/dark theme">' +
            '<svg id="ic-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>' +
            '<svg id="ic-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>' +
          '</button>' +
        '</div>' +
      '</nav>' +
      '<div class="mm-sheet-overlay" id="mm-overlay" hidden></div>' +
      '<div class="mm-sheet" id="mobile-menu" hidden role="dialog" aria-label="Menu navigasi">' +
        '<div class="mm-head">' +
          '<span class="brand-mark" style="width:34px;height:34px;font-size:17px;border-radius:10px;display:grid;place-items:center;"><img src="assets/logo-64.png" alt="Logo TOEFL Yuk" width="38" height="38" /></span>' +
          '<b>Menu</b>' +
          '<button class="mm-close-btn" id="mm-close" aria-label="Tutup menu">' +
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>' +
          '</button>' +
        '</div>' +
        '<nav class="mm-links">' +
          '<a href="/#mulai" class="mm-link">Mulai Latihan</a>' +
          '<a href="/#panduan" class="mm-link">Panduan</a>' +
          '<a href="/panduan" class="mm-link' + (isPanduan ? " active" : "") + '">Artikel</a>' +
          '<a href="/leaderboard" class="mm-link' + (isLeaderboard ? " active" : "") + '">Peringkat</a>' +
          '<a href="/account" class="mm-link' + (isAccount ? " active" : "") + '">Akun saya</a>' +
        '</nav>' +
      '</div>';

    bindThemeToggle();
    if (window.ToeflAuth && ToeflAuth.paintUserChip) ToeflAuth.paintUserChip();
  }

  /* ── Bottom nav (mobile) ── */
  var LINKS = [
    { href: "/",            label: "Beranda",   id: "index",
      icon: '<path d="M3 9.5 12 3l9 6.5"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>' },
    { href: "/panduan",     label: "Artikel",   id: "panduan",
      icon: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' },
    { href: "/leaderboard", label: "Peringkat", id: "leaderboard",
      icon: '<path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.5 2 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.5-2 4-4 4"/>' },
    { href: "/account",     label: "Akun",      id: "account",
      icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/>' }
  ];

  function buildBottomNav() {
    var mount = document.getElementById("bottomnav-mount");
    if (!mount) return;
    var items = LINKS.map(function (l) {
      var active = path === l.id || (path === "" && l.id === "index");
      return '<a href="' + l.href + '" class="bn-item' + (active ? " active" : "") + '"' +
        (active ? ' aria-current="page"' : "") + ">" +
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + l.icon + "</svg>" +
        "<span>" + l.label + "</span></a>";
    }).join("");
    mount.innerHTML = '<nav class="bottom-nav" aria-label="Navigasi utama">' + items + "</nav>";
  }

  /* ── PWA: daftarkan service worker + tombol install saat tersedia ── */
  var deferredPrompt = null;

  function registerSW() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(function () { /* offline dev */ });
    }
  }

  function bindInstallPrompt() {
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      showInstallBanner();
    });
    window.addEventListener("appinstalled", function () {
      deferredPrompt = null;
      hideInstallBanner();
    });
  }

  function showInstallBanner() {
    if (document.getElementById("pwa-install-banner")) return;
    if (localStorage.getItem("pwa.install.dismissed")) return;
    var b = document.createElement("div");
    b.id = "pwa-install-banner";
    b.innerHTML =
      '<div class="pwa-banner">' +
        '<span class="pwa-icon"><img src="assets/logo-64.png" alt="Logo TOEFL Yuk" width="42" height="42" /></span>' +
        '<div class="pwa-text"><strong>Install TOEFL Yuk</strong>' +
        '<span>Latihan offline, akses dari home screen</span></div>' +
        '<button class="btn btn-primary btn-sm" id="pwa-install-btn">Install</button>' +
        '<button class="pwa-close" id="pwa-close" aria-label="Tutup">×</button>' +
      "</div>";
    document.body.appendChild(b);
    document.getElementById("pwa-install-btn").addEventListener("click", function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function (r) {
        if (r.outcome === "dismissed") localStorage.setItem("pwa.install.dismissed", "1");
        deferredPrompt = null;
        hideInstallBanner();
      });
    });
    document.getElementById("pwa-close").addEventListener("click", function () {
      localStorage.setItem("pwa.install.dismissed", "1");
      hideInstallBanner();
    });
  }

  function hideInstallBanner() {
    var b = document.getElementById("pwa-install-banner");
    if (b) b.remove();
  }

  /* ── Hamburger menu (mobile) ── */
  function bindHamburger() {
    var btn = document.getElementById("hamburger-btn");
    var sheet = document.getElementById("mobile-menu");
    var overlay = document.getElementById("mm-overlay");
    var closeBtn = document.getElementById("mm-close");
    if (!btn || !sheet || !overlay || btn.dataset.hbBound === "1") return;
    btn.dataset.hbBound = "1";

    var openIcon = btn.querySelector(".hb-open");
    var closeIcon = btn.querySelector(".hb-close");

    function openMenu() {
      sheet.hidden = false;
      overlay.hidden = false;
      sheet.getBoundingClientRect();
      sheet.classList.add("open");
      overlay.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      if (openIcon) openIcon.style.display = "none";
      if (closeIcon) closeIcon.style.display = "block";
      document.body.style.overflow = "hidden";
    }
    function closeMenu() {
      sheet.classList.remove("open");
      overlay.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      if (openIcon) openIcon.style.display = "block";
      if (closeIcon) closeIcon.style.display = "none";
      document.body.style.overflow = "";
      setTimeout(function () {
        if (!sheet.classList.contains("open")) { sheet.hidden = true; overlay.hidden = true; }
      }, 320);
    }

    btn.addEventListener("click", function () {
      if (sheet.classList.contains("open")) closeMenu(); else openMenu();
    });
    overlay.addEventListener("click", closeMenu);
    if (closeBtn) closeBtn.addEventListener("click", closeMenu);
    sheet.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", closeMenu);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sheet.classList.contains("open")) closeMenu();
    });
  }

  function initAll() {
    buildTopbar();
    buildBottomNav();
    bindThemeToggle();
    registerSW();
    bindInstallPrompt();
    bindHamburger();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
