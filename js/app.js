/**
 * app.js — TOEFL Yuk Simulator (v27)
 * One-question-per-screen test engine + landing interactions.
 * Features:
 * - Single section practice (Mock or Instant-Feedback Practice) & Full Test (L→S→R)
 * - Auto-save & resume unfinished drafts with remaining timer
 * - Segmented multi-speaker TTS Listening player + Review transcript + Speed control
 * - Inline underlined [A]-[D] error identification segments in Structure
 * - Side-by-side split-pane Reading with font-size controls & scroll preservation
 * - Palette filters, post-submit review bar, pacing telemetry, in-app modals
 */
(function () {
  "use strict";

  /* ══════════ STATE ══════════ */
  var STATE = {
    mode: null,            // "section" | "fulltest"
    section: null,         // current section name
    set: null,             // selected set object
    data: null,            // current section data
    flat: [],              // [{id, question, choices, answer, ...}]
    answers: {},           // qid -> choiceIndex
    flagged: {},           // qid -> true
    timings: {},           // qid -> seconds spent
    revealedQ: {},         // qid -> true (instant feedback shown in practice mode)
    playedAudio: {},       // audioGroupId -> true
    practiceMode: false,   // true = instant feedback; false = strict mock test
    pos: 0,                // current flat index
    reviewed: false,       // explanations shown (post submit)
    paletteFilter: "all",  // "all" | "empty" | "flagged" | "wrong" | "correct"
    readingMobileTab: "question", // "passage" | "question"
    passageFontPx: 16,
    startedAt: 0,
    fullStartedAt: 0,
    full: { index: 0, results: {}, sections: ["listening", "structure", "reading"], allTimings: {}, reviewSections: {} }
  };

  var TIMER = { id: null, remaining: 0 };
  var manifest = null;
  var AUDIO = {
    groupId: null,
    state: "idle",         // "idle" | "speaking" | "paused"
    raf: null,
    startedAt: 0,
    estDur: 0,
    rate: 0.95,
    segments: [],
    segIdx: 0,
    token: 0
  };
  var passageScrollMemo = { id: null, top: 0 };

  var SECTION_META = {
    listening: { title: "Listening Comprehension", short: "Listening" },
    structure: { title: "Structure & Written Expression", short: "Structure" },
    reading:   { title: "Reading Comprehension", short: "Reading" }
  };

  /* ══════════ UTIL ══════════ */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function shuffle(arr) {
    var a = arr.slice(), i, j, t;
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtTime(s) { return pad2(Math.floor(Math.max(0, s) / 60)) + ":" + pad2(Math.max(0, s) % 60); }

  function shuffleChoices(q) {
    var pairs = q.choices.map(function (c, i) { return { c: c, orig: i }; });
    pairs = shuffle(pairs);
    return {
      id: q.id,
      question: q.question,
      explanation: q.explanation,
      type: q.type || null,
      topic: q.topic || null,
      choices: pairs.map(function (p) { return p.c; }),
      answer: pairs.findIndex(function (p) { return p.orig === q.answer; })
    };
  }

  /* ══════════ DATA ══════════ */
  function loadManifest() {
    if (manifest) return Promise.resolve(manifest);
    return fetch("data/manifest.json").then(function (r) { return r.json(); }).then(function (m) { manifest = m; return m; });
  }
  function activeSets() { return manifest ? manifest.sets.filter(function (s) { return s.status === "active"; }) : []; }
  function getSet(setId) { return activeSets().filter(function (s) { return s.id === setId; })[0]; }
  function fetchJSON(p) { return fetch(p).then(function (r) { return r.json(); }); }

  function sectionTotals(set, section) {
    if (set && set.targetQuestions && set.targetQuestions[section]) {
      return set.targetQuestions[section];
    }
    var map = {
      "set-0": { listening: 50, structure: 40, reading: 50 },
      "set-1": { listening: 10, structure: 10, reading: 10 },
      "set-2": { listening: 20, structure: 20, reading: 20 },
      "set-3": { listening: 30, structure: 30, reading: 30 },
      "set-4": { listening: 20, structure: 25, reading: 20 },
      "set-5": { listening: 20, structure: 15, reading: 15 },
      "set-6": { listening: 50, structure: 40, reading: 50 },
      "set-7": { listening: 50, structure: 40, reading: 50 }
    };
    var m = set ? map[set.id] : null;
    return m ? m[section] : null;
  }

  function setLevelMeta(set) {
    if (!set) return { label: "Latihan", full: false };
    if (set.type === "mixed") return { label: "Acak 140 Soal", full: true };
    if (set.type === "full-length") return { label: "Full ITP 140", full: true };
    var map = {
      "set-1": { label: "Pemula", full: false },
      "set-2": { label: "Menengah", full: false },
      "set-3": { label: "Lanjut", full: false },
      "set-4": { label: "Lanjut · Akademik", full: false },
      "set-5": { label: "Komprehensif", full: false }
    };
    return map[set.id] || { label: "Latihan", full: false };
  }

  function getCompletedSetNames() {
    var local = (window.ToeflStore && ToeflStore.get("history.v1", [])) || [];
    var names = {};
    if (Array.isArray(local)) {
      local.forEach(function (h) {
        if (h && h.setName) names[h.setName] = true;
      });
    }
    return names;
  }

  function isSetCompleted(setTitle, completedMap) {
    if (!setTitle) return false;
    return Object.keys(completedMap).some(function (k) {
      return k === setTitle || k.indexOf(setTitle + " ·") === 0;
    });
  }

  /* ══════════ FLATTEN ══════════ */
  function flatten(section, data) {
    var out = [];
    if (section === "listening") {
      data.items.forEach(function (item, idx) {
        var part = item.part || "A";
        item.questions.forEach(function (q, qi) {
          out.push({
            id: q.id, question: q.question, choices: q.choices, answer: q.answer,
            explanation: q.explanation, type: q.type || null, topic: q.topic || null,
            audio: item.ttsText,
            audioGroupId: item.id || ("L-GRP-" + idx),
            audioTitle: "Audio " + (idx + 1) + " — " + item.title,
            audioType: item.type,
            partLabel: "Part " + part + " · Audio " + (idx + 1) + " · Q" + (qi + 1)
          });
        });
      });
    } else if (section === "structure") {
      data.items.forEach(function (q, i) {
        out.push({
          id: q.id, question: q.question, choices: q.choices, answer: q.answer,
          explanation: q.explanation, type: q.type || null, topic: q.topic || null,
          partLabel: (q.type === "error-identification" ? "Error Identification" : "Sentence Completion") + " · Q" + (i + 1)
        });
      });
    } else if (section === "reading") {
      data.passages.forEach(function (p, pi) {
        p.questions.forEach(function (q, qi) {
          out.push({
            id: q.id, question: q.question, choices: q.choices, answer: q.answer,
            explanation: q.explanation, type: q.type || null, topic: q.topic || null,
            passageId: p.id || ("R-PASS-" + pi),
            passage: p.passage,
            passageTitle: "Passage " + (pi + 1) + (p.title ? " — " + p.title : ""),
            partLabel: "Passage " + (pi + 1) + " · Q" + (qi + 1)
          });
        });
      });
    }
    return out;
  }

  /* ══════════ THEME ══════════ */
  function initTheme() {
    if (window.ToeflTheme) {
      window.ToeflTheme.bind();
      return;
    }
    var saved = ToeflStore.get("theme", "light");
    document.documentElement.setAttribute("data-theme", saved);
  }

  /* ══════════ PANDUAN INTERAKTIF ══════════ */
  var GUIDE_STEPS = [
    {
      title: "Pilih latihan",
      body: "Pencet <b>Listening</b>, <b>Structure</b>, <b>Reading</b>, atau <b>Full Test</b> di atas. Pemula: mulai dari <b>Practice Set 1</b> (10 soal) dengan <b>Mode Latihan</b> untuk langsung lihat pembahasan.",
      cta: '<button class="btn btn-primary btn-sm" onclick="document.getElementById(\'mulai\').scrollIntoView({behavior:\'smooth\'})">Pilih mode di atas</button>'
    },
    {
      title: "Kerjakan soal",
      body: "Satu soal per layar. <b>Timer jalan otomatis</b> tiap bagian. Ragu? Pencet <b>Flag</b>. Di desktop: <b>A–D</b> jawab, <b>← / →</b> pindah soal, <b>F</b> flag, <b>P</b> putar audio.",
      cta: ""
    },
    {
      title: "Review & naikkan skor",
      body: "Setelah submit, filter soal <b>Salah</b> saja, baca pembahasan + transkrip audio, cek skor <b>310–677</b>, level <b>CEFR</b>, dan <b>pacing analysis</b> untuk latihan berikutnya.",
      cta: ""
    }
  ];
  function initGuide() {
    var grid = $("guide-grid"), panel = $("guide-panel");
    if (!grid || !panel) return;
    function paint(i) {
      grid.querySelectorAll(".guide-card").forEach(function (c) {
        var on = Number(c.dataset.guide) === i;
        c.classList.toggle("on", on);
        c.setAttribute("aria-expanded", on ? "true" : "false");
      });
      var s = GUIDE_STEPS[i];
      panel.innerHTML = "<b>Langkah " + (i + 1) + ": " + s.title + "</b><br>" + s.body + (s.cta ? '<div class="gp-cta">' + s.cta + "</div>" : "");
    }
    grid.querySelectorAll(".guide-card").forEach(function (c) {
      c.addEventListener("click", function () { paint(Number(c.dataset.guide)); });
    });
    paint(0);
  }

  /* ══════════ HERO & LANDING ══════════ */
  var heroAnimated = false;
  function animateHeroCard() {
    if (heroAnimated) return;
    heroAnimated = true;

    // Check if user has real latest full/section score in local history
    var hist = (window.ToeflStore && ToeflStore.get("history.v1", [])) || [];
    var latestFull = null;
    if (Array.isArray(hist)) {
      for (var i = hist.length - 1; i >= 0; i--) {
        var h = hist[i];
        if (h && h.listening && h.listening.total && h.structure && h.structure.total && h.reading && h.reading.total) {
          latestFull = h;
          break;
        }
      }
    }

    var target = { score: 558, l: 62, s: 55, r: 58, lvl: "B2 · Upper-Intermediate" };
    if (latestFull && typeof calculateITPScore === "function") {
      var itp = calculateITPScore(latestFull.listening, latestFull.structure, latestFull.reading);
      var band = getCEFRBand(itp.totalScore);
      target = {
        score: itp.totalScore,
        l: itp.listeningScale,
        s: itp.structureScale,
        r: itp.readingScale,
        lvl: band.level + " · " + band.label
      };
      if ($("hc-badge")) $("hc-badge").textContent = "Skor Full Test Terakhir Kamu";
      if ($("hc-level")) $("hc-level").textContent = target.lvl;
      if ($("hc-desc")) $("hc-desc").textContent = (latestFull.setName || "Full Test") + (latestFull.date ? " · " + latestFull.date : "");
    }

    var num = $("hc-score-num"), ring = $("hc-ring-fill");
    var start = performance.now();
    var dur = 1200;
    function tick(now) {
      var p = Math.min((now - start) / dur, 1);
      var e = 1 - Math.pow(1 - p, 3);
      if (num) num.textContent = Math.round(e * target.score);
      if (ring) ring.style.strokeDashoffset = 314.16 * (1 - e * ((target.score - 310) / (677 - 310)));
      if (p < 1) requestAnimationFrame(tick);
      else setTimeout(function () {
        if ($("hc-bar-l")) $("hc-bar-l").style.transform = "scaleX(" + (target.l / 68) + ")";
        if ($("hc-bar-s")) $("hc-bar-s").style.transform = "scaleX(" + (target.s / 68) + ")";
        if ($("hc-bar-r")) $("hc-bar-r").style.transform = "scaleX(" + (target.r / 67) + ")";
        if ($("hc-num-l")) $("hc-num-l").textContent = target.l;
        if ($("hc-num-s")) $("hc-num-s").textContent = target.s;
        if ($("hc-num-r")) $("hc-num-r").textContent = target.r;
      }, 80);
    }
    requestAnimationFrame(tick);
  }

  function countUp(elm, target, dur) {
    var start = performance.now();
    function tick(now) {
      var p = Math.min((now - start) / (dur || 1200), 1);
      var e = 1 - Math.pow(1 - p, 3);
      elm.textContent = Math.round(e * target) + (elm.dataset.suffix || "");
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function initReveal() {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("in");
          if (en.target.classList.contains("hero-card")) animateHeroCard();
          en.target.querySelectorAll("[data-count]").forEach(function (n) {
            if (!n.dataset.done) { n.dataset.done = "1"; countUp(n, Number(n.dataset.count)); }
          });
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll(".reveal").forEach(function (n) { io.observe(n); });
  }

  function renderSetsGrid() {
    var grid = $("sets-grid");
    if (!grid) return;
    var regular = activeSets().filter(function (s) { return s.type !== "mixed"; });
    var mixed = activeSets().filter(function (s) { return s.type === "mixed"; })[0];
    var completed = getCompletedSetNames();

    grid.innerHTML = "";
    regular.forEach(function (s, i) {
      var meta = setLevelMeta(s);
      var done = isSetCompleted(s.title, completed);
      var pills = ["L", "S", "R"].map(function (k, ki) {
        var sec = ki === 0 ? "listening" : ki === 1 ? "structure" : "reading";
        var n = sectionTotals(s, sec);
        return '<span class="set-pill">' + (n ? n + " " : "") + { L: "Listening", S: "Structure", R: "Reading" }[k] + "</span>";
      }).join("");
      var card = el("div", "set-card reveal in");
      card.innerHTML =
        '<span class="set-no">' + (i + 1) + "</span>" +
        '<div class="set-top-row">' +
          '<span class="set-level-badge' + (meta.full ? " full" : "") + '">' + esc(meta.label) + "</span>" +
          (done ? '<span class="set-done-badge">✓ Pernah dikerjakan</span>' : "") +
        "</div>" +
        "<h4>" + esc(s.title) + "</h4>" +
        "<p>" + esc(s.description || "").replace(/with .*$/i, "") + "</p>" +
        '<div class="set-pills">' + pills + "</div>" +
        '<div class="set-actions">' +
          '<button class="btn btn-soft btn-sm" data-sec="listening">Listening</button>' +
          '<button class="btn btn-soft btn-sm" data-sec="structure">Structure</button>' +
          '<button class="btn btn-soft btn-sm" data-sec="reading">Reading</button>' +
          '<button class="btn btn-primary btn-sm" data-sec="fulltest">Full Test</button>' +
        "</div>";
      card.querySelectorAll("[data-sec]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (btn.dataset.sec === "fulltest") startFullTestWith(s.id);
          else startSectionWith(btn.dataset.sec, s.id);
        });
      });
      grid.appendChild(card);
    });

    if (mixed) {
      var mc = el("div", "set-card set-card--mixed reveal in");
      mc.innerHTML =
        '<span class="set-no">∞</span>' +
        '<div class="set-top-row"><span class="set-level-badge full">Acak 140 Soal</span></div>' +
        "<h4>" + esc(mixed.title) + "</h4>" +
        "<p>" + esc(mixed.description || "") + "</p>" +
        '<div class="set-pills"><span class="set-pill">50 L</span><span class="set-pill">40 S</span><span class="set-pill">50 R</span><span class="set-pill">Acak</span></div>' +
        '<div class="set-actions"><button class="btn btn-primary">Mulai Mixed Full Test</button></div>';
      mc.querySelector("button").addEventListener("click", function () { startFullTestWith(mixed.id); });
      grid.appendChild(mc);
    }
  }

  /* ══════════ RESUME DRAFT ══════════ */
  function renderResumeBanner() {
    var box = $("resume-banner");
    if (!box || !window.ToeflStore) return;
    var draft = ToeflStore.get("draft");
    if (!draft || !draft.section || !Array.isArray(draft.flat) || !draft.flat.length) {
      box.classList.remove("show");
      box.innerHTML = "";
      return;
    }
    // Expire drafts older than 24h
    if (draft.savedAt && (Date.now() - draft.savedAt) > 24 * 3600 * 1000) {
      ToeflStore.del("draft");
      box.classList.remove("show");
      return;
    }
    var answered = Object.keys(draft.answers || {}).length;
    var total = draft.flat.length;
    var secTitle = (SECTION_META[draft.section] && SECTION_META[draft.section].short) || draft.section;
    var rem = typeof draft.remainingSec === "number" ? fmtTime(draft.remainingSec) : "--:--";

    box.innerHTML =
      '<div class="resume-banner-info">' +
        '<span class="resume-banner-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg></span>' +
        '<div>' +
          '<b>Latihan belum selesai: ' + esc(draft.setTitle || draft.setId || "Practice") + " · " + esc(secTitle) + '</b>' +
          '<span>' + answered + " / " + total + " soal terjawab · Sisa waktu " + rem + (draft.practiceMode ? " · Mode Latihan" : " · Mock Test") + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="resume-banner-actions">' +
        '<button class="btn btn-primary btn-sm" id="btn-resume-draft">Lanjutkan</button>' +
        '<button class="btn btn-ghost btn-sm" id="btn-discard-draft">Buang</button>' +
      '</div>';
    box.classList.add("show");
    $("btn-resume-draft").addEventListener("click", resumeDraft);
    $("btn-discard-draft").addEventListener("click", function () {
      ToeflStore.del("draft");
      renderResumeBanner();
      showToast("Draft latihan dihapus.");
    });
  }

  function resumeDraft() {
    var draft = ToeflStore.get("draft");
    if (!draft || !Array.isArray(draft.flat) || !draft.flat.length) return;
    loadManifest().then(function () {
      resetState();
      STATE.mode = "section";
      STATE.section = draft.section;
      STATE.set = getSet(draft.setId) || { id: draft.setId, title: draft.setTitle || "Practice" };
      STATE.practiceMode = !!draft.practiceMode;
      STATE.flat = draft.flat;
      STATE.answers = draft.answers || {};
      STATE.flagged = draft.flagged || {};
      STATE.timings = draft.timings || {};
      STATE.revealedQ = draft.revealedQ || {};
      STATE.pos = Math.max(0, Math.min(draft.pos || 0, STATE.flat.length - 1));

      enterTestShell();
      shellSetSection(STATE.section);
      renderReviewBar();
      renderPaletteFilters();
      renderPalette();
      renderQuestion();
      startTimerSeconds(typeof draft.remainingSec === "number" && draft.remainingSec > 10 ? draft.remainingSec : 600);
      if (!STATE.practiceMode) guardBind();
      showToast("Melanjutkan latihan terakhir!");
    });
  }

  /* ══════════ HISTORY ══════════ */
  function renderHistory() {
    var wrap = $("history-wrap"), list = $("history-list"), sum = $("history-summary"), nudge = $("history-cloud-nudge");
    if (!wrap || !list || !window.ToeflStore) return;

    var local = ToeflStore.get("history.v1", []);
    if (!Array.isArray(local)) local = [];

    if (window.ToeflAuth && ToeflAuth.ready && ToeflAuth.ready()) {
      ToeflAuth.getUser().then(function (user) {
        if (!user) {
          paintHistoryList(wrap, list, sum, nudge, local, false);
          return;
        }
        ToeflAuth.fetchHistory(12).then(function (cloud) {
          var cloudRows = cloud.map(function (r) {
            return {
              cloud: true,
              setName: r.set_name + (r.mode === "section" && r.section && r.set_name.indexOf(r.section) === -1 ? " · " + r.section : ""),
              date: new Date(r.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }),
              listening: r.listening || { score: 0, total: 0 },
              structure: r.structure || { score: 0, total: 0 },
              reading: r.reading || { score: 0, total: 0 },
              total_score: r.total_score,
              cefr: r.cefr,
              savedAt: new Date(r.created_at).getTime()
            };
          });
          var merged = dedupeHistory(cloudRows.concat(local));
          paintHistoryList(wrap, list, sum, nudge, merged, true);
        });
      });
      return;
    }
    paintHistoryList(wrap, list, sum, nudge, local, false);
  }

  function dedupeHistory(rows) {
    var seen = {}, out = [];
    rows.forEach(function (r) {
      var total = (r.listening ? r.listening.score : 0) + (r.structure ? r.structure.score : 0) + (r.reading ? r.reading.score : 0);
      var bucket = Math.floor((r.savedAt || 0) / 60000);
      var key = (r.setName || "") + "|" + total + "|" + bucket;
      if (seen[key]) return;
      seen[key] = 1;
      out.push(r);
    });
    out.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    return out.slice(0, 8);
  }

  function computeHistoryEntryScore(h) {
    if (h.total_score) return h.total_score;
    var L = h.listening || {}, S = h.structure || {}, R = h.reading || {};
    return calculateITPScore(L, S, R).totalScore;
  }

  function paintHistoryList(wrap, list, sum, nudge, history, loggedIn) {
    if (!history.length) { wrap.classList.remove("has-data"); return; }
    wrap.classList.add("has-data");

    // Chronological newest first
    var items = history.slice().sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); }).slice(0, 6);
    var scores = items.map(computeHistoryEntryScore);
    var best = Math.max.apply(null, scores);
    var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length);

    if (sum) {
      sum.innerHTML =
        '<div class="hs-card"><b>' + history.length + '</b><span>Total latihan tersimpan</span></div>' +
        '<div class="hs-card"><b>' + best + '</b><span>Estimasi skor terbaik</span></div>' +
        '<div class="hs-card"><b>' + avg + '</b><span>Rata-rata skor terbaru</span></div>';
    }

    list.innerHTML = items.map(function (h, i) {
      var sc = computeHistoryEntryScore(h);
      var next = items[i + 1];
      var nextTotal = next ? computeHistoryEntryScore(next) : null;
      var delta = nextTotal != null ? sc - nextTotal : null;
      var deltaTag = delta === null ? "" :
        delta > 0 ? '<span class="history-delta-tag up">▲ +' + delta + "</span>" :
        delta < 0 ? '<span class="history-delta-tag down">▼ ' + delta + "</span>" :
        '<span class="history-delta-tag same">± 0</span>';
      return '<div class="history-item">' +
        '<div class="history-score-big">' + sc + "</div>" +
        '<div class="history-info"><b>' + esc(h.setName || "Full Test") + "</b><span>" + esc(h.date || "") + "</span></div>" +
        deltaTag +
        "</div>";
    }).join("");

    if (nudge) {
      if (!loggedIn && window.ToeflAuth && ToeflAuth.isConfigured && ToeflAuth.isConfigured()) {
        nudge.innerHTML =
          '<div class="cloud-nudge">' +
            '<span><b>Simpan ke Cloud & Peringkat:</b> Masuk dengan Google agar skor aman lintas perangkat.</span>' +
            '<a class="btn btn-primary btn-sm" href="/login">Masuk Google</a>' +
          '</div>';
      } else {
        nudge.innerHTML = "";
      }
    }
  }

  function clearHistory() {
    openModal(
      "<h3>Hapus riwayat lokal?</h3>" +
      "<p>Semua riwayat skor yang tersimpan di browser ini akan dihapus. Data cloud (jika login) tetap aman.</p>" +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" onclick="App.closeModal()">Batal</button>' +
        '<button class="btn btn-danger" onclick="App.confirmClearHistory()">Ya, hapus</button>' +
      "</div>"
    );
  }
  function confirmClearHistory() {
    closeModal();
    ToeflStore.del("history.v1");
    renderHistory();
    showToast("Riwayat lokal dihapus.");
  }

  /* ══════════ TEST SHELL ══════════ */
  function enterTestShell() {
    document.body.classList.add("in-test");
    $("palette-fab").style.display = "";
  }
  function exitTestShell() {
    stopTimer(); stopAudio(); guardUnbind();
    document.body.classList.remove("in-test");
    closePaletteSheet();
    document.querySelector(".landing-root").style.display = "";
    renderResumeBanner();
    renderSetsGrid();
    window.scrollTo({ top: 0 });
  }

  function shellSetSection(name) {
    var modeTag = STATE.practiceMode ? " · Latihan" : " · Mock";
    $("tb-crumb").innerHTML = "Section" + modeTag + "<b id='tb-section'>" + SECTION_META[name].title + "</b>";
  }

  function shellUpdateProgress() {
    var total = STATE.flat.length, answered = Object.keys(STATE.answers).length;
    $("tb-progress-fill").style.transform = "scaleX(" + (total ? (answered / total) : 0) + ")";
    $("tb-progressbar").setAttribute("aria-valuenow", total ? Math.round(answered / total * 100) : 0);
    $("tb-progress-lbl").textContent = answered + " / " + total + " answered";
    $("tb-qpos").textContent = "Q " + (STATE.pos + 1) + " / " + total;
    $("palette-count").textContent = answered + "/" + total;
    var btn = $("palette-submit-btn");
    if (STATE.reviewed) {
      if (STATE.mode === "fulltest") {
        var idx = STATE.full.index;
        var isLast = idx >= STATE.full.sections.length - 1;
        btn.textContent = isLast ? "Lihat Hasil Akhir →" : "Lanjut " + SECTION_META[STATE.full.sections[idx + 1]].short + " →";
      } else {
        btn.textContent = "Selesai & Beranda";
      }
      btn.className = "btn palette-submit btn-accent";
    } else {
      btn.textContent = "Submit · " + (total - answered) + " left";
      btn.className = "btn palette-submit " + (answered >= total ? "btn-accent" : "btn-primary");
    }
  }

  function handlePaletteAction() {
    if (STATE.reviewed) {
      closePaletteSheet();
      if (STATE.mode === "fulltest") {
        var isLast = STATE.full.index >= STATE.full.sections.length - 1;
        if (isLast) finishFullTest();
        else continueFullTest();
      } else {
        closeAndExit();
      }
      return;
    }
    requestSubmit();
  }

  /* ══════════ TIMER ══════════ */
  function startTimer(minutes) {
    startTimerSeconds(Math.max(1, Math.round(minutes * 60)));
  }

  function startTimerSeconds(sec) {
    stopTimer();
    TIMER.remaining = sec;
    STATE.startedAt = Date.now();
    paintTimer();
    ToeflTimerUI.resetWarnings();
    TIMER.id = setInterval(function () {
      TIMER.remaining--;
      paintTimer();
      ToeflTimerUI.checkWarnings(TIMER.remaining);
      if (TIMER.remaining % 15 === 0) saveDraft();
      if (TIMER.remaining <= 0) {
        stopTimer();
        showToast("Waktu habis! Jawaban tersubmit otomatis.", "danger");
        submitSection(true);
      }
    }, 1000);
  }

  function stopTimer() { if (TIMER.id) clearInterval(TIMER.id); TIMER.id = null; }
  function paintTimer() {
    var t = $("tb-timer"), txt = $("tb-timer-text");
    if (!txt) return;
    if (STATE.reviewed) {
      txt.textContent = "Review";
      t.classList.remove("warn", "danger");
      return;
    }
    txt.textContent = fmtTime(TIMER.remaining);
    t.classList.remove("warn", "danger");
    if (TIMER.remaining <= 60) t.classList.add("danger");
    else if (TIMER.remaining <= 300) t.classList.add("warn");
  }

  /* ══════════ QUESTION FORMATTING HELPERS ══════════ */
  function formatErrorIdSentence(q, sel) {
    var sentence = String(q.question || "");
    var ranges = [];
    var occupied = [];

    function overlaps(start, end) {
      return occupied.some(function (r) { return start < r.end && end > r.start; });
    }

    q.choices.forEach(function (choice, idx) {
      var needle = String(choice || "").trim();
      if (!needle) return;
      var escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      var re = new RegExp("(^|[^A-Za-z0-9])(" + escaped + ")(?=[^A-Za-z0-9]|$)", "g");
      var m;
      while ((m = re.exec(sentence)) !== null) {
        var s = m.index + m[1].length;
        var e = s + m[2].length;
        if (!overlaps(s, e)) {
          occupied.push({ start: s, end: e });
          ranges.push({ start: s, end: e, idx: idx, text: sentence.slice(s, e) });
          break;
        }
      }
    });

    if (ranges.length < 3) return esc(sentence);
    ranges.sort(function (a, b) { return a.start - b.start; });

    var out = "", cursor = 0;
    var showVerdict = STATE.reviewed || (STATE.practiceMode && STATE.revealedQ[q.id]);
    ranges.forEach(function (r) {
      out += esc(sentence.slice(cursor, r.start));
      var cls = "err-seg";
      if (sel === r.idx) cls += " selected";
      if (showVerdict) {
        if (r.idx === q.answer) cls += " is-correct";
        else if (sel === r.idx && sel !== q.answer) cls += " is-wrong";
      }
      out += '<span class="' + cls + '" data-err-idx="' + r.idx + '" title="Pilih ' + "ABCD"[r.idx] + '">' +
        esc(r.text) + '<span class="err-tag">' + "ABCD"[r.idx] + "</span></span>";
      cursor = r.end;
    });
    out += esc(sentence.slice(cursor));
    return out;
  }

  function formatPassageParagraphs(text) {
    var raw = String(text || "").trim();
    var parts = raw.split(/\n{2,}/);
    if (parts.length === 1 && raw.length > 520) {
      // Split single long block cleanly every ~3 sentences for readability
      var sents = raw.match(/[^.!?]+[.!?]+(?:\s|$)/g);
      if (sents && sents.length >= 6) {
        parts = [];
        for (var i = 0; i < sents.length; i += 3) {
          parts.push(sents.slice(i, i + 3).join("").trim());
        }
      }
    }
    return parts.map(function (p) { return "<p>" + esc(p.trim()) + "</p>"; }).join("");
  }

  /* ══════════ REVIEW BAR & PALETTE FILTERS ══════════ */
  function renderReviewBar() {
    var bar = $("review-bar");
    if (!bar) return;
    if (!STATE.reviewed) {
      bar.style.display = "none";
      bar.innerHTML = "";
      return;
    }
    var total = STATE.flat.length;
    var correct = 0, wrong = 0, skipped = 0;
    STATE.flat.forEach(function (q) {
      var sel = STATE.answers[q.id];
      if (sel === undefined) skipped++;
      else if (sel === q.answer) correct++;
      else wrong++;
    });

    var actionHtml = "";
    if (STATE.mode === "fulltest") {
      var idx = STATE.full.index;
      var isLast = idx >= STATE.full.sections.length - 1;
      actionHtml = isLast
        ? '<button class="btn btn-accent btn-sm" onclick="App.finishFullTest()">Lihat Hasil Akhir →</button>'
        : '<button class="btn btn-accent btn-sm" onclick="App.continueFullTest()">Lanjut ' + SECTION_META[STATE.full.sections[idx + 1]].short + ' →</button>';
    } else {
      actionHtml =
        '<button class="btn btn-soft btn-sm" onclick="App.retake()">Ulangi (Acak)</button>' +
        '<button class="btn btn-primary btn-sm" onclick="App.closeAndExit()">Selesai & Beranda</button>';
    }

    bar.style.display = "flex";
    bar.innerHTML =
      '<div class="review-bar-info">' +
        '<b>Mode Review · ' + correct + "/" + total + " Benar</b>" +
        '<span>' + wrong + ' salah · ' + skipped + ' kosong · Klik nomor di navigator untuk lompat</span>' +
      '</div>' +
      '<div class="review-bar-actions">' +
        (wrong + skipped > 0 ? '<button class="btn btn-soft btn-sm" onclick="App.jumpNextWrong()">Soal Salah Berikutnya →</button>' : "") +
        actionHtml +
      '</div>';
  }

  function renderPaletteFilters() {
    var wrap = $("palette-filters");
    if (!wrap) return;
    var defs = STATE.reviewed
      ? [
          { id: "all", label: "Semua" },
          { id: "wrong", label: "Salah/Kosong" },
          { id: "correct", label: "Benar" },
          { id: "flagged", label: "Flag" }
        ]
      : [
          { id: "all", label: "Semua" },
          { id: "empty", label: "Kosong" },
          { id: "flagged", label: "Flag" }
        ];
    wrap.innerHTML = defs.map(function (d) {
      return '<button class="pal-filter-btn' + (STATE.paletteFilter === d.id ? " on" : "") + '" data-pf="' + d.id + '">' + d.label + "</button>";
    }).join("");
    wrap.querySelectorAll("[data-pf]").forEach(function (b) {
      b.addEventListener("click", function () {
        STATE.paletteFilter = b.dataset.pf;
        renderPaletteFilters();
        renderPalette();
      });
    });
  }

  /* ══════════ RENDER QUESTION ══════════ */
  function renderQuestion() {
    var q = STATE.flat[STATE.pos];
    var stage = $("qstage");
    var dir = renderQuestion._lastDir || "fwd";
    renderQuestion._lastDir = "fwd";

    // Remember passage scroll if leaving same passage
    var oldPassage = stage.querySelector(".passage-box");
    if (oldPassage && passageScrollMemo.id) {
      passageScrollMemo.top = oldPassage.scrollTop;
    }

    $("stage-qnum").textContent = "Question " + (STATE.pos + 1) + " of " + STATE.flat.length;
    $("stage-part").textContent = q.partLabel || "";

    var isReading = !!q.passage;
    stage.classList.toggle("is-reading", isReading);

    var html = '<div class="qcard' + (dir === "back" ? " back" : "") + '">';
    if (isReading) {
      html += '<div class="reading-mobile-tabs" role="tablist" aria-label="Tampilan soal Reading">' +
        '<button type="button" class="rm-tab' + (STATE.readingMobileTab === "passage" ? " on" : "") + '" data-rm-btn="passage" role="tab" aria-selected="' + (STATE.readingMobileTab === "passage") + '">Teks Bacaan</button>' +
        '<button type="button" class="rm-tab' + (STATE.readingMobileTab === "question" ? " on" : "") + '" data-rm-btn="question" role="tab" aria-selected="' + (STATE.readingMobileTab === "question") + '">Soal</button>' +
      '</div>';
      html += '<div class="reading-split" data-rm-tab="' + STATE.readingMobileTab + '">';
    }

    // Passage (reading — left column on desktop)
    if (isReading) {
      html += '<div class="passage-box" id="passage-box" style="--passage-fs:' + STATE.passageFontPx + 'px">' +
        '<div class="passage-head">' +
          '<h4>' + esc(q.passageTitle) + '</h4>' +
          '<div class="passage-tools">' +
            '<button class="passage-font-btn" type="button" onclick="App.adjustPassageFont(-1)" aria-label="Perkecil teks bacaan">A-</button>' +
            '<button class="passage-font-btn" type="button" onclick="App.adjustPassageFont(1)" aria-label="Perbesar teks bacaan">A+</button>' +
          '</div>' +
        '</div>' +
        '<div class="ptext">' + formatPassageParagraphs(q.passage) + "</div>" +
      "</div>";
    }

    if (isReading) html += '<div class="reading-qcol">';

    // Audio player (listening)
    if (q.audio) {
      var canReplay = STATE.reviewed || STATE.practiceMode;
      var sameGroupPlaying = AUDIO.groupId === q.audioGroupId && (AUDIO.state === "speaking" || AUDIO.state === "paused");
      var alreadyPlayed = !!STATE.playedAudio[q.audioGroupId];
      var statusLabel = sameGroupPlaying
        ? (AUDIO.state === "paused" ? "Paused" : "Memutar…")
        : (alreadyPlayed ? (canReplay ? "Selesai — bisa replay" : "Sudah diputar") : "Siap diputar");

      var speedHtml = canReplay
        ? '<div class="audio-speed-group" aria-label="Kecepatan audio">' +
            [0.85, 0.95, 1.1].map(function (r) {
              var lbl = r === 0.95 ? "1×" : (r === 0.85 ? "0.85×" : "1.15×");
              return '<button type="button" class="audio-speed-btn' + (Math.abs(AUDIO.rate - r) < 0.02 ? " on" : "") + '" onclick="App.setAudioRate(' + r + ')">' + lbl + "</button>";
            }).join("") +
          "</div>"
        : "";

      var replayOrRuleHtml = canReplay
        ? '<button type="button" class="audio-mini-btn" onclick="App.audioReplay()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.1"/></svg> Replay</button>'
        : '<span class="audio-rule-pill">1× Putar (Mode Ujian)</span>';

      html += '<div class="audio-player">' +
        '<div class="audio-head">' +
          '<div class="audio-title"><span class="a-ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg></span>' + esc(q.audioTitle) + "</div>" +
          '<div class="audio-badges">' +
            '<span class="audio-speaker" id="audio-speaker" style="display:none"></span>' +
            '<span class="audio-type">' + esc((q.audioType || "talk").replace(/-/g, " ")) + "</span>" +
          "</div>" +
        "</div>" +
        '<div class="audio-canvas-wrap"><canvas id="audio-canvas"></canvas><div class="audio-progress-line" id="audio-progress"></div></div>' +
        '<div class="audio-controls-row">' +
          '<button type="button" class="audio-play-btn" id="audio-play-btn" aria-label="Play audio">' +
            '<svg id="audio-icon-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"' + (AUDIO.state === "speaking" && sameGroupPlaying ? ' style="display:none"' : "") + '><polygon points="6 3 20 12 6 21 6 3"/></svg>' +
            '<svg id="audio-icon-pause" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"' + (AUDIO.state === "speaking" && sameGroupPlaying ? "" : ' style="display:none"') + '><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>' +
          "</button>" +
          replayOrRuleHtml +
          speedHtml +
          '<div class="audio-status' + (AUDIO.state === "speaking" && sameGroupPlaying ? " playing" : "") + '" id="audio-status"><span class="live-dot"></span><span id="audio-status-text">' + statusLabel + "</span></div>" +
        "</div>";

      // Transcript visible in Review Mode!
      if (STATE.reviewed && window.ToeflTTS && ToeflTTS.parseSegments) {
        var segs = ToeflTTS.parseSegments(q.audio);
        html += '<details class="transcript-box"><summary><span>Transkrip Audio (Mode Review)</span><span>Lihat teks ▾</span></summary><div class="transcript-body">' +
          segs.map(function (sg) {
            return '<div class="transcript-line"><b>' + esc(sg.speaker) + ":</b> " + esc(sg.text) + "</div>";
          }).join("") +
          "</div></details>";
      }
      html += "</div>";
    }

    // Topic / Question-type pill in Practice or Review mode
    if ((STATE.practiceMode || STATE.reviewed) && (q.topic || q.type)) {
      var tagTxt = q.topic || String(q.type).replace(/-/g, " ").replace(/\b\w/g, function (m) { return m.toUpperCase(); });
      html += '<span class="q-topic-pill">' + esc(tagTxt) + "</span>";
    }

    // Question text (with inline error segments for Structure error-identification)
    var sel = STATE.answers[q.id];
    if (STATE.section === "structure" && q.type === "error-identification") {
      html += '<p class="q-text">' + formatErrorIdSentence(q, sel) + "</p>";
    } else {
      html += '<p class="q-text">' + esc(q.question) + "</p>";
    }

    // Choices
    html += '<div class="choices">';
    q.choices.forEach(function (c, i) {
      var selected = sel === i;
      html += '<label class="choice' + (selected ? " selected" : "") + '" data-cl="1" data-idx="' + i + '">' +
        '<input type="radio" name="' + q.id + '" value="' + i + '"' + (selected ? " checked" : "") + ">" +
        '<span class="key">' + "ABCD"[i] + "</span>" +
        '<span class="choice-body">' + esc(c) + "</span>" +
        '<span class="check"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>' +
      "</label>";
    });
    html += "</div>";

    html += '<div class="explain" id="explain-box"></div>';

    // Stage controls
    var isLast = STATE.pos === STATE.flat.length - 1;
    var nextOrSubmitBtn = "";
    if (STATE.reviewed) {
      if (!isLast) {
        nextOrSubmitBtn = '<button class="btn btn-primary" onclick="App.next()">Next <svg class="arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>';
      } else if (STATE.mode === "fulltest") {
        var idx = STATE.full.index;
        var lastSec = idx >= STATE.full.sections.length - 1;
        nextOrSubmitBtn = lastSec
          ? '<button class="btn btn-accent" onclick="App.finishFullTest()">Lihat Hasil Akhir →</button>'
          : '<button class="btn btn-accent" onclick="App.continueFullTest()">Lanjut ' + SECTION_META[STATE.full.sections[idx + 1]].short + ' →</button>';
      } else {
        nextOrSubmitBtn = '<button class="btn btn-accent" onclick="App.closeAndExit()">Selesai & Beranda</button>';
      }
    } else {
      nextOrSubmitBtn = isLast
        ? '<button class="btn btn-accent" onclick="App.requestSubmit()">Review & Submit <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>'
        : '<button class="btn btn-primary" onclick="App.next()">Next <svg class="arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>';
    }

    html += '<div class="stage-controls">' +
      '<div class="sc-group">' +
        '<button class="btn btn-soft" onclick="App.prev()" ' + (STATE.pos === 0 ? "disabled" : "") + ' aria-label="Soal sebelumnya"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg> Prev</button>' +
        '<button class="btn btn-soft btn-flag-toggle' + (STATE.flagged[q.id] ? " on" : "") + '" onclick="App.toggleFlag()" id="stage-flag-btn" aria-label="Tandai soal"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg> ' + (STATE.flagged[q.id] ? "Flagged" : "Flag") + "</button>" +
        '<button class="btn btn-soft sc-nav-btn" type="button" onclick="App.togglePaletteSheet()" aria-label="Daftar nomor soal">Nomor</button>' +
      "</div>" +
      '<div class="sc-group">' + nextOrSubmitBtn + "</div>" +
    "</div>";

    if (isReading) html += "</div></div>"; // close reading-qcol & reading-split
    html += "</div>"; // close qcard

    stage.innerHTML = html;

    // Restore passage scroll if same passage
    var newPassage = stage.querySelector(".passage-box");
    if (newPassage && q.passageId) {
      if (passageScrollMemo.id === q.passageId) {
        newPassage.scrollTop = passageScrollMemo.top;
      } else {
        passageScrollMemo = { id: q.passageId, top: 0 };
      }
    } else {
      passageScrollMemo = { id: null, top: 0 };
    }

    if (!q._firstSeenAt) q._firstSeenAt = Date.now();

    // Bind choices & inline error segments
    stage.querySelectorAll("[data-cl]").forEach(function (label) {
      label.addEventListener("click", function () { selectChoice(q, Number(label.dataset.idx)); });
    });
    stage.querySelectorAll("[data-err-idx]").forEach(function (seg) {
      seg.addEventListener("click", function () { selectChoice(q, Number(seg.dataset.errIdx)); });
    });
    stage.querySelectorAll("[data-rm-btn]").forEach(function (tab) {
      tab.addEventListener("click", function () {
        STATE.readingMobileTab = tab.dataset.rmBtn;
        var split = stage.querySelector(".reading-split");
        if (split) split.setAttribute("data-rm-tab", STATE.readingMobileTab);
        stage.querySelectorAll("[data-rm-btn]").forEach(function (b) {
          var on = b.dataset.rmBtn === STATE.readingMobileTab;
          b.classList.toggle("on", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
      });
    });

    if (STATE.reviewed) paintReviewed(q);
    else if (STATE.practiceMode && STATE.revealedQ[q.id]) revealInstant(q);

    renderReviewBar();
    renderPaletteFilters();
    renderPalette();
    shellUpdateProgress();
    paintTimer();
    if (AUDIO.state !== "speaking") drawIdleWave();
  }

  function adjustPassageFont(delta) {
    STATE.passageFontPx = Math.max(13, Math.min(20, STATE.passageFontPx + delta));
    ToeflStore.set("passageFontPx", STATE.passageFontPx);
    var pb = $("passage-box");
    if (pb) pb.style.setProperty("--passage-fs", STATE.passageFontPx + "px");
  }

  function selectChoice(q, idx) {
    if (STATE.reviewed) return;
    if (STATE.practiceMode && STATE.revealedQ[q.id]) return;
    if (STATE.answers[q.id] === idx) return;
    STATE.answers[q.id] = idx;
    if (q._firstSeenAt) {
      var spent = (Date.now() - q._firstSeenAt) / 1000;
      STATE.timings[q.id] = Math.max(STATE.timings[q.id] || 0, Math.round(spent));
    }
    document.querySelectorAll("[data-cl]").forEach(function (l) {
      var match = Number(l.dataset.idx) === idx;
      l.classList.toggle("selected", match);
      var inp = l.querySelector("input"); if (inp) inp.checked = match;
    });
    document.querySelectorAll("[data-err-idx]").forEach(function (seg) {
      seg.classList.toggle("selected", Number(seg.dataset.errIdx) === idx);
    });
    if (STATE.practiceMode && !STATE.reviewed) revealInstant(q);
    saveDraft();
    renderPalette();
    shellUpdateProgress();
    var nx = document.querySelector(".stage-controls .btn-primary");
    if (nx) {
      nx.style.transform = "translateY(-2px)";
      setTimeout(function () { nx.style.transform = ""; }, 350);
    }
  }

  function paintReviewed(q, onlyWrong) {
    var sel = STATE.answers[q.id];
    var box = $("explain-box");
    document.querySelectorAll("[data-cl]").forEach(function (l) {
      var i = Number(l.dataset.idx);
      if (i === q.answer) l.classList.add("is-correct");
      if (i === sel && sel !== q.answer) l.classList.add("is-wrong");
      if (i !== q.answer && i !== sel) l.classList.add("dim");
      l.classList.add("locked");
    });
    document.querySelectorAll("[data-err-idx]").forEach(function (seg) {
      var i = Number(seg.dataset.errIdx);
      if (i === q.answer) seg.classList.add("is-correct");
      else if (i === sel) seg.classList.add("is-wrong");
    });
    if (!box) return;
    if (sel === q.answer) {
      if (onlyWrong) { box.classList.remove("show"); return; }
      box.className = "explain show good";
      box.innerHTML = '<div class="ex-verdict"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Correct</div>' + esc(q.explanation || "");
    } else if (sel === undefined) {
      box.className = "explain show bad";
      box.innerHTML = '<div class="ex-verdict"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg> Unanswered</div>' +
        '<p class="ex-answer">Jawaban benar: <b>' + "ABCD"[q.answer] + ". " + esc(q.choices[q.answer]) + "</b></p>" + esc(q.explanation || "");
    } else {
      box.className = "explain show bad";
      box.innerHTML = '<div class="ex-verdict"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> Incorrect</div>' +
        '<p class="ex-answer">Jawaban benar: <b>' + "ABCD"[q.answer] + ". " + esc(q.choices[q.answer]) + "</b></p>" + esc(q.explanation || "");
    }
  }

  function revealInstant(q) {
    var sel = STATE.answers[q.id];
    var box = $("explain-box");
    if (!box) return;
    document.querySelectorAll("[data-cl]").forEach(function (l) {
      var i = Number(l.dataset.idx);
      if (i === q.answer) l.classList.add("is-correct");
      if (i === sel && sel !== q.answer) l.classList.add("is-wrong");
      if (i !== q.answer && i !== sel) l.classList.add("dim");
      l.classList.add("locked");
    });
    document.querySelectorAll("[data-err-idx]").forEach(function (seg) {
      var i = Number(seg.dataset.errIdx);
      if (i === q.answer) seg.classList.add("is-correct");
      else if (i === sel) seg.classList.add("is-wrong");
    });
    STATE.revealedQ[q.id] = true;
    if (sel === q.answer) {
      box.className = "explain show good";
      box.innerHTML = '<div class="ex-verdict"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Correct!</div>' + esc(q.explanation || "");
    } else {
      box.className = "explain show bad";
      box.innerHTML = '<div class="ex-verdict"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> Incorrect.</div>' +
        '<p class="ex-answer">Jawaban benar: <b>' + "ABCD"[q.answer] + ". " + esc(q.choices[q.answer]) + "</b></p>" + esc(q.explanation || "");
    }
  }

  /* ══════════ NAVIGATION ══════════ */
  function goTo(pos, dir) {
    if (pos < 0 || pos >= STATE.flat.length) return;
    var prevQ = STATE.flat[STATE.pos];
    var nextQ = STATE.flat[pos];
    renderQuestion._lastDir = dir || (pos > STATE.pos ? "fwd" : "back");
    STATE.pos = pos;
    // Only stop audio if switching to a DIFFERENT audio group!
    if (STATE.section === "listening") {
      if (!prevQ || !nextQ || prevQ.audioGroupId !== nextQ.audioGroupId) {
        stopAudio();
      }
    }
    renderQuestion();
    if (!document.body.classList.contains("in-test")) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function next() { goTo(STATE.pos + 1, "fwd"); }
  function prev() { goTo(STATE.pos - 1, "back"); }

  function jumpNextWrong() {
    var n = STATE.flat.length;
    for (var offset = 1; offset <= n; offset++) {
      var idx = (STATE.pos + offset) % n;
      var q = STATE.flat[idx];
      if (STATE.answers[q.id] !== q.answer) {
        goTo(idx, idx > STATE.pos ? "fwd" : "back");
        return;
      }
    }
    showToast("Semua soal sudah benar!");
  }

  function toggleFlag() {
    var q = STATE.flat[STATE.pos];
    if (STATE.flagged[q.id]) delete STATE.flagged[q.id];
    else STATE.flagged[q.id] = true;
    var btn = $("stage-flag-btn");
    if (btn) {
      btn.classList.toggle("on", !!STATE.flagged[q.id]);
      btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg> ' + (STATE.flagged[q.id] ? "Flagged" : "Flag");
    }
    renderPalette();
    saveDraft();
  }

  function renderPalette() {
    var grid = $("palette-grid");
    if (!grid) return;
    var f = STATE.paletteFilter || "all";
    var html = STATE.flat.map(function (q, i) {
      var sel = STATE.answers[q.id];
      var isAns = sel !== undefined;
      var isFlag = !!STATE.flagged[q.id];
      var isCorrect = isAns && sel === q.answer;
      var cls = "pal-btn";
      if (STATE.reviewed) {
        cls += isCorrect ? " rev-correct" : " rev-wrong";
      } else if (isAns) {
        cls += " answered";
      }
      if (isFlag) cls += " flagged";
      if (i === STATE.pos) cls += " current";

      var hidden = false;
      if (f === "empty" && isAns) hidden = true;
      if (f === "flagged" && !isFlag) hidden = true;
      if (f === "wrong" && isCorrect) hidden = true;
      if (f === "correct" && !isCorrect) hidden = true;
      if (hidden) cls += " is-hidden";

      return '<button class="' + cls + '" onclick="App.goTo(' + i + ')" title="Q' + (i + 1) + '">' + (i + 1) + "</button>";
    }).join("");
    grid.innerHTML = html;
  }

  /* ══════════ PALETTE SHEET (mobile) ══════════ */
  function openPaletteSheet() {
    $("test-palette").classList.add("open");
    $("palette-sheet-overlay").classList.add("open");
  }
  function closePaletteSheet() {
    var p = $("test-palette"), o = $("palette-sheet-overlay");
    if (p) p.classList.remove("open");
    if (o) o.classList.remove("open");
  }
  function togglePaletteSheet() {
    var p = $("test-palette");
    if (p.classList.contains("open")) closePaletteSheet();
    else openPaletteSheet();
  }

  /* ══════════ MODALS ══════════ */
  function openModal(html) {
    $("modal-box").innerHTML = html;
    $("modal-overlay").classList.add("open");
  }
  function closeModal() { $("modal-overlay").classList.remove("open"); }
  $("modal-overlay") && $("modal-overlay").addEventListener("click", function (e) {
    if (e.target === this) closeModal();
  });

  function requestSubmit() {
    if (STATE.reviewed) { handlePaletteAction(); return; }
    var total = STATE.flat.length, answered = Object.keys(STATE.answers).length;
    var flagged = Object.keys(STATE.flagged).length;
    var flaggedList = Object.keys(STATE.flagged).map(function (qid) {
      return STATE.flat.findIndex(function (f) { return f.id === qid; }) + 1;
    }).sort(function (a, b) { return a - b; });
    var unList = [];
    STATE.flat.forEach(function (q, i) {
      if (STATE.answers[q.id] === undefined) unList.push(i + 1);
    });
    openModal(
      "<h3>Review sebelum Submit</h3>" +
      "<p style='color:var(--text-dim);font-size:13.5px;margin-bottom:14px'>Cek dulu sebelum kunci jawaban. Skor masih bisa berubah selama belum submit.</p>" +
      "<p><b>" + answered + "</b> dari <b>" + total + "</b> soal terjawab.</p>" +
      (flagged ? "<p class='warn-p'>⚑ Ditandai: <b>Q " + flaggedList.slice(0, 12).join(", ") + (flaggedList.length > 12 ? "…" : "") + "</b></p>" : "") +
      (unList.length
        ? '<p class="bad-p">Belum dijawab: <b>Q ' + unList.slice(0, 12).join(", ") + (unList.length > 12 ? "… (" + unList.length + " lagi)" : "") + "</b></p>"
        : '<p class="ok-p">✓ Semua soal terjawab. Mantap, siap submit!</p>') +
      '<div class="modal-actions">' +
        (unList.length ? '<button class="btn btn-soft" onclick="App.goFirstEmpty()">Lompat ke soal kosong</button>' : "") +
        '<button class="btn btn-ghost" onclick="App.closeModal()">Lanjut kerja</button>' +
        '<button class="btn btn-accent" onclick="App.confirmSubmit()">Kunci & Submit</button>' +
      "</div>"
    );
  }

  function goFirstEmpty() {
    var idx = STATE.flat.findIndex(function (q) { return STATE.answers[q.id] === undefined; });
    closeModal();
    if (idx >= 0) goTo(idx);
  }

  function confirmSubmit() {
    closeModal();
    submitSection(false);
  }

  function requestExit() {
    if (STATE.reviewed) {
      closeAndExit();
      return;
    }
    openModal(
      "<h3>Keluar dari test?</h3>" +
      "<p>Draft latihan saat ini bisa disimpan untuk dilanjutkan nanti, atau dibuang.</p>" +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" onclick="App.closeModal()">Lanjut kerja</button>' +
        (STATE.mode === "section" ? '<button class="btn btn-soft" onclick="App.saveAndExit()">Simpan Draft & Keluar</button>' : "") +
        '<button class="btn btn-danger" onclick="App.forceExit()">Keluar</button>' +
      "</div>"
    );
  }

  function saveAndExit() {
    saveDraft();
    closeModal();
    exitTestShell();
    showToast("Draft tersimpan. Kamu bisa lanjutkan dari Beranda.");
  }

  function forceExit() {
    ToeflStore.del("draft");
    closeModal();
    exitTestShell();
  }

  /* ══════════ SUBMIT + REVIEW + NEXT ══════════ */
  function buildReviewSnapshot(sectionName) {
    return STATE.flat.map(function (q, i) {
      return {
        num: i + 1,
        section: sectionName,
        question: q.question,
        choices: q.choices,
        answer: q.answer,
        selected: STATE.answers[q.id],
        explanation: q.explanation || "",
        partLabel: q.partLabel || ""
      };
    });
  }

  function submitSection(timedOut) {
    stopTimer(); stopAudio(); guardUnbind();
    var score = 0, total = STATE.flat.length;
    STATE.flat.forEach(function (q) { if (STATE.answers[q.id] === q.answer) score++; });
    var answered = Object.keys(STATE.answers).length;
    var skipped = total - answered;
    var wrong = answered - score;

    STATE.results = STATE.results || {};
    STATE.results[STATE.section] = { score: score, total: total, wrong: wrong, skipped: skipped, answered: answered };
    STATE.reviewed = true;
    STATE.paletteFilter = "all";
    ToeflStore.del("draft");

    // Aggregate per-question timings & review items
    if (STATE.mode === "fulltest") {
      STATE.full.results[STATE.section] = STATE.results[STATE.section];
      Object.assign(STATE.full.allTimings, STATE.timings);
      STATE.full.reviewSections[STATE.section] = buildReviewSnapshot(STATE.section);
      showSectionTransition(timedOut, score, total);
    } else {
      showSectionResult(timedOut, score, total);
    }
  }

  function showSectionTransition(timedOut, score, total) {
    var idx = STATE.full.index;
    var isLast = idx >= STATE.full.sections.length - 1;
    var nextSec = STATE.full.sections[idx + 1];
    var pct = total ? Math.round(score / total * 100) : 0;

    openModal(
      "<h3>" + (timedOut ? "Waktu habis ⏱" : "Section selesai ✓") + "</h3>" +
      "<p><b>" + SECTION_META[STATE.section].short + ":</b> " + score + " / " + total + " benar (" + pct + "%)</p>" +
      (isLast
        ? '<p class="ok-p">Semua section selesai! Siap lihat score report lengkap?</p>'
        : "<p>Lanjut ke <b>" + SECTION_META[nextSec].title + "</b>? Timer berikutnya mulai setelah kamu menekan tombol.</p>") +
      '<div class="modal-actions">' +
        '<button class="btn btn-soft" onclick="App.reviewCurrentSection()">Review jawaban dulu</button>' +
        (isLast
          ? '<button class="btn btn-accent" onclick="App.finishFullTest()">Lihat Hasil Akhir</button>'
          : '<button class="btn btn-accent" onclick="App.continueFullTest()">Lanjut ' + SECTION_META[nextSec].short + ' →</button>') +
      "</div>"
    );
  }

  function showSectionResult(timedOut, score, total) {
    var pct = total ? Math.round(score / total * 100) : 0;
    var scaled = calculateITPScore(
      STATE.section === "listening" ? { score: score, total: total } : { score: 0, total: 50 },
      STATE.section === "structure" ? { score: score, total: total } : { score: 0, total: 40 },
      STATE.section === "reading" ? { score: score, total: total } : { score: 0, total: 50 }
    );
    var secScaled = STATE.section === "listening" ? scaled.listeningScale : STATE.section === "structure" ? scaled.structureScale : scaled.readingScale;

    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "submit_section",
        section: STATE.section,
        raw_score: score,
        raw_total: total,
        scaled_score: scaled && scaled.totalScore,
        timed_out: !!timedOut,
        mode: STATE.practiceMode ? "practice" : "mock"
      });
    } catch (e) {}

    var resultData = {
      mode: "section",
      section: STATE.section,
      listening: STATE.section === "listening" ? { score: score, total: total, wrong: total - score - (total - Object.keys(STATE.answers).length), skipped: total - Object.keys(STATE.answers).length, answered: Object.keys(STATE.answers).length } : { score: 0, total: 0 },
      structure: STATE.section === "structure" ? { score: score, total: total, wrong: total - score - (total - Object.keys(STATE.answers).length), skipped: total - Object.keys(STATE.answers).length, answered: Object.keys(STATE.answers).length } : { score: 0, total: 0 },
      reading: STATE.section === "reading" ? { score: score, total: total, wrong: total - score - (total - Object.keys(STATE.answers).length), skipped: total - Object.keys(STATE.answers).length, answered: Object.keys(STATE.answers).length } : { score: 0, total: 0 },
      timings: STATE.timings,
      date: new Date().toLocaleDateString("id-ID", { year: "numeric", month: "long", day: "numeric" }),
      setName: (STATE.set ? STATE.set.title : "Practice") + " · " + SECTION_META[STATE.section].short,
      savedAt: Date.now()
    };

    try {
      localStorage.setItem("toeflResult", JSON.stringify(resultData));
      ToeflStore.pushCapped("history.v1", resultData, 20);
      ToeflStore.set("lastReview.v1", buildReviewSnapshot(STATE.section));
    } catch (e) { /* storage unavailable */ }

    syncResultToCloud("section", resultData.setName, STATE.section, resultData.listening, resultData.structure, resultData.reading, {
      elapsed_seconds: STATE.startedAt ? Math.round((Date.now() - STATE.startedAt) / 1000) : undefined
    });

    openModal(
      "<h3>" + (timedOut ? "Waktu habis ⏱" : "Section selesai ✓") + "</h3>" +
      '<div class="review-score-row">' +
        '<div class="review-stat"><b>' + score + "/" + total + "</b><span>Benar</span></div>" +
        '<div class="review-stat"><b>' + pct + "%</b><span>Akurasi</span></div>" +
        '<div class="review-stat"><b>' + secScaled + "</b><span>Scaled Section</span></div>" +
      "</div>" +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" onclick="App.closeAndExit()">Beranda</button>' +
        '<button class="btn btn-soft" onclick="App.retake()">Ulangi (Acak)</button>' +
        '<a class="btn btn-soft" href="/result">Report Detail</a>' +
        '<button class="btn btn-accent" onclick="App.reviewCurrentSection()">Review Pembahasan</button>' +
      "</div>"
    );
  }

  function closeAndExit() { closeModal(); exitTestShell(); renderHistory(); }

  function reviewCurrentSection() {
    closeModal();
    STATE.pos = 0;
    STATE.paletteFilter = "all";
    renderQuestion._lastDir = "fwd";
    renderQuestion();
  }

  function retake() {
    closeModal();
    startSectionRun(STATE.section, STATE._dataRaw, STATE.set, STATE.mode === "fulltest");
  }

  /* ══════════ FULL TEST FLOW ══════════ */
  function continueFullTest() {
    closeModal();
    STATE.full.index++;
    var nextSec = STATE.full.sections[STATE.full.index];
    var data = STATE._fullData[nextSec];
    startSectionRun(nextSec, data, STATE.set, true);
  }

  function finishFullTest() {
    closeModal();
    var r = STATE.full.results;
    var L = r.listening || { score: 0, total: 0 },
        S = r.structure || { score: 0, total: 0 },
        R = r.reading || { score: 0, total: 0 };
    var elapsedSec = STATE.fullStartedAt ? Math.round((Date.now() - STATE.fullStartedAt) / 1000) : undefined;

    var resultData = {
      mode: "fulltest",
      listening: L, structure: S, reading: R,
      timings: STATE.full.allTimings || STATE.timings || {},
      elapsedSeconds: elapsedSec,
      date: new Date().toLocaleDateString("id-ID", { year: "numeric", month: "long", day: "numeric" }),
      setName: STATE.set ? STATE.set.title : "Full Test",
      savedAt: Date.now()
    };

    try {
      localStorage.setItem("toeflResult", JSON.stringify(resultData));
      ToeflStore.pushCapped("history.v1", resultData, 20);
      ToeflStore.del("draft");
      var combinedReview = []
        .concat(STATE.full.reviewSections.listening || [])
        .concat(STATE.full.reviewSections.structure || [])
        .concat(STATE.full.reviewSections.reading || []);
      ToeflStore.set("lastReview.v1", combinedReview);
    } catch (e) { /* storage unavailable */ }

    try {
      var itp = calculateITPScore(L.score !== undefined ? L : { score: 0, total: 0 },
                                  S.score !== undefined ? S : { score: 0, total: 0 },
                                  R.score !== undefined ? R : { score: 0, total: 0 });
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "finish_full_test",
        total_score: itp && itp.totalScore,
        listening_scale: itp && itp.listeningScale,
        structure_scale: itp && itp.structureScale,
        reading_scale: itp && itp.readingScale,
        level: itp && itp.level,
        elapsed_seconds: elapsedSec
      });
    } catch (e) {}

    syncResultToCloud("fulltest", resultData.setName, null, L, S, R, {
      elapsed_seconds: elapsedSec
    }).finally(function () {
      location.href = "/result";
    });
  }

  /* ══════════ START FLOWS ══════════ */
  function resetState() {
    STATE.answers = {};
    STATE.flagged = {};
    STATE.timings = {};
    STATE.revealedQ = {};
    STATE.playedAudio = {};
    STATE.pos = 0;
    STATE.reviewed = false;
    STATE.paletteFilter = "all";
    passageScrollMemo = { id: null, top: 0 };
    stopAudio();
    stopTimer();
  }

  function startSectionWith(sectionName, setId) {
    var set = getSet(setId);
    if (!set) return;
    if (set.type === "mixed") { showToast("Set 0 khusus Full Test", "warn"); return; }
    if (!set.files || !set.files[sectionName]) { showToast("Set ini tidak punya file " + sectionName, "danger"); return; }

    fetchJSON(set.files[sectionName]).then(function (data) {
      STATE.mode = "section";
      STATE.set = set;
      showSectionIntro(sectionName, data, set, false, function () {
        startSectionRun(sectionName, data, set, false);
      });
    }).catch(function () { showToast("Gagal memuat soal", "danger"); });
  }

  function startFullTestWith(setId) {
    var set = getSet(setId);
    if (!set) return;
    showToast("Memuat full test…", "info");
    if (set.type === "mixed") {
      var sources = manifest.sets.filter(function (s) { return s.status === "active" && s.type !== "mixed" && s.files; });
      var files = { listening: [], structure: [], reading: [] };
      sources.forEach(function (s) {
        files.listening.push(s.files.listening);
        files.structure.push(s.files.structure);
        files.reading.push(s.files.reading);
      });
      Promise.all(
        files.listening.concat(files.structure, files.reading).map(fetchJSON)
      ).then(function (allData) {
        var n = sources.length;
        var L = allData.slice(0, n), S = allData.slice(n, 2 * n), R = allData.slice(2 * n, 3 * n);
        var tgtQ = set.targetQuestions || { listening: 50, structure: 40, reading: 50 };
        var dur = set.durationMinutes || { listening: 35, structure: 25, reading: 55 };
        var fullData = {
          listening: buildMixedListening(L, tgtQ.listening, dur.listening),
          structure: buildMixedStructure(S, tgtQ.structure, dur.structure),
          reading: buildMixedReading(R, tgtQ.reading, dur.reading)
        };
        STATE.mode = "fulltest";
        STATE.set = set;
        STATE._fullData = fullData;
        STATE.full = { index: 0, results: {}, sections: ["listening", "structure", "reading"], allTimings: {}, reviewSections: {} };
        showFulltestIntro(set, fullData);
      }).catch(function (e) { console.error(e); showToast("Gagal memuat mixed test", "danger"); });
    } else {
      Promise.all([
        fetchJSON(set.files.listening),
        fetchJSON(set.files.structure),
        fetchJSON(set.files.reading)
      ]).then(function (arr) {
        var fullData = { listening: arr[0], structure: arr[1], reading: arr[2] };
        STATE.mode = "fulltest";
        STATE.set = set;
        STATE._fullData = fullData;
        STATE.full = { index: 0, results: {}, sections: ["listening", "structure", "reading"], allTimings: {}, reviewSections: {} };
        showFulltestIntro(set, fullData);
      }).catch(function () { showToast("Gagal memuat full test", "danger"); });
    }
  }

  function buildMixedListening(datas, targetQ, dur) {
    var items = [];
    datas.forEach(function (d) {
      d.items.forEach(function (item) {
        var it = JSON.parse(JSON.stringify(item));
        it.questions = it.questions.map(shuffleChoices);
        items.push(it);
      });
    });
    items = shuffle(items);
    var selected = [], total = 0;
    for (var i = 0; i < items.length && total < targetQ; i++) { selected.push(items[i]); total += items[i].questions.length; }
    return { meta: { durationMinutes: dur, totalQuestions: total, set: "set-0" }, items: selected };
  }
  function buildMixedStructure(datas, targetQ, dur) {
    var qs = [];
    datas.forEach(function (d) {
      d.items.forEach(function (q) { qs.push(shuffleChoices(JSON.parse(JSON.stringify(q)))); });
    });
    qs = shuffle(qs).slice(0, targetQ);
    return { meta: { durationMinutes: dur, totalQuestions: qs.length, set: "set-0" }, items: qs };
  }
  function buildMixedReading(datas, targetQ, dur) {
    var ps = [];
    datas.forEach(function (d) {
      d.passages.forEach(function (p) {
        var pp = JSON.parse(JSON.stringify(p));
        pp.questions = pp.questions.map(shuffleChoices);
        ps.push(pp);
      });
    });
    ps = shuffle(ps);
    var selected = [], total = 0;
    for (var i = 0; i < ps.length && total < targetQ; i++) { selected.push(ps[i]); total += ps[i].questions.length; }
    return { meta: { durationMinutes: dur, totalQuestions: total, set: "set-0" }, passages: selected };
  }

  function bindModePickCards(defaultMode) {
    document.querySelectorAll('input[name="mode-pick"]').forEach(function (r) {
      r.checked = r.value === defaultMode;
      r.addEventListener("change", function () {
        document.querySelectorAll(".mode-pick-card").forEach(function (c) { c.classList.remove("on"); });
        var p = r.closest(".mode-pick-card");
        if (p && r.checked) p.classList.add("on");
      });
    });
    var picked = document.querySelector('input[name="mode-pick"]:checked');
    if (picked) picked.closest(".mode-pick-card").classList.add("on");
  }

  function showFulltestIntro(set, fullData) {
    var totals = {
      listening: countQ("listening", fullData.listening),
      structure: countQ("structure", fullData.structure),
      reading: countQ("reading", fullData.reading)
    };
    openModal(
      "<h3>Full TOEFL ITP-like Test</h3>" +
      "<p><b>" + esc(set.title) + "</b></p>" +
      '<div class="review-score-row">' +
        '<div class="review-stat"><b>' + totals.listening + "</b><span>Listening · " + fullData.listening.meta.durationMinutes + "m</span></div>" +
        '<div class="review-stat"><b>' + totals.structure + "</b><span>Structure · " + fullData.structure.meta.durationMinutes + "m</span></div>" +
        '<div class="review-stat"><b>' + totals.reading + "</b><span>Reading · " + fullData.reading.meta.durationMinutes + "m</span></div>" +
      "</div>" +
      "<p>Alur: Listening → Structure → Reading → Score Report. Bisa review jawaban & istirahat sebentar antar section.</p>" +
      '<div class="mode-pick">' +
        '<label class="mode-pick-card">' +
          '<input type="radio" name="mode-pick" value="mock" checked>' +
          '<div class="mpc-body"><b>Mock Test</b><span>Seperti ujian asli — pembahasan setelah selesai section.</span></div>' +
        '</label>' +
        '<label class="mode-pick-card">' +
          '<input type="radio" name="mode-pick" value="practice">' +
          '<div class="mpc-body"><b>Mode Latihan</b><span>Feedback & replay audio langsung tiap soal.</span></div>' +
        '</label>' +
      "</div>" +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" onclick="App.closeModal()">Batal</button>' +
        '<button class="btn btn-accent" id="fulltest-start-btn">Mulai Listening</button>' +
      "</div>"
    );
    bindModePickCards("mock");
    var btn = $("fulltest-start-btn");
    if (btn) btn.addEventListener("click", function () {
      var picked = document.querySelector('input[name="mode-pick"]:checked');
      STATE.practiceMode = !!(picked && picked.value === "practice");
      beginFullTest();
    });
  }

  function beginFullTest() {
    closeModal();
    STATE.results = {};
    STATE.full.index = 0;
    STATE.fullStartedAt = Date.now();
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: "start_test",
        section: "fulltest",
        mode: STATE.practiceMode ? "practice" : "mock",
        is_full_test: true
      });
    } catch (e) {}
    startSectionRun("listening", STATE._fullData.listening, STATE.set, true);
  }

  function countQ(sec, d) {
    if (sec === "listening") return d.items.reduce(function (t, i) { return t + i.questions.length; }, 0);
    if (sec === "structure") return d.items.length;
    return d.passages.reduce(function (t, p) { return t + p.questions.length; }, 0);
  }

  function showSectionIntro(sectionName, data, set, isFull, onStart) {
    var total = countQ(sectionName, data);
    openModal(
      "<h3>" + SECTION_META[sectionName].title + "</h3>" +
      '<div class="review-score-row">' +
        '<div class="review-stat"><b>' + total + "</b><span>Soal</span></div>" +
        '<div class="review-stat"><b>' + data.meta.durationMinutes + " mnt</b><span>Waktu</span></div>" +
        '<div class="review-stat"><b>' + esc(set.title) + "</b><span>Set</span></div>" +
      "</div>" +
      "<p>Timer jalan setelah kamu mulai. Bisa flag soal yang ragu, jawab dengan klik atau keyboard A–D.</p>" +
      (sectionName === "listening" ? '<p class="warn-p">🎧 Pakai headphone atau speaker yang jelas untuk hasil terbaik.</p>' : "") +
      '<div class="mode-pick">' +
        '<label class="mode-pick-card">' +
          '<input type="radio" name="mode-pick" value="mock" checked>' +
          '<div class="mpc-body"><b>Mock Test</b><span>Seperti tes asli — tanpa pembahasan sampai submit.</span></div>' +
        '</label>' +
        '<label class="mode-pick-card">' +
          '<input type="radio" name="mode-pick" value="practice">' +
          '<div class="mpc-body"><b>Mode Latihan</b><span>Pembahasan langsung + bisa replay & atur kecepatan audio.</span></div>' +
        '</label>' +
      "</div>" +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" onclick="App.closeModal()">Batal</button>' +
        '<button class="btn btn-accent" id="section-start-btn">Mulai</button>' +
      "</div>"
    );
    bindModePickCards("mock");
    var btn = $("section-start-btn");
    if (btn) btn.addEventListener("click", function () {
      var picked = document.querySelector('input[name="mode-pick"]:checked');
      STATE.practiceMode = !!(picked && picked.value === "practice");
      try {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
          event: "start_test",
          section: sectionName,
          mode: STATE.practiceMode ? "practice" : "mock",
          is_full_test: !!isFull
        });
      } catch (e) {}
      closeModal();
      onStart();
    });
  }

  function startSectionRun(sectionName, data, set, isFull) {
    resetState();
    STATE.mode = isFull ? "fulltest" : "section";
    STATE.section = sectionName;
    STATE.set = set;
    STATE._dataRaw = data;
    STATE.data = data;
    STATE.flat = flatten(sectionName, cloneShuffled(sectionName, data));
    STATE._shuffledRef = STATE.flat;

    enterTestShell();
    shellSetSection(sectionName);
    renderQuestion();
    startTimer(data.meta.durationMinutes);
    if (!STATE.practiceMode) guardBind();
  }

  function cloneShuffled(section, data) {
    var d = JSON.parse(JSON.stringify(data));
    if (section === "listening") {
      d.items = shuffle(d.items);
      d.items.forEach(function (it) { it.questions = shuffle(it.questions).map(shuffleChoices); });
    } else if (section === "structure") {
      d.items = shuffle(d.items).map(shuffleChoices);
    } else {
      d.passages = shuffle(d.passages);
      d.passages.forEach(function (p) { p.questions = shuffle(p.questions).map(shuffleChoices); });
    }
    return d;
  }

  /* ══════════ AUDIO (TTS Multi-Speaker) ══════════ */
  function drawIdleWave() {
    var cv = $("audio-canvas");
    if (!cv) return;
    var ctx = cv.getContext("2d");
    var w = cv.width = cv.offsetWidth * devicePixelRatio;
    var h = cv.height = cv.offsetHeight * devicePixelRatio;
    ctx.clearRect(0, 0, w, h);
    var bars = 56, gap = w / bars;
    for (var i = 0; i < bars; i++) {
      var bh = (0.2 + Math.abs(Math.sin(i * 0.55)) * 0.35) * h;
      ctx.fillStyle = "rgba(79,140,255,0.55)";
      ctx.beginPath();
      roundRect(ctx, i * gap + gap * 0.22, (h - bh) / 2, gap * 0.56, bh, 3 * devicePixelRatio);
      ctx.fill();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
  }

  function animateWave() {
    if (AUDIO.state !== "speaking") return;
    var cv = $("audio-canvas");
    if (!cv) return;
    var ctx = cv.getContext("2d");
    var w = cv.width, h = cv.height;
    var t = performance.now() / 1000;
    ctx.clearRect(0, 0, w, h);
    var bars = 56, gap = w / bars;
    for (var i = 0; i < bars; i++) {
      var amp = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.7 + t * 6) * Math.sin(t * 3 + i * 0.13));
      var bh = amp * h * 0.9;
      ctx.fillStyle = "rgba(45,212,191," + (0.45 + amp * 0.4) + ")";
      ctx.beginPath();
      roundRect(ctx, i * gap + gap * 0.22, (h - bh) / 2, gap * 0.56, bh, 3 * devicePixelRatio);
      ctx.fill();
    }
    if (AUDIO.estDur > 0) {
      var p = Math.min(1, (performance.now() - AUDIO.startedAt) / AUDIO.estDur);
      var line = $("audio-progress");
      if (line) line.style.transform = "scaleX(" + p + ")";
    }
    AUDIO.raf = requestAnimationFrame(animateWave);
  }

  function setAudioStatus(text, playing, speakerLabel) {
    var st = $("audio-status"), tx = $("audio-status-text");
    if (tx) tx.textContent = text;
    if (st) st.classList.toggle("playing", !!playing);
    var pp = $("audio-icon-play"), pi = $("audio-icon-pause");
    if (pp && pi) {
      pp.style.display = playing ? "none" : "";
      pi.style.display = playing ? "" : "none";
    }
    var sp = $("audio-speaker");
    if (sp) {
      if (speakerLabel && playing) {
        sp.textContent = speakerLabel;
        sp.style.display = "inline-block";
      } else {
        sp.style.display = "none";
      }
    }
  }

  function currentAudioText() {
    var q = STATE.flat[STATE.pos];
    return q && q.audio ? q : null;
  }

  function setAudioRate(r) {
    AUDIO.rate = r;
    ToeflStore.set("audioRate", r);
    document.querySelectorAll(".audio-speed-btn").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("onclick").indexOf("(" + r + ")") !== -1);
    });
    if (AUDIO.state === "speaking" || AUDIO.state === "paused") {
      audioReplay();
    }
  }

  function audioToggle() {
    var q = currentAudioText();
    if (!q) return;
    if (AUDIO.state === "speaking") { audioPause(); return; }
    if (AUDIO.state === "paused") { audioResume(); return; }
    if (STATE.playedAudio[q.audioGroupId] && !STATE.reviewed && !STATE.practiceMode) {
      showToast("Di mode ujian, audio hanya diputar 1 kali.", "warn");
      return;
    }
    audioPlay();
  }

  function speakSegmentQueue(token, q) {
    if (token !== AUDIO.token || AUDIO.state === "idle") return;
    if (AUDIO.segIdx >= AUDIO.segments.length) {
      AUDIO.state = "idle";
      STATE.playedAudio[q.audioGroupId] = true;
      var canReplay = STATE.reviewed || STATE.practiceMode;
      setAudioStatus(canReplay ? "Selesai — bisa replay" : "Selesai diputar", false);
      if (AUDIO.raf) cancelAnimationFrame(AUDIO.raf);
      drawIdleWave();
      var line = $("audio-progress"); if (line) line.style.transform = "scaleX(1)";
      return;
    }
    var seg = AUDIO.segments[AUDIO.segIdx];
    var utter = new SpeechSynthesisUtterance(seg.text);
    ToeflTTS.applyVoice(utter, seg.role, AUDIO.rate, seg.pitch);
    utter.onstart = function () {
      if (token !== AUDIO.token) return;
      setAudioStatus("Memutar…", true, seg.speaker);
    };
    utter.onend = function () {
      if (token !== AUDIO.token) return;
      AUDIO.segIdx++;
      setTimeout(function () { speakSegmentQueue(token, q); }, 280);
    };
    utter.onerror = function () {
      if (token !== AUDIO.token) return;
      AUDIO.state = "idle";
      setAudioStatus("Audio error", false);
      if (AUDIO.raf) cancelAnimationFrame(AUDIO.raf);
      drawIdleWave();
    };
    speechSynthesis.speak(utter);
  }

  function audioPlay() {
    var q = currentAudioText();
    if (!q || !window.ToeflTTS || !ToeflTTS.isSupported()) {
      setAudioStatus("TTS tidak didukung browser ini", false);
      return;
    }
    ToeflTTS.cancel();
    AUDIO.token++;
    var token = AUDIO.token;
    AUDIO.groupId = q.audioGroupId;
    AUDIO.segments = ToeflTTS.parseSegments ? ToeflTTS.parseSegments(q.audio) : [{ speaker: "Narrator", role: "narrator", pitch: 1, text: q.audio }];
    AUDIO.segIdx = 0;
    AUDIO.state = "speaking";
    AUDIO.startedAt = performance.now();
    AUDIO.estDur = Math.max(3500, (q.audio.length / 15) * 1000 / AUDIO.rate);
    STATE.playedAudio[q.audioGroupId] = true;
    animateWave();
    speakSegmentQueue(token, q);
  }

  function audioPause() {
    if (AUDIO.state !== "speaking") return;
    speechSynthesis.pause();
    AUDIO.state = "paused";
    setAudioStatus("Paused", false);
    if (AUDIO.raf) cancelAnimationFrame(AUDIO.raf);
  }

  function audioResume() {
    if (AUDIO.state !== "paused") return;
    speechSynthesis.resume();
    AUDIO.state = "speaking";
    setAudioStatus("Memutar…", true);
    animateWave();
  }

  function audioReplay() {
    var q = currentAudioText();
    if (!q) return;
    if (STATE.section && !STATE.reviewed && !STATE.practiceMode) {
      showToast("Di tes asli audio tidak bisa diulang. Fokus dengarkan!", "warn");
      return;
    }
    stopAudio();
    var line = $("audio-progress"); if (line) line.style.transform = "scaleX(0)";
    audioPlay();
  }

  function stopAudio() {
    AUDIO.token++;
    AUDIO.state = "idle";
    AUDIO.groupId = null;
    if (AUDIO.raf) cancelAnimationFrame(AUDIO.raf);
    AUDIO.raf = null;
    if (window.ToeflTTS) ToeflTTS.cancel();
  }

  /* ══════════ CLOUD SYNC ══════════ */
  function syncResultToCloud(mode, setName, section, L, S, R, extraOps) {
    if (!window.ToeflAuth || !ToeflAuth.ready || !ToeflAuth.ready()) return Promise.resolve();
    return ToeflAuth.saveResult(mode, setName, section, L, S, R, extraOps);
  }

  /* ══════════ ANTI TAB-SWITCH (Mock Test only) ══════════ */
  function guardBind() {
    if (guard.bound || !STATE.section || STATE.reviewed || STATE.practiceMode) return;
    guard.bound = true;
    document.addEventListener("visibilitychange", guardHandler);
    window.addEventListener("blur", guardHandler);
  }
  function guardUnbind() {
    guard.bound = false; guard.count = 0; guard.locked = false;
    document.removeEventListener("visibilitychange", guardHandler);
    window.removeEventListener("blur", guardHandler);
  }
  function guardHandler() {
    if (!STATE.section || STATE.reviewed || STATE.practiceMode || guard.locked) return;
    if (document.hidden || document.hasFocus() === false) {
      guard.count++;
      if (guard.count >= 3) {
        guard.locked = true;
        showToast("Terlalu sering keluar tab. Section disubmit otomatis.", "danger");
        submitSection(true);
      } else {
        openModal(
          "<h3>⚠️ Jangan keluar dari halaman</h3>" +
          "<p>Ini pelanggaran <b>" + guard.count + " dari 3</b>. Di tes TOEFL asli, keluar halaman = diskualifikasi.</p>" +
          '<div class="modal-actions"><button class="btn btn-accent" onclick="App.closeModal()">Kembali mengerjakan</button></div>'
        );
      }
    }
  }
  var guard = { count: 0, bound: false, locked: false };

  /* ══════════ DRAFT ══════════ */
  function saveDraft() {
    try {
      if (STATE.mode === "section" && !STATE.reviewed && STATE.flat.length) {
        ToeflStore.set("draft", {
          section: STATE.section,
          setId: STATE.set ? STATE.set.id : null,
          setTitle: STATE.set ? STATE.set.title : "Practice",
          practiceMode: !!STATE.practiceMode,
          remainingSec: TIMER.remaining,
          flat: STATE.flat,
          answers: STATE.answers,
          flagged: STATE.flagged,
          timings: STATE.timings,
          revealedQ: STATE.revealedQ,
          pos: STATE.pos,
          savedAt: Date.now()
        });
      }
    } catch (e) { /* ignore */ }
  }

  /* ══════════ PICKERS (landing) ══════════ */
  function openSectionPicker(sectionName) {
    var completed = getCompletedSetNames();
    openModal(
      "<h3>" + SECTION_META[sectionName].title + "</h3>" +
      "<p>Pilih paket latihan — cocok mulai dari Set 1 (10 soal) atau langsung paket 50 soal:</p>" +
      '<div class="picker-list">' +
      manifest.sets.filter(function (s) { return s.status === "active" && s.type !== "mixed"; }).map(function (s) {
        var meta = setLevelMeta(s);
        var qCount = sectionTotals(s, sectionName) || "?";
        var done = isSetCompleted(s.title, completed);
        return '<button class="picker-item" onclick="App.closeModal();App.startSectionWith(\'' + sectionName + "','" + s.id + "')\">" +
          '<div class="picker-item-main">' +
            '<b>' + esc(s.title) + (done ? ' <span style="color:var(--ok);font-size:12px">✓</span>' : "") + "</b>" +
            '<span>' + esc(meta.label) + "</span>" +
          "</div>" +
          '<div class="picker-item-meta">' +
            '<span class="picker-pill">' + qCount + " soal</span>" +
          "</div>" +
        "</button>";
      }).join("") +
      "</div>"
    );
  }

  function openFullTestPicker() {
    var completed = getCompletedSetNames();
    openModal(
      "<h3>Full TOEFL ITP-like Test</h3>" +
      "<p>Pilih paket simulasi (Listening → Structure → Reading → Score Report):</p>" +
      '<div class="picker-list">' +
      manifest.sets.filter(function (s) { return s.status === "active"; }).map(function (s) {
        var meta = setLevelMeta(s);
        var done = isSetCompleted(s.title, completed);
        var l = sectionTotals(s, "listening") || "?";
        var st = sectionTotals(s, "structure") || "?";
        var r = sectionTotals(s, "reading") || "?";
        var isFeatured = s.type === "mixed" || s.id === "set-6";
        return '<button class="picker-item' + (isFeatured ? " featured" : "") + '" onclick="App.closeModal();App.startFullTestWith(\'' + s.id + "')\">" +
          '<div class="picker-item-main">' +
            '<b>' + esc(s.title) + (done ? ' <span style="color:var(--ok);font-size:12px">✓</span>' : "") + "</b>" +
            '<span>' + l + "L · " + st + "S · " + r + "R · " + esc(meta.label) + "</span>" +
          "</div>" +
          '<div class="picker-item-meta">' +
            (s.type === "mixed" ? '<span class="picker-pill star">★ Acak</span>' : '<span class="picker-pill">' + (Number(l) + Number(st) + Number(r)) + " soal</span>") +
          "</div>" +
        "</button>";
      }).join("") +
      "</div>"
    );
  }

  /* ══════════ AUTOSTART FROM ?autostart= ══════════ */
  function handleAutostart() {
    try {
      var params = new URLSearchParams(location.search);
      var auto = params.get("autostart");
      if (!auto) return;
      params.delete("autostart");
      var clean = location.pathname + (params.toString() ? "?" + params.toString() : "") + location.hash;
      history.replaceState(null, "", clean);

      loadManifest().then(function () {
        if (auto.indexOf("fulltest") === 0) {
          var parts = auto.split(":");
          if (parts[1]) startFullTestWith(parts[1]);
          else openFullTestPicker();
        } else if (auto.indexOf("section:") === 0) {
          var sp = auto.split(":");
          var sec = sp[1] || "listening";
          var sid = sp[2];
          if (sid) startSectionWith(sec, sid);
          else openSectionPicker(sec);
        }
      });
    } catch (e) { /* noop */ }
  }

  /* ══════════ KEYBOARD ══════════ */
  function onKey(e) {
    if (!document.body.classList.contains("in-test")) return;
    if ($("modal-overlay").classList.contains("open")) {
      if (e.key === "Escape") closeModal();
      return;
    }
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    var q = STATE.flat[STATE.pos];
    var k = e.key.toLowerCase();
    if (k >= "a" && k <= "d") {
      var idx = k.charCodeAt(0) - 97;
      if (q && idx < q.choices.length) selectChoice(q, idx);
    } else if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft") prev();
    else if (k === "f") toggleFlag();
    else if (k === "p" && STATE.section === "listening") audioToggle();
  }

  /* ══════════ PUBLIC API ══════════ */
  window.App = {
    closeModal: closeModal,
    requestSubmit: requestSubmit,
    confirmSubmit: confirmSubmit,
    handlePaletteAction: handlePaletteAction,
    requestExit: requestExit,
    saveAndExit: saveAndExit,
    forceExit: forceExit,
    next: next,
    prev: prev,
    jumpNextWrong: jumpNextWrong,
    goTo: function (i) { goTo(i > STATE.pos ? (renderQuestion._lastDir = "fwd", i) : (renderQuestion._lastDir = "back", i)); closePaletteSheet(); },
    goFirstEmpty: goFirstEmpty,
    toggleFlag: toggleFlag,
    adjustPassageFont: adjustPassageFont,
    reviewCurrentSection: reviewCurrentSection,
    retake: retake,
    closeAndExit: closeAndExit,
    continueFullTest: continueFullTest,
    finishFullTest: finishFullTest,
    beginFullTest: beginFullTest,
    startSectionWith: startSectionWith,
    startFullTestWith: startFullTestWith,
    audioToggle: audioToggle,
    audioReplay: function () { audioReplay(); },
    setAudioRate: setAudioRate,
    togglePaletteSheet: togglePaletteSheet,
    closePaletteSheet: closePaletteSheet,
    openSectionPicker: function (sec) {
      loadManifest().then(function () { openSectionPicker(sec); });
    },
    openFullTestPicker: function () {
      loadManifest().then(openFullTestPicker);
    },
    clearHistory: clearHistory,
    confirmClearHistory: confirmClearHistory
  };

  /* ══════════ INIT ══════════ */
  document.addEventListener("DOMContentLoaded", function () {
    STATE.passageFontPx = ToeflStore.get("passageFontPx", 15) || 15;
    AUDIO.rate = ToeflStore.get("audioRate", 0.95) || 0.95;

    initTheme();
    initReveal();
    initGuide();
    renderResumeBanner();
    renderHistory();
    loadManifest().then(function () {
      renderSetsGrid();
      handleAutostart();
    }).catch(function () {
      var g = $("sets-grid");
      if (g) g.innerHTML = "<p style='color:var(--bad)'>Gagal memuat manifest soal.</p>";
    });
    document.addEventListener("keydown", onKey);
    new ResizeObserver(function () { if ($("audio-canvas") && AUDIO.state !== "speaking") drawIdleWave(); })
      .observe($("qstage"));
    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#audio-play-btn")) audioToggle();
    });
    if (window.innerWidth < 980) $("palette-fab").style.display = "";
  });
})();
