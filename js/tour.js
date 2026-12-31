/**
 * tour.js — Interactive On-Screen Step-by-Step Onboarding Guide for TOEFL Yuk
 * Runs automatically once for first-time visitors on the landing page,
 * and can be replayed anytime via window.ToeflTour.start().
 */
(function () {
  "use strict";

  var STORAGE_KEY = "toefl.onboarding.v1";

  var STEPS = [
    {
      selector: ".hero",
      title: "Selamat Datang di TOEFL Yuk",
      body: "Panduan singkat ini akan mengenalkan setiap kategori latihan TOEFL gratis yang tersedia di website ini.",
      tip: "Semua latihan gratis tanpa batas percobaan. Kamu bisa langsung mulai tanpa login."
    },
    {
      selector: ".mode-card.listening",
      title: "1. Listening Comprehension",
      body: "Latih pendengaran lewat percakapan pendek, talks, dan kuliah akademik dengan audio multi-pembicara (35 menit untuk 50 soal).",
      tip: "Gunakan headset. Di Mode Latihan & Review, kamu bisa atur kecepatan audio (0.85x–1.15x) dan baca transkrip."
    },
    {
      selector: ".mode-card.structure",
      title: "2. Structure & Written Expression",
      body: "Fokus grammar khas TOEFL ITP: melengkapi kalimat (Sentence Completion) dan mencari error bergaris bawah langsung di dalam kalimat (25 menit).",
      tip: "Klik langsung segmen A–D di kalimat atau gunakan keyboard A sampai D untuk menjawab lebih cepat."
    },
    {
      selector: ".mode-card.reading",
      title: "3. Reading Comprehension",
      body: "Latih membaca passage akademik: main idea, detail, inference, vocabulary, dan reference (55 menit).",
      tip: "Di HP tersedia tab cepat Teks Bacaan dan Soal. Di laptop tampil berdampingan plus tombol A- / A+."
    },
    {
      selector: ".mode-card.full",
      title: "4. Full Test 140 Soal",
      body: "Simulasi penuh berurutan: Listening, Structure, lalu Reading dengan timer terpisah seperti tes TOEFL ITP asli.",
      tip: "Selesai tes, kamu langsung dapat Score Report (310–677), level CEFR, Pacing Analysis, dan tombol simpan PNG."
    },
    {
      selector: "#sets",
      title: "5. Pilih Paket Soal",
      body: "Pemula bisa mulai dari Practice Set 1 (10 soal per bagian). Sudah siap? Pilih Set 6, Set 7, atau Set 0 (140 soal acak).",
      tip: "Paket yang belum selesai otomatis tersimpan sebagai draft dan bisa dilanjutkan dari Beranda."
    },
    {
      selector: "#panduan",
      title: "6. Panduan, Riwayat & Peringkat",
      body: "Skor kamu tersimpan lokal otomatis. Masuk dengan Google (opsional) untuk sinkronisasi cloud dan tampil di papan peringkat harian.",
      tip: "Kamu bisa mengulangi panduan ini kapan saja dari tombol Mulai Tur Panduan di bagian Cara Pakai."
    }
  ];

  var state = {
    open: false,
    idx: 0,
    backdrop: null,
    popover: null,
    activeEl: null
  };

  function hasSeen() {
    try { return localStorage.getItem(STORAGE_KEY) === "done"; } catch (e) { return false; }
  }

  function markSeen() {
    try { localStorage.setItem(STORAGE_KEY, "done"); } catch (e) { /* noop */ }
  }

  function ensureDom() {
    if (state.backdrop && state.popover) return;

    var bd = document.createElement("div");
    bd.className = "tour-backdrop";
    bd.setAttribute("aria-hidden", "true");
    bd.addEventListener("click", function () { close(true); });

    var pop = document.createElement("div");
    pop.className = "tour-popover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-modal", "true");
    pop.setAttribute("aria-label", "Panduan latihan TOEFL Yuk");

    document.body.appendChild(bd);
    document.body.appendChild(pop);

    state.backdrop = bd;
    state.popover = pop;

    window.addEventListener("resize", function () {
      if (state.open) positionPopover();
    });
    window.addEventListener("scroll", function () {
      if (state.open) positionPopover();
    }, { passive: true });
    document.addEventListener("keydown", function (e) {
      if (!state.open) return;
      if (e.key === "Escape") close(true);
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    });
  }

  function clearHighlight() {
    if (state.activeEl) {
      state.activeEl.classList.remove("tour-highlight");
      state.activeEl = null;
    }
  }

  function positionPopover() {
    if (!state.popover || window.innerWidth <= 680) return;
    var pop = state.popover;
    var target = state.activeEl;
    if (!target) {
      pop.style.left = "50%";
      pop.style.top = "50%";
      pop.style.transform = "translate(-50%, -50%)";
      return;
    }
    var r = target.getBoundingClientRect();
    var pw = pop.offsetWidth || 380;
    var ph = pop.offsetHeight || 240;
    var pad = 16;

    var left = Math.max(pad, Math.min(window.innerWidth - pw - pad, r.left + (r.width / 2) - (pw / 2)));
    var top;
    if (window.innerHeight - r.bottom >= ph + 24) {
      top = r.bottom + 14;
    } else if (r.top >= ph + 24) {
      top = r.top - ph - 14;
    } else {
      top = Math.max(pad + 64, Math.min(window.innerHeight - ph - pad, (window.innerHeight - ph) / 2));
    }
    pop.style.left = Math.round(left) + "px";
    pop.style.top = Math.round(top) + "px";
    pop.style.transform = "";
  }

  function renderStep() {
    var step = STEPS[state.idx];
    if (!step) { close(true); return; }

    clearHighlight();
    var el = document.querySelector(step.selector);
    if (el) {
      state.activeEl = el;
      el.classList.add("tour-highlight");
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    var isFirst = state.idx === 0;
    var isLast = state.idx === STEPS.length - 1;
    var pct = (state.idx + 1) / STEPS.length;

    state.popover.innerHTML =
      '<div class="tour-head">' +
        '<span class="tour-step-label">Langkah ' + (state.idx + 1) + " dari " + STEPS.length + "</span>" +
        '<button type="button" class="tour-skip-btn" id="tour-skip">Lewati</button>' +
      "</div>" +
      '<div class="tour-progress-track"><div class="tour-progress-fill" style="transform:scaleX(' + pct + ')"></div></div>' +
      '<div class="tour-title">' + step.title + "</div>" +
      '<p class="tour-body">' + step.body + "</p>" +
      '<div class="tour-tip"><b>Tips:</b> ' + step.tip + "</div>" +
      '<div class="tour-actions">' +
        '<button type="button" class="btn btn-soft" id="tour-prev"' + (isFirst ? " disabled" : "") + '>Kembali</button>' +
        '<div class="tour-actions-right">' +
          '<button type="button" class="btn btn-primary" id="tour-next">' + (isLast ? "Selesai &amp; Mulai" : "Lanjut") + "</button>" +
        "</div>" +
      "</div>";

    state.popover.querySelector("#tour-skip").addEventListener("click", function () { close(true); });
    state.popover.querySelector("#tour-prev").addEventListener("click", prev);
    state.popover.querySelector("#tour-next").addEventListener("click", function () {
      if (isLast) close(true);
      else next();
    });

    positionPopover();
    setTimeout(positionPopover, 320);
  }

  function start(fromStep) {
    if (document.body.classList.contains("in-test")) return;
    ensureDom();
    state.open = true;
    state.idx = typeof fromStep === "number" ? fromStep : 0;
    state.backdrop.classList.add("open");
    state.popover.classList.add("open");
    renderStep();
  }

  function next() {
    if (state.idx < STEPS.length - 1) {
      state.idx++;
      renderStep();
    } else {
      close(true);
    }
  }

  function prev() {
    if (state.idx > 0) {
      state.idx--;
      renderStep();
    }
  }

  function close(save) {
    state.open = false;
    clearHighlight();
    if (state.backdrop) state.backdrop.classList.remove("open");
    if (state.popover) state.popover.classList.remove("open");
    if (save) markSeen();
  }

  window.ToeflTour = {
    start: start,
    close: function () { close(true); },
    reset: function () {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* noop */ }
    }
  };

  document.addEventListener("DOMContentLoaded", function () {
    // Auto-start once for new visitors (skip when ?autostart= or already inside a test)
    var params = new URLSearchParams(location.search);
    if (params.get("autostart")) return;
    if (document.body.classList.contains("in-test")) return;
    if (!hasSeen()) {
      setTimeout(function () {
        if (document.body.classList.contains("in-test")) return;
        var modal = document.getElementById("modal-overlay");
        if (modal && modal.classList.contains("open")) return;
        start(0);
      }, 650);
    }
  });
})();
