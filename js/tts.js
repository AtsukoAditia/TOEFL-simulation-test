/**
 * tts.js - ToeflTTS: natural-rate Web Speech API helpers for Listening audio.
 * Parses multi-speaker scripts (M:, W:, Narrator., Student., Professor., etc.)
 * into clean segments without reading speaker labels aloud, and varies voices/pitch.
 */
(function () {
  "use strict";

  var NATURAL_RATE = 0.95;
  var cachedVoices = null;

  var SPEAKER_RE = /(?:^|(?<=[.!?]\s))\b(Narrator|M|Man|Male|W|Woman|Female|Student|Professor|Advisor|Librarian|Employee|Assistant|Lecturer|Doctor|Host|Guest|Speaker\s*[12A-B])\s*[:.]/g;

  var ROLE_MAP = {
    narrator: { label: "Narrator", role: "narrator", pitch: 1.0 },
    m:        { label: "Man",      role: "male",     pitch: 0.92 },
    man:      { label: "Man",      role: "male",     pitch: 0.92 },
    male:     { label: "Man",      role: "male",     pitch: 0.92 },
    w:        { label: "Woman",    role: "female",   pitch: 1.10 },
    woman:    { label: "Woman",    role: "female",   pitch: 1.10 },
    female:   { label: "Woman",    role: "female",   pitch: 1.10 },
    student:  { label: "Student",  role: "female",   pitch: 1.08 },
    professor:{ label: "Professor",role: "male",     pitch: 0.93 },
    advisor:  { label: "Advisor",  role: "male",     pitch: 0.94 },
    librarian:{ label: "Librarian",role: "female",   pitch: 1.08 },
    employee: { label: "Employee", role: "male",     pitch: 0.95 },
    assistant:{ label: "Assistant",role: "female",   pitch: 1.06 },
    lecturer: { label: "Lecturer", role: "male",     pitch: 0.94 },
    doctor:   { label: "Doctor",   role: "male",     pitch: 0.94 },
    host:     { label: "Host",     role: "narrator", pitch: 1.0 },
    guest:    { label: "Guest",    role: "female",   pitch: 1.06 }
  };

  function loadVoices() {
    if (!("speechSynthesis" in window)) return [];
    var v = speechSynthesis.getVoices() || [];
    if (v.length) cachedVoices = v;
    return v;
  }

  function pickEnglishVoices() {
    var voices = (cachedVoices && cachedVoices.length) ? cachedVoices : loadVoices();
    var en = voices.filter(function (v) { return v.lang && v.lang.indexOf("en") === 0; });
    if (!en.length) return { narrator: null, male: null, female: null };

    var femalePrefs = ["Google US English", "Samantha", "Zira", "Aria", "Jenny", "Karen", "Victoria"];
    var malePrefs = ["Daniel", "David", "Alex", "Mark", "Guy", "Google UK English Male"];

    var female = null;
    for (var i = 0; i < femalePrefs.length && !female; i++) {
      female = en.find(function (v) { return v.name.indexOf(femalePrefs[i]) !== -1; });
    }
    var male = null;
    for (var j = 0; j < malePrefs.length && !male; j++) {
      male = en.find(function (v) { return v.name.indexOf(malePrefs[j]) !== -1; });
    }
    var fallback = en.find(function (v) { return v.lang === "en-US"; }) || en[0];
    return {
      narrator: fallback,
      female: female || fallback,
      male: male || fallback
    };
  }

  function parseSegments(rawText) {
    var text = String(rawText || "").trim();
    if (!text) return [];
    var matches = [];
    var m;
    SPEAKER_RE.lastIndex = 0;
    while ((m = SPEAKER_RE.exec(text)) !== null) {
      matches.push({ index: m.index, len: m[0].length, raw: m[1] });
    }
    if (!matches.length) {
      return [{ speaker: "Narrator", role: "narrator", pitch: 1.0, text: text }];
    }
    var out = [];
    if (matches[0].index > 0) {
      var head = text.slice(0, matches[0].index).trim();
      if (head) out.push({ speaker: "Narrator", role: "narrator", pitch: 1.0, text: head });
    }
    for (var i = 0; i < matches.length; i++) {
      var cur = matches[i];
      var start = cur.index + cur.len;
      var end = (i + 1 < matches.length) ? matches[i + 1].index : text.length;
      var body = text.slice(start, end).trim();
      if (!body) continue;
      var key = cur.raw.toLowerCase().replace(/\s+/g, "");
      var info = ROLE_MAP[key] || {
        label: cur.raw,
        role: key.indexOf("2") !== -1 || key.indexOf("b") !== -1 ? "female" : "male",
        pitch: key.indexOf("2") !== -1 || key.indexOf("b") !== -1 ? 1.08 : 0.94
      };
      out.push({ speaker: info.label, role: info.role, pitch: info.pitch, text: body });
    }
    return out.length ? out : [{ speaker: "Narrator", role: "narrator", pitch: 1.0, text: text }];
  }

  function applyNaturalVoice(utterance, role, rate, pitch) {
    var pool = pickEnglishVoices();
    var voice = (role && pool[role]) || pool.narrator;
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || "en-US";
    } else {
      utterance.lang = "en-US";
    }
    utterance.rate = typeof rate === "number" ? rate : NATURAL_RATE;
    utterance.pitch = typeof pitch === "number" ? pitch : 1.0;
    utterance.volume = 1;
    return utterance;
  }

  function cancel() {
    if ("speechSynthesis" in window) {
      try { speechSynthesis.cancel(); } catch (e) { /* noop */ }
    }
  }

  function isSupported() {
    return "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  }

  if ("speechSynthesis" in window) {
    loadVoices();
    if (typeof speechSynthesis.onvoiceschanged !== "undefined") {
      speechSynthesis.onvoiceschanged = function () {
        cachedVoices = null;
        loadVoices();
      };
    }
  }

  window.ToeflTTS = {
    NATURAL_RATE: NATURAL_RATE,
    isSupported: isSupported,
    parseSegments: parseSegments,
    pickVoice: function () { return pickEnglishVoices().narrator; },
    applyVoice: applyNaturalVoice,
    cancel: cancel
  };
})();
