"use strict";

(function () {
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function animateNumber(el, target, duration) {
    if (!el) return;
    var start = performance.now();
    function tick(now) {
      var p = Math.min((now - start) / duration, 1);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(e * target);
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function animateRing(percent) {
    var ring = document.getElementById("score-ring-progress");
    if (!ring) return;
    var C = 502.65;
    ring.style.transition = "stroke-dashoffset 1.5s cubic-bezier(0.4,0,0.2,1)";
    ring.style.strokeDashoffset = C * (1 - Math.max(0, Math.min(100, percent)) / 100);
  }

  function setBar(id, pct) {
    var el = document.getElementById(id);
    if (el) setTimeout(function () { el.style.width = pct + "%"; }, 200);
  }

  function getHistory() {
    try {
      var h = localStorage.getItem("toefl.history.v1");
      return h ? JSON.parse(h) : [];
    } catch (e) { return []; }
  }

  function fmtElapsed(sec) {
    if (!sec || sec <= 0) return "";
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + "m " + s + "d";
  }

  var currentShareText = "";

  function init() {
    var data = null;
    try {
      var raw = localStorage.getItem("toeflResult");
      data = raw ? JSON.parse(raw) : null;
    } catch (e) {}

    if (!data) {
      data = { listening: { score: 30, total: 50 }, structure: { score: 25, total: 40 }, reading: { score: 35, total: 50 }, date: "Contoh Score Report", setName: "Demo Result" };
    }

    var L = data.listening || { score: 0, total: 0 },
        S = data.structure || { score: 0, total: 0 },
        R = data.reading || { score: 0, total: 0 };

    var hasL = L.total > 0, hasS = S.total > 0, hasR = R.total > 0;
    var isSingleSection = (hasL + hasS + hasR) === 1;

    var itp = calculateITPScore(
      hasL ? L : { score: 0, total: 50 },
      hasS ? S : { score: 0, total: 40 },
      hasR ? R : { score: 0, total: 50 }
    );

    var cefr = getCEFRBand(itp.totalScore);
    var subtitle = (data.date || "");
    if (data.elapsedSeconds) subtitle += " · Waktu " + fmtElapsed(data.elapsedSeconds);
    setText("result-date", subtitle);
    setText("result-set", data.setName || "Full Test");
    if (isSingleSection) {
      setText("card-badge", "TOEFL Section Practice Report");
      setText("score-ring-label", "Section Scaled");
    }

    // Ring & hero display
    var ringValue = itp.totalScore;
    var ringPct = ((itp.totalScore - 310) / (677 - 310)) * 100;
    if (isSingleSection) {
      var singleScale = hasL ? itp.listeningScale : (hasS ? itp.structureScale : itp.readingScale);
      var singleMax = hasR ? 67 : 68;
      ringValue = singleScale;
      ringPct = ((singleScale - 31) / (singleMax - 31)) * 100;
      setText("score-max", "/ " + singleMax);
    }

    animateNumber(document.getElementById("score-number"), ringValue, 1200);
    animateRing(ringPct);

    var badge = document.getElementById("cefr-level");
    if (isSingleSection) {
      var activeSecName = hasL ? "Listening" : hasS ? "Structure" : "Reading";
      var activeSecData = hasL ? L : hasS ? S : R;
      var secAcc = activeSecData.total ? Math.round(activeSecData.score / activeSecData.total * 100) : 0;
      if (badge) { badge.textContent = secAcc + "%"; badge.style.background = "var(--primary)"; }
      var heroDesc = document.getElementById("cefr-label");
      if (heroDesc) {
        heroDesc.innerHTML = "Hasil latihan bagian <b>" + activeSecName + "</b>: <b>" + activeSecData.score + "/" + activeSecData.total + "</b> benar (Scaled " + ringValue + "). Kerjakan Full Test untuk estimasi skor ITP 310–677 lengkap.";
      }
    } else {
      if (badge) { badge.textContent = cefr.level; badge.style.background = cefr.color; }
      var heroDescFull = document.getElementById("cefr-label");
      if (heroDescFull) {
        heroDescFull.innerHTML = "Level kamu: <b>" + cefr.level + " — " + cefr.label + "</b>. " +
          "Skor " + itp.totalScore + " dari 677. " +
          (itp.totalScore >= 627 ? "Luar biasa! Kamu sangat siap menghadapi tes TOEFL asli." :
           itp.totalScore >= 543 ? "Bagus! Tinggal poles beberapa bagian lagi untuk tembus 600+." :
           itp.totalScore >= 460 ? "Cukup baik. Fokus naikkan section terlemah untuk kejar target beasiswa." :
           "Awal yang bagus — latihan rutin 30 menit sehari akan menaikkan skormu.");
      }
    }

    // Section cards
    function paintSecCard(name, secData, scaledVal, hasData) {
      var card = document.getElementById("card-" + name);
      if (!hasData) {
        if (card) card.classList.add("untested");
        setText("s-" + name + "-scaled", "–");
        setText("s-" + name + "-raw", "Belum dites");
        var det = document.getElementById("d-" + name);
        if (det) det.innerHTML = '<a class="btn btn-soft btn-sm" style="min-height:32px;padding:4px 10px;font-size:11.5px" href="/?autostart=section:' + name + '">Latihan →</a>';
        return;
      }
      var pct = secData.total ? secData.score / secData.total * 100 : 0;
      setText("s-" + name + "-scaled", scaledVal);
      setText("s-" + name + "-raw", secData.score + " / " + secData.total);
      setBar("bar-" + name, pct);
      var el = document.getElementById("d-" + name);
      if (el) {
        var wrong = secData.wrong != null ? secData.wrong : Math.max(0, (secData.answered != null ? secData.answered : secData.total) - secData.score);
        var skipped = secData.skipped != null ? secData.skipped : (secData.answered != null ? secData.total - secData.answered : 0);
        el.innerHTML =
          '<span class="sec-chip c">✓ ' + secData.score + ' benar</span>' +
          '<span class="sec-chip w">✗ ' + wrong + ' salah</span>' +
          (skipped ? '<span class="sec-chip s">○ ' + skipped + ' kosong</span>' : '');
      }
    }
    paintSecCard("listening", L, itp.listeningScale, hasL);
    paintSecCard("structure", S, itp.structureScale, hasS);
    paintSecCard("reading", R, itp.readingScale, hasR);

    var totalCorrect = L.score + S.score + R.score;
    var totalQ = L.total + S.total + R.total;
    var accuracy = totalQ ? Math.round(totalCorrect / totalQ * 100) : 0;
    setText("stat-correct", totalCorrect + " / " + totalQ);
    animateNumber(document.getElementById("accuracy-value"), accuracy, 1000);

    // CEFR scale highlight
    var segments = document.querySelectorAll(".cefr-segment");
    var levelMap = { "A1": 0, "A2": 0, "B1": 1, "B2": 2, "C1": 3 };
    var activeIdx = levelMap[cefr.level] || 0;
    segments.forEach(function (seg, i) {
      seg.classList.toggle("active", !isSingleSection && i === activeIdx);
    });

    // Weakest section focus recommendation
    var focusWrap = document.getElementById("focus-rec-wrap");
    if (focusWrap && !isSingleSection && hasL && hasS && hasR) {
      var list = [
        { id: "listening", label: "Listening", val: itp.listeningScale },
        { id: "structure", label: "Structure", val: itp.structureScale },
        { id: "reading", label: "Reading", val: itp.readingScale }
      ].sort(function (a, b) { return a.val - b.val; });
      var weak = list[0];
      focusWrap.innerHTML =
        '<div class="focus-rec">' +
          '<div>' +
            '<b>Rekomendasi Fokus: Latih ' + weak.label + ' (Scaled ' + weak.val + ')</b>' +
            '<span>Bagian ' + weak.label + ' adalah peluang tercepat untuk mendongkrak total skormu.</span>' +
          '</div>' +
          '<a class="btn btn-primary btn-sm" href="/?autostart=section:' + weak.id + '">Latih ' + weak.label + ' →</a>' +
        '</div>';
    } else if (focusWrap && isSingleSection) {
      focusWrap.innerHTML =
        '<div class="focus-rec">' +
          '<div>' +
            '<b>Siap ukur skor total 310–677?</b>' +
            '<span>Coba Full Test (Listening + Structure + Reading) untuk estimasi skor TOEFL ITP lengkap.</span>' +
          '</div>' +
          '<a class="btn btn-accent btn-sm" href="/?autostart=fulltest">Mulai Full Test →</a>' +
        '</div>';
    }

    // Share text
    currentShareText = isSingleSection
      ? "Skor latihan " + (data.setName || "TOEFL") + " saya di TOEFL Yuk: " + totalCorrect + "/" + totalQ + " (" + accuracy + "% · Scaled " + ringValue + "). Latihan gratis di https://toeflyuk.my.id"
      : "Estimasi skor TOEFL ITP saya di TOEFL Yuk: " + itp.totalScore + "/677 (" + cefr.level + " · L:" + itp.listeningScale + " S:" + itp.structureScale + " R:" + itp.readingScale + "). Latihan gratis di https://toeflyuk.my.id";

    // Benchmarks
    (function renderBenchmarks() {
      var list = document.getElementById("bench-list");
      if (!list) return;
      if (isSingleSection) {
        list.closest(".bench-wrap").style.display = "none";
        return;
      }
      var targets = [
        { name: "S1 / SMA / Masuk kerja umum", desc: "Level entry", target: 450 },
        { name: "LPDP S2 dalam negeri", desc: "Beasiswa magister", target: 500 },
        { name: "LPDP S3 / S2 luar negeri", desc: "Beasiswa doktoral / S2 LN", target: 530 },
        { name: "CPNS dengan syarat bahasa", desc: "Formasi tertentu", target: 475 },
        { name: "BUMN tingkat officer", desc: "Rekrutmen bersama", target: 450 },
        { name: "Standar sertifikasi internasional", desc: "Benchmark maksimal latihan", target: 600 }
      ];
      list.innerHTML = targets.map(function (t) {
        var pass = itp.totalScore >= t.target;
        var delta = t.target - itp.totalScore;
        return '<div class="bench-row' + (pass ? ' passed' : '') + '">' +
          '<div class="bench-info"><div class="bench-name">' + t.name + '</div>' +
          '<div class="bench-desc">' + t.desc + '</div></div>' +
          '<span class="bench-target">' + t.target + '+</span>' +
          '<span class="bench-status ' + (pass ? 'ok' : 'miss') + '">' +
          (pass ? '✓ Tercapai' : '▲ +' + delta) + '</span></div>';
      }).join("");
    })();

    // Pacing analysis
    (function renderPacing() {
      var wrap = document.getElementById("pace-wrap");
      if (!wrap || !data.timings) return;
      var arr = [];
      for (var k in data.timings) { if (Object.prototype.hasOwnProperty.call(data.timings, k)) arr.push(data.timings[k]); }
      if (!arr.length) return;
      var total = arr.reduce(function (a, b) { return a + b; }, 0);
      var avg = Math.round(total / arr.length);
      var sorted = arr.slice().sort(function (a, b) { return b - a; });
      var top3 = sorted.slice(0, 3);
      var variance = sorted[0] / Math.max(1, sorted[sorted.length - 1]);
      wrap.style.display = "block";
      var list = document.getElementById("pace-list");
      list.innerHTML =
        '<div class="bench-row"><div class="bench-info"><div class="bench-name">Rata-rata per soal</div>' +
          '<div class="bench-desc">' + arr.length + ' soal dijawab dengan tracking waktu</div></div>' +
          '<span class="bench-target">' + avg + ' dtk</span><span class="bench-status ok">' +
          (avg <= 40 ? '✓ Ideal' : avg <= 60 ? '⚠ Sedang' : '⏱ Perlu dipercepat') + '</span></div>' +
        top3.map(function (s, i) {
          return '<div class="bench-row"><div class="bench-info"><div class="bench-name">Soal paling lambat #' + (i + 1) + '</div>' +
            '<div class="bench-desc">Review soal ini — bisa jadi pola yang perlu dilatih</div></div>' +
            '<span class="bench-target">' + s + ' dtk</span></div>';
        }).join("") +
        (variance > 5 ? '<div class="bench-row"><div class="bench-info"><div class="bench-name">⚠ Variansi waktu besar</div>' +
          '<div class="bench-desc">Ada soal yang dijawab sangat cepat dan ada yang lama. Latih konsistensi pacing.</div></div>' +
          '<span class="bench-target">×' + variance.toFixed(1) + '</span></div>' : "");
    })();

    // Previous comparison
    var hist = getHistory();
    var comp = document.getElementById("prev-comparison");
    if (comp && hist.length > 1 && !isSingleSection) {
      var prev = null, cur = hist[hist.length - 1];
      for (var i = hist.length - 2; i >= 0; i--) {
        if (hist[i].listening && hist[i].listening.total && hist[i].structure && hist[i].structure.total && hist[i].reading && hist[i].reading.total) {
          if (hist[i].savedAt !== cur.savedAt) { prev = hist[i]; break; }
        }
      }
      if (prev) {
        var pItp = calculateITPScore(prev.listening, prev.structure, prev.reading);
        var delta = itp.totalScore - pItp.totalScore;
        comp.innerHTML = "Attempt Full Test sebelumnya: <b>" + pItp.totalScore + "</b> (" + esc(prev.date || "") + ") — " +
          (delta > 0 ? "<span class='delta-up'>▲ +" + delta + " poin</span>" :
           delta < 0 ? "<span class='delta-down'>▼ " + delta + " poin</span>" :
           "<span style='color:var(--text-faint)'>Tidak berubah</span>");
        comp.style.display = "block";
      }
    }

    // Review pembahasan terakhir
    renderLastReview();
  }

  function renderLastReview() {
    var wrap = document.getElementById("review-wrap");
    var list = document.getElementById("rev-list");
    if (!wrap || !list || !window.ToeflStore) return;
    var items = ToeflStore.get("lastReview.v1", []);
    if (!Array.isArray(items) || !items.length) return;
    wrap.style.display = "block";

    var btnWrong = document.getElementById("rev-filter-wrong");
    var btnAll = document.getElementById("rev-filter-all");

    function paint(onlyWrong) {
      var filtered = onlyWrong ? items.filter(function (it) { return it.selected !== it.answer; }) : items;
      if (!filtered.length) {
        list.innerHTML = '<p style="color:var(--ok);font-weight:700;text-align:center;padding:18px 0">🎉 Semua soal di sesi terakhir terjawab benar!</p>';
        return;
      }
      list.innerHTML = filtered.slice(0, 60).map(function (it) {
        var ok = it.selected === it.answer;
        var yourAns = it.selected !== undefined && it.choices[it.selected] !== undefined
          ? "ABCD"[it.selected] + ". " + esc(it.choices[it.selected])
          : "<i>Tidak dijawab</i>";
        var rightAns = it.choices && it.choices[it.answer] !== undefined
          ? "ABCD"[it.answer] + ". " + esc(it.choices[it.answer])
          : "";
        return '<div class="rev-q ' + (ok ? "ok" : "bad") + '">' +
          '<div class="rev-q-top"><span>' + esc((it.section || "").toUpperCase()) + " · " + esc(it.partLabel || ("Q" + it.num)) + '</span><span>' + (ok ? "✓ Benar" : "✗ Salah/Kosong") + '</span></div>' +
          '<div class="rev-q-text">' + esc(it.question) + '</div>' +
          '<div class="rev-q-ans">Jawaban kamu: <b>' + yourAns + '</b>' + (!ok ? ' · Benar: <b style="color:var(--ok)">' + rightAns + '</b>' : '') + '</div>' +
          (it.explanation ? '<div class="rev-q-exp">' + esc(it.explanation) + '</div>' : '') +
        '</div>';
      }).join("");
    }

    if (btnWrong && btnAll) {
      btnWrong.addEventListener("click", function () {
        btnWrong.classList.add("on"); btnAll.classList.remove("on"); paint(true);
      });
      btnAll.addEventListener("click", function () {
        btnAll.classList.add("on"); btnWrong.classList.remove("on"); paint(false);
      });
    }
    paint(true);
  }

  function saveImage() {
    var card = document.getElementById("result-card");
    if (!card) return;
    if (typeof html2canvas === "undefined") {
      if (window.showToast) showToast("Pustaka export belum siap. Coba lagi saat online.", "warn");
      return;
    }
    html2canvas(card, { backgroundColor: null, scale: 2, useCORS: true, logging: false }).then(function (canvas) {
      var link = document.createElement("a");
      link.download = "TOEFL-Score-" + Date.now() + ".png";
      link.href = canvas.toDataURL("image/png");
      link.click();
    });
  }

  function shareScore() {
    if (!currentShareText) return;
    if (navigator.share) {
      navigator.share({ title: "Skor TOEFL Yuk", text: currentShareText, url: "https://toeflyuk.my.id/" }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(currentShareText).then(function () {
        if (window.showToast) showToast("Ringkasan skor disalin ke clipboard!");
      });
    }
  }

  function attach(id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener("click", fn);
  }

  attach("btn-save-image", saveImage);
  attach("btn-share-score", shareScore);
  attach("btn-try-again", function () { window.location.href = "/#mulai"; });
  attach("btn-home", function () { window.location.href = "./"; });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();
