/* ============================================================
   app.js — renders every page from window.SITE_CONTENT
   Pages: home (index.html) · handbook (handbook.html) ·
          protocols (protocols.html) · officer (officer.html?i=)
   ============================================================ */
(function () {
  "use strict";

  var C = window.SITE_CONTENT;
  var LS_LANG = "pd.lang", LS_THEME = "pd.theme";
  var lang = localStorage.getItem(LS_LANG) || C.site.lang || "ar";
  var theme = localStorage.getItem(LS_THEME) || C.site.theme || "dark";
  var PAGE = document.body.getAttribute("data-page") || "home";
  var beatTimer = null, beatIndex = 0, secObserver = null;

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function t(v) {
    if (v == null) return "";
    if (typeof v === "string" || typeof v === "number") return String(v);
    return v[lang] != null ? v[lang] : (v.ar != null ? v.ar : (v.en != null ? v.en : ""));
  }
  function tOther(v) {
    if (!v || typeof v !== "object") return "";
    var other = lang === "ar" ? "en" : "ar";
    var val = v[other];
    return (val && val !== t(v)) ? val : "";
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function timeHtml(tm) {
    return esc(String(tm || "").replace(":", "|")).replace("|", " <em>:</em> ");
  }
  function getSec(id) {
    for (var i = 0; i < C.sections.length; i++) if (C.sections[i].id === id) return C.sections[i];
    return null;
  }
  function rosterSec() { return getSec("roster"); }
  function officerHref(i) { return "officer.html?i=" + i; }
  function stateClass(m) { return m.state === "on" ? "on" : (m.state === "vacation" ? "vac" : "off"); }

  /* ---------- API (server.js) ---------- */
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
    if (opts.body) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var err = new Error(data.message || ("HTTP " + r.status));
          err.data = data; err.status = r.status;
          throw err;
        }
        return data;
      });
    });
  }

  /* ---------- TOP NAV (01…06) ---------- */
  function renderTopnav() {
    var el = document.getElementById("topnav");
    if (!el) {
      el = document.createElement("nav");
      el.className = "topnav";
      el.id = "topnav";
      document.body.insertBefore(el, document.body.firstChild);
    }
    el.setAttribute("aria-label", "Top navigation");
    el.innerHTML = (C.topnav || []).map(function (n) {
      var active = !!(n.page && n.page === PAGE);
      return '<a class="tn-item' + (active ? " on" : "") + (n.hot ? " hot" : "") + '" href="' + esc(n.href) + '"' + (active ? ' aria-current="page"' : '') + '>' +
        '<span>' + esc(t(n.label)) + '</span><i>' + esc(n.num) + '</i>' +
        (n.hot ? '<span class="tn-dot" aria-hidden="true"></span>' : '') + '</a>';
    }).join("");
  }

  /* ============================================================
     HUD
     ============================================================ */
  function renderHud() {
    var s = C.site;
    var sun = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    var moon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    $("#hud").innerHTML =
      '<a class="hud-brand" href="index.html">' +
        '<span class="crest"><span>' + esc(t(s.crest)) + '</span></span>' +
        '<span class="ident"><b>' + esc(t(s.name)) + '</b>' +
        '<span class="tag"><i>◉</i>' + esc(t(s.tag)) + '</span></span>' +
      '</a>' +
      '<div class="hud-actions">' +
        '<div class="hud-console">' +
          '<span class="hud-live"><span class="dot"></span><span class="lbl">ONLINE</span><b>' + esc(s.online) + '</b></span>' +
          '<button class="hud-theme" id="themeBtn" type="button" aria-label="Theme">' + (theme === "dark" ? sun : moon) + '</button>' +
          '<div class="hud-lang" role="group" aria-label="Language">' +
            '<button type="button" data-lang="ar" class="' + (lang === "ar" ? "on" : "") + '">AR</button>' +
            '<button type="button" data-lang="en" class="' + (lang === "en" ? "on" : "") + '">EN</button>' +
          '</div>' +
        '</div>' +
        '<a class="hud-join' + (s.joinOpen ? "" : " shut") + '" href="' + esc(s.joinHref) + '"><span>' + esc(t(s.joinLabel)) + '</span></a>' +
      '</div>';
    $("#themeBtn").addEventListener("click", function () {
      theme = theme === "dark" ? "light" : "dark";
      localStorage.setItem(LS_THEME, theme);
      document.documentElement.setAttribute("data-theme", theme);
      renderHud();
    });
    $$(".hud-lang button").forEach(function (b) {
      b.addEventListener("click", function () {
        var next = b.getAttribute("data-lang");
        if (next === lang) return;
        lang = next;
        localStorage.setItem(LS_LANG, lang);
        boot();
      });
    });
  }

  /* ============================================================
     RAIL
     ============================================================ */
  function renderRail(r) {
    var el = $("#rail");
    if (!el || !r) { if (el) el.style.display = "none"; return; }
    el.style.display = "";
    var n = r.stops.length;
    var stopsHtml = r.stops.map(function (st, i) {
      var top = ((i + 0.5) / n * 100).toFixed(2);
      return '<button type="button" class="rail-stop" data-go="' + esc(st.go) + '" style="top:' + top + '%"><i></i><u>' +
        esc(st.time + " " + t(st.label)) + '</u></button>';
    }).join("");
    el.innerHTML =
      '<div class="rail-clock"><b>' + esc(r.start) + '</b><span>' + esc(t(r.watch)) + '</span></div>' +
      '<div class="rail-track"><span class="rail-line"></span><span class="rail-fill" id="railFill"></span>' +
      '<span class="rail-now" id="railNow"></span><div class="rail-stops">' + stopsHtml + '</div></div>' +
      '<div class="rail-foot"><span>' + esc(t(r.end)) + '</span><b>' + esc(r.start) + '</b></div>';

    $$(".rail-stop").forEach(function (b) {
      b.addEventListener("click", function () {
        var target = document.getElementById(b.getAttribute("data-go"));
        if (target) target.scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function updateRail(activeId) {
    var stops = $$(".rail-stop");
    if (!stops.length) return;
    var idx = -1;
    for (var i = 0; i < stops.length; i++) if (stops[i].getAttribute("data-go") === activeId) idx = i;
    if (idx < 0) idx = 0;
    stops.forEach(function (b, k) {
      b.classList.toggle("on", k === idx);
      b.classList.toggle("done", k < idx);
    });
    var n = stops.length;
    var pct = n > 1 ? (idx / (n - 1)) * 100 : 0;
    var fill = $("#railFill"), now = $("#railNow");
    if (fill) fill.style.height = pct + "%";
    if (now) now.style.top = pct + "%";
  }

  /* ============================================================
     HERO (home only)
     ============================================================ */
  function renderHero() {
    var h = C.hero, cam = h.cam;
    var beats = h.beats.map(function (b, i) {
      var gauge = "";
      if (b.gauge && b.gauge.length) {
        gauge = '<div class="gauge">' + b.gauge.map(function (g) {
          return '<div><span>' + esc(t(g.label)) + '</span><b>' + esc(g.value) + '</b><em>' + esc(t(g.unit)) + '</em></div>';
        }).join("") + '</div>';
      }
      return '<div class="beat' + (b.alert ? " alert" : "") + (i === 0 ? " on main-beat" : "") + '" data-beat="' + i + '">' +
        '<span class="tx' + (b.alert ? " alert" : "") + '"><i>◉</i>' + esc(t(b.tag)) + '</span>' +
        '<h1' + (i === 0 ? ' class="beat-title-main"' : '') + '>' + esc(t(b.title)) + '</h1>' +
        (b.sub ? '<span class="sub' + (i === 0 ? ' beat-sub-main' : '') + '">' + esc(t(b.sub)) + '</span>' : '') +
        gauge +
      '</div>';
    }).join("");
    var dots = h.beats.map(function (_, i) {
      return '<button type="button" data-dot="' + i + '" class="' + (i === 0 ? "on" : "") + '" aria-label="' + (i + 1) + '"></button>';
    }).join("");

    $("#hero").innerHTML =
      '<div class="cam" aria-hidden="true">' +
        '<span class="cnr tl"></span><span class="cnr tr"></span><span class="cnr bl"></span><span class="cnr br"></span>' +
        '<div class="cam-row cam-top"><span class="cam-rec"><i></i>REC</span><span>' + esc(cam.id) + '</span><span class="cam-tc" id="camTc">06:00:00:00</span></div>' +
        '<div class="cam-row cam-bot"><span>' + esc(cam.geo) + '</span>' +
          '<span class="cam-sig"><i></i><i></i><i></i><i></i></span>' +
          '<span class="cam-loc"><span>' + esc(t(cam.loc)) + '</span><em>·</em><span>' + esc(t(cam.sector)) + '</span></span></div>' +
        '<div class="cam-scroll"><span>' + esc(t(cam.scroll)) + '</span><i></i></div>' +
      '</div>' +
      '<div class="beats">' + beats + '</div>' +
      '<div class="hero-dots">' + dots + '</div>';

    $$(".hero-dots button").forEach(function (b) {
      b.addEventListener("click", function () { showBeat(parseInt(b.getAttribute("data-dot"), 10), true); });
    });
    startBeats();
    startTimecode();
  }

  function showBeat(i, userAction) {
    var all = $$(".beat");
    if (!all.length) return;
    beatIndex = (i + all.length) % all.length;
    all.forEach(function (el, k) { el.classList.toggle("on", k === beatIndex); });
    $$(".hero-dots button").forEach(function (el, k) { el.classList.toggle("on", k === beatIndex); });
    if (userAction) startBeats();
  }

  function startBeats() {
    if (beatTimer) clearInterval(beatTimer);
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (C.hero.beats.length < 2) return;
    beatTimer = setInterval(function () { showBeat(beatIndex + 1); }, 7000);
  }

  function startTimecode() {
    var el = $("#camTc");
    if (!el) return;
    var frames = 0;
    setInterval(function () {
      frames = (frames + 1) % 24;
      var total = 6 * 3600 + Math.floor(Date.now() / 1000) % 3600;
      var hh = String(Math.floor(total / 3600) % 24).padStart(2, "0");
      var mm = String(Math.floor(total / 60) % 60).padStart(2, "0");
      var ss = String(total % 60).padStart(2, "0");
      el.textContent = hh + ":" + mm + ":" + ss + ":" + String(frames).padStart(2, "0");
    }, 125);
  }

  /* ============================================================
     SECTION HEADER
     ============================================================ */
  function sectionHead(s) {
    var other = tOther(s.title);
    return '<div class="incident" data-reveal>' +
      '<div class="inc-top">' +
        '<span class="inc-code">' + esc(t(s.code)) + '</span>' +
        '<span class="inc-time">' + timeHtml(s.time) + '</span>' +
        (s.issue ? '<span class="inc-no">' + esc(t(s.issue)) + '</span>' : '') +
      '</div>' +
      '<div class="inc-rule"></div>' +
      '<h2 class="inc-h"><span class="en">' + esc(t(s.title)) + '</span>' +
        (other ? '<span class="ar">' + esc(other) + '</span>' : '') +
      '</h2>' +
    '</div>' +
    (s.note ? '<p class="sec-note" data-reveal>' + esc(t(s.note)) + '</p>' : '');
  }

  /* ---------- BOARD ---------- */
  function secBoard(s) {
    return '<div class="board" data-reveal>' + s.stats.map(function (st) {
      return '<div class="board-cell">' +
        '<span class="board-code">' + esc(t(st.code)) + '</span>' +
        '<span class="board-val">' + esc(st.value) + '</span>' +
        '<span class="board-lab">' + esc(t(st.label)) + '</span>' +
        '<span class="board-sub">' + esc(t(st.sub)) + '</span>' +
      '</div>';
    }).join("") + '</div>';
  }

  /* ---------- SHORTCUTS (department orders) ---------- */
  function secShortcuts(s) {
    return '<div class="orders" data-reveal>' + (s.items || []).map(function (o, i) {
      return '<a class="doc-card" href="' + esc(o.href || "#") + '">' +
        '<span class="file">' + esc(o.code + " · " + o.tag) + '</span>' +
        '<b>' + esc(t(o.title)) + '</b>' +
        '<p>' + esc(t(o.desc)) + '</p>' +
        '<span class="open">' + esc(t(o.cta || { ar: "افتح القسم", en: "OPEN SECTION" })) + ' →</span>' +
      '</a>';
    }).join("") + '</div>';
  }

  /* ---------- rank insignia (inline SVG) ---------- */
  function star(cx, cy, r) {
    var pts = [];
    for (var k = 0; k < 10; k++) {
      var ang = -Math.PI / 2 + k * Math.PI / 5;
      var rr = k % 2 ? r * 0.42 : r;
      pts.push((cx + Math.cos(ang) * rr).toFixed(1) + ',' + (cy + Math.sin(ang) * rr).toFixed(1));
    }
    return '<polygon points="' + pts.join(" ") + '"/>';
  }
  function chevron(y) { return '<path d="M7 ' + (y + 6) + ' L18 ' + y + ' L29 ' + (y + 6) + ' v4.5 L18 ' + (y + 4.5) + ' L7 ' + (y + 10.5) + ' z"/>'; }
  function bar(y, x, w) { return '<rect x="' + (x == null ? 8 : x) + '" y="' + y + '" width="' + (w || 20) + '" height="3"/>'; }
  function insignia(rank) {
    var g = '';
    switch (rank) {
      case "Chiefs": g = star(18, 10, 5) + star(9, 17, 3) + star(27, 17, 3) + bar(24) + bar(29); break;
      case "High Commander": g = star(18, 11, 6) + star(8, 18, 3) + star(28, 18, 3) + bar(26); break;
      case "Colonel": g = star(18, 12, 6) + bar(23) + bar(28); break;
      case "Major": g = star(11, 14, 4.5) + star(25, 14, 4.5) + bar(26); break;
      case "Captain": g = bar(11, 6, 24) + bar(17, 6, 24) + star(18, 27, 3.4); break;
      case "First Lieutenant": g = bar(12, 7, 22) + bar(18, 7, 22); break;
      case "Lieutenant": g = bar(15, 7, 22); break;
      case "Staff Sergeant": g = chevron(5) + chevron(12) + chevron(19) + star(18, 31, 2.6); break;
      case "First Sergeant": g = chevron(5) + chevron(12) + chevron(19) + star(18, 30, 3); break;
      case "Sergeant": g = chevron(8) + chevron(15) + chevron(22); break;
      case "Senior Officer": g = chevron(11) + chevron(18); break;
      case "Officer III": g = bar(11, 8, 20) + bar(17, 8, 20) + bar(23, 8, 20); break;
      case "Officer II": g = bar(12, 8, 20) + bar(19, 8, 20); break;
      case "Officer I": g = bar(16, 8, 20); break;
      case "Solo Cadet": g = '<path d="M8 15 L18 22 L28 15 v4.5 L18 26.5 L8 19.5 z"/>'; break;
      default: g = '<path d="M18 6 L29 11 v9 c0 6 -5 10 -11 12 c-6 -2 -11 -6 -11 -12 v-9 z" fill="none" stroke="#e12b45" stroke-width="2"/>'; break;
    }
    return '<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" fill="#e12b45">' + g + '</svg>';
  }

  /* ---------- CHAIN OF COMMAND (built from the roster sheet) ---------- */
  function secCommand(s) {
    var rs = rosterSec();
    var members = rs ? rs.members : [];
    var html = "";
    (s.tiers || []).forEach(function (tier) {
      tier.ranks.forEach(function (rank) {
        var list = [];
        members.forEach(function (m, i) {
          if (m.rank === rank) list.push({ m: m, i: i });
        });
        if (!list.length) return;
        var cards = list.map(function (x) {
          var m = x.m;
          var who = m.name ? esc(m.name) : esc(t({ ar: "شاغر", en: "VACANT" }));
          var sub = (m.admin ? esc(t(m.admin)) + ' <em>·</em> ' : '') + esc(t(tier.label));
          return '<a class="chain-card' + (m.name ? "" : " is-vacant") + '" href="' + officerHref(x.i) + '">' +
            '<span class="chain-ins">' + insignia(rank) + '</span>' +
            '<span class="chain-who"><b>' + who + '</b>' +
              '<span class="chain-sub">' + sub + '</span>' +
              '<em class="chain-rank">' + esc(rank) + '</em>' +
            '</span>' +
            '<span class="chain-id">' + esc(m.id) + '</span>' +
          '</a>';
        }).join("");
        html += '<div class="chain-dept">' +
          '<div class="chain-dept-h"><b>' + esc(rank) + '</b><i></i></div>' +
          '<div class="chain-row">' + cards + '</div>' +
        '</div>';
      });
    });
    return '<div class="chain" data-reveal>' + html + '</div>';
  }

  /* ---------- DEPLOYMENT (units from the roster wings) ---------- */
  function secDeployment(s) {
    var rs = rosterSec();
    var members = rs ? rs.members : [];
    var rows = (s.units || []).map(function (u) {
      var count = members.filter(function (m) { return (m.wings || []).indexOf(u.wing) >= 0; }).length;
      return { u: u, count: count };
    });
    var max = 1;
    rows.forEach(function (r) { if (r.count > max) max = r.count; });
    return '<div class="units" data-reveal>' + rows.map(function (r) {
      var u = r.u;
      var total = 24;
      var on = Math.max(1, Math.round(r.count / max * total));
      var bars = "";
      for (var k = 0; k < total; k++) bars += '<i class="' + (k >= total - on ? "on" : "") + '"></i>';
      return '<a class="unit" href="unit.html?u=' + esc(u.id) + '" style="--u:' + esc(u.color || "var(--cyan)") + '">' +
        '<span class="unit-n"><b>' + r.count + '</b><em>' + esc(t({ ar: "ضابط", en: "OFFICERS" })) + '</em></span>' +
        '<span class="unit-mid">' +
          '<span class="unit-code">' + esc(u.code) + '</span>' +
          '<span class="unit-name">' + esc(t({ ar: u.ar, en: u.ar })) + '</span>' +
          '<span class="unit-alt">' + esc(u.en) + '</span>' +
          '<div class="unit-bars" aria-hidden="true">' + bars + '</div>' +
        '</span>' +
        '<span class="unit-go">' + esc(t({ ar: "عرض الأعضاء", en: "View members" })) + '</span>' +
      '</a>';
    }).join("") + '</div>' +
    '<p class="tbl-hint" data-reveal>' + esc(t({ ar: "الأعداد محسوبة من الونقات المسجلة في جدول العسكر.", en: "Counts are taken from the wings recorded in the roster sheet." })) + '</p>';
  }

  /* ---------- MOTOR POOL ---------- */
  function carSvg(type) {
    var body = {
      sedan: 'M20 86 L30 66 Q42 54 80 51 L120 36 Q142 31 170 35 L206 51 L276 59 Q298 63 302 78 L302 86 Z',
      sports: 'M14 88 L34 72 Q58 62 92 57 L134 42 Q160 36 190 42 L232 56 Q286 62 306 76 L306 88 Z',
      suv: 'M18 86 L26 58 Q32 44 52 42 L84 42 L108 24 Q126 20 160 22 L214 24 L232 48 L286 56 Q304 60 306 78 L306 86 Z',
      pickup: 'M16 86 L24 62 Q30 48 50 46 L86 46 L108 26 L152 26 L166 48 L214 48 L258 50 L292 60 Q306 64 306 78 L306 86 Z'
    }[type] || 'M20 86 L30 66 Q42 54 80 51 L120 36 Q142 31 170 35 L206 51 L276 59 Q298 63 302 78 L302 86 Z';
    var win = type === "sports"
      ? 'M92 58 L134 45 Q156 40 180 45 L214 57 Z'
      : (type === "suv"
        ? 'M88 43 L108 27 L160 26 L205 28 L219 44 Z'
        : (type === "pickup"
          ? 'M90 45 L109 29 L149 29 L159 45 Z'
          : 'M86 50 L121 39 Q142 35 166 39 L198 51 Z'));
    return '<svg class="mp-car" viewBox="0 0 320 112" aria-hidden="true">' +
      '<ellipse cx="160" cy="102" rx="138" ry="7" fill="#000" opacity=".45"/>' +
      '<path d="' + body + '" fill="#101c2e" stroke="#4a74c4" stroke-opacity=".6" stroke-width="1.4"/>' +
      '<path d="' + win + '" fill="#4a74c4" fill-opacity=".16" stroke="#4a74c4" stroke-opacity=".45" stroke-width="1"/>' +
      '<circle cx="88" cy="90" r="17" fill="#060b13" stroke="#e12b45" stroke-width="2"/><circle cx="88" cy="90" r="6" fill="#e12b45"/>' +
      '<circle cx="250" cy="90" r="17" fill="#060b13" stroke="#e12b45" stroke-width="2"/><circle cx="250" cy="90" r="6" fill="#e12b45"/>' +
      '<rect x="30" y="66" width="9" height="5" fill="#ff3348"/><rect x="294" y="70" width="8" height="5" fill="#ff2d4a"/>' +
      (type === "pickup" ? '<rect x="168" y="50" width="84" height="14" fill="#101c2e" stroke="#4a74c4" stroke-opacity=".35"/>' : '') +
    '</svg>';
  }
  function vehicleView(v) {
    return '<div class="mp-card">' +
      '<div class="mp-art"><span class="mp-watermark">' + esc(v.cls) + '</span>' + carSvg(v.type) + '</div>' +
      '<div class="mp-info">' +
        '<div class="mp-top"><span class="mp-code">' + esc(v.code) + '</span><span class="mp-brand">' + esc(v.brand) + '</span></div>' +
        '<h3>' + esc(v.name) + '</h3>' +
        '<p>' + esc(t({ ar: v.desc, en: v.desc })) + '</p>' +
        '<dl class="mp-specs">' +
          '<div><dt>' + esc(t({ ar: "الفئة", en: "CLASS" })) + '</dt><dd>' + esc(v.cls) + '</dd></div>' +
          '<div><dt>' + esc(t({ ar: "أقل رتبة", en: "MIN RANK" })) + '</dt><dd>' + esc(v.rank) + '</dd></div>' +
          '<div><dt>' + esc(t({ ar: "الوحدة", en: "UNIT" })) + '</dt><dd>' + esc(v.unit) + '</dd></div>' +
        '</dl>' +
        '<div class="mp-tags"><span>' + esc(v.cls) + '</span>' + (v.unit === "Speed Unit" ? '<span>WING REQUIRED</span>' : '') + '</div>' +
      '</div>' +
    '</div>';
  }
  function secMotorpool(s) {
    var list = s.vehicles || [];
    if (!list.length) return "";
    return '<div class="mp" data-reveal>' +
      '<div class="mp-main" id="mpMain">' + vehicleView(list[0]) + '</div>' +
      '<div class="mp-thumbs" role="tablist">' + list.map(function (v, i) {
        return '<button type="button" class="mp-thumb' + (i === 0 ? " on" : "") + '" data-v="' + i + '" aria-label="' + esc(v.name) + '">' +
          '<span class="mp-mini" aria-hidden="true">' + carSvg(v.type) + '</span><i>' + esc(v.code) + '</i></button>';
      }).join("") + '</div>' +
      (s.notes && s.notes.length ? '<ul class="mp-notes">' + s.notes.map(function (n) {
        return '<li>' + esc(t({ ar: n, en: n })) + '</li>';
      }).join("") + '</ul>' : '') +
    '</div>';
  }
  function bindMotorpool() {
    var list = C.motorpool.vehicles;
    var thumbs = $$(".mp-thumb");
    thumbs.forEach(function (b) {
      b.addEventListener("click", function () {
        thumbs.forEach(function (x) { x.classList.toggle("on", x === b); });
        var v = list[Number(b.getAttribute("data-v"))];
        if (v) $("#mpMain").innerHTML = vehicleView(v);
      });
    });
  }

  /* ---------- ROSTER ---------- */
  function secRoster(s) {
    var tabs = (s.tabs || []).map(function (tb, i) {
      return '<button type="button" class="tab-btn' + (i === 0 ? " on" : "") + '" data-tab="' + esc(tb.id) + '">' + esc(t(tb.label)) + '</button>';
    }).join("");
    var head = '<thead><tr>' +
      '<th>ID</th>' +
      '<th>' + esc(t({ ar: "الاسم", en: "NAME" })) + '</th>' +
      '<th>' + esc(t({ ar: "الرتبة", en: "RANK" })) + '</th>' +
      '<th>' + esc(t({ ar: "الونقات", en: "WINGS" })) + '</th>' +
      '<th>' + esc(t({ ar: "النقاط", en: "POINTS" })) + '</th>' +
      '<th>' + esc(t({ ar: "الحالة", en: "STATUS" })) + '</th>' +
    '</tr></thead>';
    var body = (s.members || []).map(function (m, i) {
      var units = (m.wings || m.units || []).map(function (u) { return '<span class="chip">' + esc(u) + '</span>'; }).join(" ");
      var href = officerHref(i);
      var name = m.name ? '<a class="m-link" href="' + href + '">' + esc(t(m.name)) + '<i>↗</i></a>'
        : '<a class="m-link vacant" href="' + href + '">' + esc(t({ ar: "شاغر", en: "VACANT" })) + '</a>';
      if (m.discord) name += '<span class="m-sub">' + esc(m.discord) + '</span>';
      var rank = '<a class="m-link plain" href="' + href + '">' + esc(t(m.rank || "")) + '</a>';
      if (m.admin) rank += '<span class="m-sub">' + esc(t(m.admin)) + '</span>';
      var stRaw = m.status ? t(m.status) : "";
      var stCell = stRaw ? '<span class="st ' + stateClass(m) + '">' + esc(stRaw) + '</span>' : "—";
      var pts = (m.points == null) ? "—" : Number(m.points).toLocaleString("en-US");
      return '<tr class="roster-row" data-i="' + i + '" data-dept="' + esc(m.state || m.dept || "") + '">' +
        '<td class="id"><a href="' + href + '">' + esc(m.id) + '</a></td>' +
        '<td>' + name + '</td>' +
        '<td>' + rank + '</td>' +
        '<td><span class="chips">' + units + '</span></td>' +
        '<td class="num">' + esc(pts) + '</td>' +
        '<td>' + stCell + '</td>' +
      '</tr>';
    }).join("");
    return '<div class="panel" data-reveal>' +
      '<div class="panel-top"><span>' + esc(t(s.code)) + ' · OL v3.0</span>' +
        (s.source ? '<a class="src" href="' + esc(s.source.href || "#") + '" target="_blank" rel="noopener">' + esc(t(s.source.label)) + '</a>' : '') +
      '</div>' +
      (tabs ? '<div class="tab-row" role="tablist">' + tabs + '</div>' : '') +
      '<div class="table-wrap"><table class="dtable">' + head + '<tbody id="rosterBody">' + body + '</tbody></table></div>' +
    '</div>' +
    '<p class="tbl-hint" data-reveal>' + esc(t({ ar: "اضغط على أي صف أو اسم لفتح الملف الشخصي للعسكري.", en: "Click any row or name to open the officer profile." })) + '</p>';
  }
  function bindRoster() {
    var btns = $$(".tab-row .tab-btn");
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        btns.forEach(function (x) { x.classList.toggle("on", x === b); });
        var tab = b.getAttribute("data-tab");
        $$("#rosterBody tr").forEach(function (tr) {
          tr.style.display = (tab === "all" || tr.getAttribute("data-dept") === tab) ? "" : "none";
        });
      });
    });
    $$("#rosterBody tr.roster-row").forEach(function (tr) {
      tr.addEventListener("click", function (e) {
        if (e.target.closest("a")) return;
        location.href = officerHref(tr.getAttribute("data-i"));
      });
    });
  }

  /* ---------- HANDBOOK: BLOCKS / RANKS / CODES / TABLES / LEVELS / ACCORDION ---------- */
  function renderBlocks(arr) {
    if (!arr || !arr.length) return "";
    return '<div class="blocks" data-reveal>' + arr.map(function (b) {
      var items = "";
      if (b.items && b.items.length) {
        var tag = b.ordered ? "ol" : "ul";
        items = "<" + tag + ' class="blk-list">' + b.items.map(function (x) {
          return "<li>" + esc(t(x)) + "</li>";
        }).join("") + "</" + tag + ">";
      }
      var chips = (b.chips && b.chips.length) ? '<div class="chips blk-chips">' + b.chips.map(function (c) {
        return '<span class="chip">' + esc(t(c)) + '</span>';
      }).join("") + '</div>' : "";
      var head = (b.tag || b.title) ? '<div class="blk-h">' +
        (b.tag ? '<span class="blk-tag">' + esc(t(b.tag)) + '</span>' : '') +
        (b.title ? '<h3>' + esc(t(b.title)) + '</h3>' : '') + '</div>' : '';
      return '<div class="blk' + (b.wide ? ' wide' : '') + (b.tone ? ' tone-' + esc(b.tone) : '') + '">' + head +
        (b.text ? '<p>' + esc(t(b.text)) + '</p>' : '') + items + chips + '</div>';
    }).join("") + '</div>';
  }

  function secRanks(s) {
    var tiers = (s.tiers || []).map(function (tier) {
      return '<div class="rank-tier"><div class="rank-tier-h"><b>' + esc(t(tier.label)) + '</b><i></i></div>' +
        (tier.ranks || []).map(function (r) {
          return '<div class="rank-row"><div class="rank-name"><b>' + esc(r.name) + '</b>' +
            (r.ar ? '<small>' + esc(t(r.ar)) + '</small>' : '') + '</div>' +
            '<p class="rank-desc">' + esc(t(r.desc)) + '</p></div>';
        }).join("") + '</div>';
    }).join("");
    return '<div class="ranks" data-reveal>' + tiers + '</div>' + renderBlocks(s.blocks) + secAccordion(s);
  }

  function richLine(str) {
    var out = "", re = /\[([^\]]+)\]|\{([^}]+)\}/g, last = 0, m;
    while ((m = re.exec(str))) {
      out += esc(str.slice(last, m.index));
      out += m[2] != null ? '<span class="tk gold">' + esc(m[2]) + '</span>' : '<span class="tk cyan">' + esc(m[1]) + '</span>';
      last = re.lastIndex;
    }
    out += esc(str.slice(last));
    return out;
  }
  function pcard(c) {
    var body = (c.body || []).map(function (l) { return '<p class="pcard-line">' + richLine(l) + '</p>'; }).join("");
    return '<article class="pcard' + (c.wide ? ' wide' : '') + (body ? ' has-body' : '') + '">' +
      '<div class="pcard-top"><span class="pcard-code">' + esc(c.code) + '</span>' +
        '<b class="pcard-title">' + esc(t(c.name)) + '</b></div>' +
      (c.sub ? '<span class="pcard-sub">' + esc(c.sub) + '</span>' : '') +
      body + '</article>';
  }
  function secCodes(s) {
    var groups = (s.codeGroups || []).map(function (g) {
      var key = g.key || "";
      var inner = '<div class="pcode-grid' + (key === "resp" ? ' is-resp' : '') + '">' + (g.items || []).map(pcard).join("") + '</div>';
      return '<section class="pcode-grp"><div class="pcode-h">' +
        (g.idx ? '<i>' + esc(g.idx) + '</i>' : '') + '<b>' + esc(t(g.title)) + '</b></div>' + inner + '</section>';
    }).join("");
    return '<div class="pcode" data-reveal>' + groups + '</div>' + renderBlocks(s.blocks) + secAccordion(s);
  }

  function secTables(s) {
    return (s.tables || []).map(function (tb) {
      var head = (tb.head || []).map(function (h) { return '<th>' + esc(t(h)) + '</th>'; }).join("");
      var rows = (tb.rows || []).map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + esc(t(c)) + '</td>'; }).join("") + '</tr>';
      }).join("");
      return '<div class="tbl-wrap" data-reveal>' +
        (tb.title ? '<h3 class="tbl-h">' + esc(t(tb.title)) + '</h3>' : '') +
        (tb.desc ? '<p class="tbl-desc">' + esc(t(tb.desc)) + '</p>' : '') +
        '<div class="panel"><div class="table-wrap"><table class="dtable' + (tb.compact ? ' compact' : '') + '"><thead><tr>' + head +
        '</tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
        (tb.hint ? '<p class="tbl-hint">' + esc(t(tb.hint)) + '</p>' : '') + '</div>';
    }).join("");
  }

  function secBlocks(s) {
    return renderBlocks(s.blocks) + secTables(s) + secAccordion(s);
  }

  function secLevels(s) {
    var legend = (s.legend && s.legend.length) ? '<div class="chips lvl-legend" data-reveal>' + s.legend.map(function (x) {
      return '<span class="chip">' + esc(t(x)) + '</span>';
    }).join("") + '</div>' : '';
    var cards = (s.levels || []).map(function (l) {
      return '<div class="lvl tone-' + esc(l.tone || 'cyan') + '"><span class="lvl-n">' + esc(l.level) + '</span>' +
        '<b class="lvl-rank">' + esc(l.name) + '</b>' +
        (l.desc ? '<p>' + esc(t(l.desc)) + '</p>' : '') +
        ((l.items && l.items.length) ? '<ul class="blk-list">' + l.items.map(function (x) {
          return '<li>' + esc(t(x)) + '</li>';
        }).join("") + '</ul>' : '') + '</div>';
    }).join("");
    return '<div class="levels" data-reveal>' + cards + '</div>' + renderBlocks(s.blocks) + secTables(s) + secAccordion(s);
  }

  function secAccordion(s) {
    var groups = (s.groups || []).map(function (g) {
      var list = "";
      if (g.items && g.items.length) {
        list = '<ul class="acc-list">' + g.items.map(function (x, i) {
          var label = (g.numPrefix != null) ? '<span class="acc-no">' + esc(g.numPrefix + '-' + (i + 1)) + '</span>' : '';
          return '<li>' + label + '<span>' + esc(t(x)) + '</span></li>';
        }).join("") + '</ul>';
      }
      return '<div class="law"><button type="button" class="law-btn">' +
        '<span class="law-code">' + esc(g.num) + '</span>' +
        '<span class="law-t">' + esc(t(g.title)) + (g.sub ? '<small>' + esc(t(g.sub)) + '</small>' : '') + '</span>' +
        '<span class="law-i">+</span></button>' +
        '<div class="law-body">' + (g.desc ? '<p>' + esc(t(g.desc)) + '</p>' : '') + list + '</div></div>';
    }).join("");
    return groups ? '<div class="panel acc" data-reveal>' + groups + '</div>' : "";
  }

  function bindAcc() {
    $$(".law-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        var law = b.parentElement;
        var open = law.classList.toggle("open");
        var i = $(".law-i", b);
        if (i) i.textContent = open ? "−" : "+";
      });
    });
  }

  /* ---------- JOIN ---------- */
  function secJoin(s) {
    var open = s.status === "open";
    var stats = (s.stats || []).map(function (st) {
      return '<div><b>' + esc(st.value) + '</b><span>' + esc(t(st.label)) + '</span></div>';
    }).join("");
    return '<div class="join ' + (open ? "open" : "closed") + '" data-reveal>' +
      '<div class="join-status">' +
        '<span class="badge">' + esc(t(s.statusLabel || { ar: "0-4", en: "0-4" })) + '</span>' +
        '<b>' + esc(open ? t({ ar: "مفتوح", en: "OPEN" }) : t({ ar: "مغلق", en: "CLOSED" })) + '</b>' +
      '</div>' +
      '<div class="join-body">' +
        '<h3>' + esc(t(s.statusTitle)) + '</h3>' +
        '<p>' + esc(t(s.statusDesc)) + '</p>' +
        (stats ? '<div class="join-stats">' + stats + '</div>' : '') +
        (s.cta ? '<a class="join-cta" href="' + esc(s.cta.href || "#") + '">' + esc(t(s.cta.label)) + ' →</a>' : '') +
      '</div>' +
    '</div>';
  }

  var BODY = { board: secBoard, shortcuts: secShortcuts, command: secCommand, deployment: secDeployment, motorpool: secMotorpool, roster: secRoster, join: secJoin, ranks: secRanks, codes: secCodes, blocks: secBlocks, levels: secLevels, accordion: secAccordion };

  function shortcutsSec() {
    return {
      id: "shortcuts", type: "shortcuts", time: "09:10", code: "DEPARTMENT ORDERS",
      issue: "#2026-0690 · WATCH II · STATION",
      title: { en: "Department Sections", ar: "أقسام القسم" },
      note: { ar: "اختر القسم لفتح صفحته المستقلة.", en: "Pick a section to open its own page." },
      items: C.shortcuts,
    };
  }
  function commandSec() {
    return {
      id: "chain", type: "command", time: "11:30", code: "CHAIN OF COMMAND",
      issue: "#2026-0488 · WATCH I · COMMAND",
      title: { en: "Chain of Command", ar: "السلسلة القيادية" },
      note: { ar: "السلسلة القيادية حسب جدول العسكر من القيادة العليا حتى رتبة ملازم (Lieutenant). اضغط على أي عسكري لفتح ملفه.", en: "The chain of command from the roster, from high command down to Lieutenant. Click an officer to open the profile." },
      tiers: C.commandTiers,
    };
  }
  function deploymentSec() {
    return {
      id: "deployment", type: "deployment", time: "10:20", code: "DEPLOYMENT",
      issue: "#2026-0500 · WATCH I · FIELD",
      title: { en: "Deployment", ar: "التوزيع الميداني" },
      note: { ar: "الوحدات الميدانية وأعدادها من جدول العسكر. اضغط على أي وحدة لعرض أعضائها.", en: "Field units and their headcount from the roster. Click a unit to view its members." },
      units: C.deployment,
    };
  }
  function motorpoolSec() {
    return {
      id: "motorpool", type: "motorpool", time: "13:30", code: "MOTOR POOL",
      issue: "#2026-0533 · WATCH I · QUARTERMASTER",
      title: { en: "Motor Pool", ar: "المركبات" },
      note: { ar: "المركبات المصرح بها حسب الرتبة والوحدة. اختر أي مركبة من الشريط السفلي لعرض تفاصيلها.", en: "Authorized vehicles by rank and unit. Pick a vehicle from the strip below to see its details." },
      vehicles: C.motorpool.vehicles,
      notes: C.motorpool.notes,
    };
  }
  function sectionObj(id) {
    if (id === "shortcuts") return shortcutsSec();
    if (id === "chain" || id === "command") return commandSec();
    if (id === "deployment") return deploymentSec();
    if (id === "motorpool") return motorpoolSec();
    return getSec(id);
  }

  /* ---------- PAGE RENDERERS ---------- */
  function secHtml(s, cls) {
    var fn = BODY[s.type];
    return '<section class="sec' + (cls ? " " + cls : "") + '" id="' + esc(s.id) + '" data-sec="' + esc(s.id) + '">' +
      sectionHead(s) + (fn ? fn(s) : "") + '</section>';
  }

  function renderHome() {
    renderRail(C.rail);
    renderHero();
    var wrap = document.createElement("div");
    wrap.innerHTML = C.pages.homeSections.map(function (id) {
      var s = sectionObj(id);
      return s ? secHtml(s) : "";
    }).join("");
    $("#sections").appendChild(wrap);
    bindRoster();
    bindAcc();
    bindMotorpool();
    initScroll(["hero"].concat(C.pages.homeSections));
  }

  /* ---------- UNIT MEMBERS (unit.html?u=) ---------- */
  function renderUnit() {
    renderRail(null);
    var key = new URLSearchParams(location.search).get("u");
    var unit = null;
    (C.deployment || []).forEach(function (u) { if (u.id === key) unit = u; });
    var rs = rosterSec();
    var members = rs ? rs.members : [];
    var back = '<div class="pbar"><a class="backlink" href="index.html#deployment">← ' + esc(t({ ar: "التوزيع الميداني", en: "Deployment" })) + '</a></div>';
    if (!unit) {
      $("#sections").innerHTML = '<section class="sec page-top" id="top">' + back +
        '<div class="prof-missing panel"><b>' + esc(t({ ar: "الوحدة غير موجودة", en: "Unit not found" })) + '</b></div></section>';
      return;
    }
    var list = [];
    members.forEach(function (m, i) {
      if ((m.wings || []).indexOf(unit.wing) >= 0) list.push({ m: m, i: i });
    });
    var top = {
      id: "unit", time: "10:20", code: unit.code, issue: "DEPLOYMENT · LSPD",
      title: { en: unit.en, ar: unit.ar },
      note: { ar: list.length + " عضو مسجل بهذا الونق في جدول العسكر.", en: list.length + " members with this wing in the roster sheet." },
    };
    var cards = list.map(function (x) {
      var m = x.m;
      var who = m.name ? esc(m.name) : esc(t({ ar: "شاغر", en: "VACANT" }));
      return '<a class="u-card' + (m.name ? "" : " is-vacant") + '" href="' + officerHref(x.i) + '">' +
        '<span class="u-id">' + esc(m.id) + '</span>' +
        '<span class="u-who"><b>' + who + '</b>' +
          '<span>' + esc(t(m.rank || "")) + (m.admin ? ' · ' + esc(t(m.admin)) : '') + '</span>' +
        '</span>' +
        '<span class="st ' + stateClass(m) + '">' + esc(m.status ? t(m.status) : "—") + '</span>' +
      '</a>';
    }).join("");
    var html = '<section class="sec page-top" id="top">' + back + sectionHead(top) +
      (cards ? '<div class="u-grid" data-reveal>' + cards + '</div>' : '') + '</section>';
    $("#sections").innerHTML = html;
  }

  function hbookNav(current) {
    return '<nav class="hbook-nav" aria-label="Handbook sections">' +
      '<a class="hbook-home" href="index.html">← ' + esc(t({ ar: "الرئيسية", en: "Home" })) + '</a>' +
      '<span class="hbook-sep"></span>' +
      C.pages.handbookSections.map(function (id) {
        var s = getSec(id);
        return s ? '<a href="#' + esc(id) + '"' + (id === current ? ' class="on"' : '') + '>' + esc(t(s.title)) + '</a>' : "";
      }).join("") +
    '</nav>';
  }

  function renderHandbook() {
    renderRail(C.handbookRail);
    var ids = C.pages.handbookSections;
    var first = getSec(ids[0]);
    var top = {
      id: "top", time: "06:00", code: "POLICE HANDBOOK", issue: "#2026-0440 · WATCH I · STATION",
      title: { en: "Police Handbook", ar: "كُتيب قسم الشرطة" },
      note: { ar: "كتيّب قسم الشرطة الكامل: الرتب، الزي والمستلزمات، الترقيات، الونقات، سلم الصلاحيات والعقوبات.", en: "The full police handbook: ranks, gear, promotions, wings, authority and penalties." },
    };
    var html = '<section class="sec page-top" id="top">' + sectionHead(top) + hbookNav(first ? first.id : "ranks") + '</section>';
    ids.forEach(function (id) {
      var s = getSec(id);
      if (s) html += secHtml(s);
    });
    $("#sections").innerHTML = html;
    bindAcc();
    initScroll(["top"].concat(ids));
  }

  function renderProtocols() {
    renderRail(null);
    var ids = C.pages.protocolSections;
    var html = '<div class="pbar-wrap"><a class="backlink" href="index.html">← ' + esc(t({ ar: "الرئيسية", en: "Home" })) + '</a></div>';
    ids.forEach(function (id, k) {
      var s = getSec(id);
      if (s) html += secHtml(s, k === 0 ? "page-top" : "");
    });
    $("#sections").innerHTML = html;
    bindAcc();
    initScroll(ids);
  }

  function renderOfficer() {
    renderRail(null);
    var rs = rosterSec();
    var members = rs ? rs.members : [];
    var params = new URLSearchParams(location.search);
    var idx = params.get("i");
    var i = (idx != null && members[Number(idx)]) ? Number(idx) : -1;
    if (i < 0) {
      var id = params.get("id");
      for (var k = 0; k < members.length; k++) if (id && members[k].id === id) { i = k; break; }
    }
    if (i < 0 || !members[i]) {
      $("#sections").innerHTML = '<section class="sec page-top" id="top">' +
        '<div class="pbar"><a class="backlink" href="index.html#roster">← ' + esc(t({ ar: "سجل الأفراد", en: "Personnel" })) + '</a></div>' +
        '<div class="prof-missing panel"><b>' + esc(t({ ar: "الملف غير موجود", en: "File not found" })) + '</b>' +
        '<p>' + esc(t({ ar: "لم يتم العثور على هذا العسكري في جدول العسكر.", en: "This officer was not found in the roster." })) + '</p></div></section>';
      return;
    }

    var m = members[i];
    var rankOrder = [];
    members.forEach(function (x) { if (rankOrder.indexOf(x.rank) < 0) rankOrder.push(x.rank); });
    var peers = [];
    members.forEach(function (x, n) { if (x.rank === m.rank) peers.push(n); });
    var within = peers.indexOf(i) + 1;
    var rankIdx = rankOrder.indexOf(m.rank);
    var named = m.name;
    var displayName = named ? named : t({ ar: "شاغر", en: "VACANT" });
    var stRaw = m.status ? t(m.status) : "—";
    var pts = (m.points == null) ? "—" : Number(m.points).toLocaleString("en-US");
    var wings = (m.wings && m.wings.length) ? '<span class="chips">' + m.wings.map(function (w) { return '<span class="chip">' + esc(w) + '</span>'; }).join("") + '</span>' : "—";
    var prev = i > 0 ? { m: members[i - 1], i: i - 1 } : null;
    var next = i < members.length - 1 ? { m: members[i + 1], i: i + 1 } : null;
    function navCard(x, dir) {
      if (!x) return '<span class="prof-nav is-empty"></span>';
      return '<a class="prof-nav ' + dir + '" href="' + officerHref(x.i) + '">' +
        '<span>' + (dir === "prev" ? "← " : "") + esc(t({ ar: (dir === "prev" ? "السابق" : "التالي"), en: (dir === "prev" ? "PREVIOUS" : "NEXT") })) + (dir === "next" ? " →" : "") + '</span>' +
        '<b>' + esc(x.m.name || t({ ar: "شاغر", en: "VACANT" })) + '</b><i>' + esc(x.m.id) + '</i></a>';
    }

    var top = {
      id: "profile", time: "20:15", code: "OFFICER FILE", issue: "PERSONNEL · OL v3.0 · LSPD",
      title: { en: "Officer Profile", ar: "ملف العسكري" },
    };
    var html = '<section class="sec page-top" id="top">' +
      '<div class="pbar"><a class="backlink" href="index.html#roster">← ' + esc(t({ ar: "سجل الأفراد", en: "Personnel" })) + '</a></div>' +
      sectionHead(top) +
      '<div class="prof" data-reveal>' +
        '<div class="prof-card">' +
          '<div class="prof-crest"><span>ID</span><b>' + esc(m.id) + '</b></div>' +
          '<div class="prof-who">' +
            '<h3' + (named ? '' : ' class="vacant"') + '>' + esc(displayName) + '</h3>' +
            '<span class="prof-rank">' + esc(t(m.rank || "")) + '</span>' +
            (m.admin ? '<span class="prof-admin">' + esc(t(m.admin)) + '</span>' : '') +
          '</div>' +
          '<span class="st ' + stateClass(m) + '">' + esc(stRaw) + '</span>' +
        '</div>' +
        '<div class="prof-grid">' +
          '<div class="prof-cell"><span>CALLSIGN</span><b class="ltr">' + esc(m.id) + '</b></div>' +
          '<div class="prof-cell"><span>DISCORD</span><b class="ltr">' + esc(m.discord ? "@" + m.discord : "—") + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "الرتبة", en: "RANK" })) + '</span><b class="ltr">' + esc(t(m.rank || "")) + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "الرتبة الإدارية", en: "ADMIN RANK" })) + '</span><b>' + esc(m.admin ? t(m.admin) : "—") + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "الونقات", en: "WINGS" })) + '</span><b>' + wings + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "النقاط", en: "POINTS" })) + '</span><b class="ltr num-val">' + esc(pts) + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "الحالة", en: "STATUS" })) + '</span><b>' + esc(stRaw) + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "داخل الرتبة", en: "WITHIN RANK" })) + '</span><b class="ltr">' + within + ' / ' + peers.length + '</b></div>' +
          '<div class="prof-cell"><span>' + esc(t({ ar: "مستوى الرتبة", en: "RANK LEVEL" })) + '</span><b class="ltr">' + (rankIdx + 1) + ' / ' + rankOrder.length + '</b></div>' +
        '</div>' +
        '<div class="prof-foot">' +
          '<a class="prof-src" href="' + esc(rs.source ? rs.source.href : "#") + '" target="_blank" rel="noopener">' + esc(t(rs.source ? rs.source.label : { ar: "جدول العسكر ↗", en: "GOOGLE SHEETS ↗" })) + '</a>' +
          '<span class="prof-note">' + esc(t({ ar: "كل البيانات مأخوذة من جدول العسكر الرسمي.", en: "All data is read from the official roster sheet." })) + '</span>' +
        '</div>' +
        '<div class="prof-navs">' + navCard(prev, "prev") + navCard(next, "next") + '</div>' +
      '</div>' +
    '</section>';
    $("#sections").innerHTML = html;
  }

  /* ============================================================
     APPLICATIONS (apply.html · applications.html · panel.html · ops.html)
     ============================================================ */
  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "/" + p(d.getMonth() + 1) + "/" + p(d.getDate()) + " · " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function statusLabel(st) {
    if (st === "accepted") return t({ ar: "مقبول", en: "ACCEPTED" });
    if (st === "rejected") return t({ ar: "مرفوض", en: "REJECTED" });
    return t({ ar: "قيد المراجعة", en: "PENDING" });
  }
  function avatarUrl(u) {
    if (!u || !u.avatar) return "";
    return "https://cdn.discordapp.com/avatars/" + encodeURIComponent(u.id) + "/" + encodeURIComponent(u.avatar) + ".png?size=80";
  }
  function userChip(u) {
    var av = avatarUrl(u);
    return '<span class="ap-user">' +
      (av ? '<img src="' + esc(av) + '" alt="" width="34" height="34">' : '<span class="ap-av">' + esc((u.globalName || u.username || "?").slice(0, 1).toUpperCase()) + '</span>') +
      '<span><b>' + esc(u.globalName || u.username) + '</b><i>@' + esc(u.username) + '</i></span>' +
    '</span>';
  }
  function apNotice(title, text) {
    return '<div class="ap-card panel" data-reveal><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p></div>';
  }
  function appStatusCard(a, extra) {
    return '<div class="ap-card panel app-status st-' + esc(a.status) + '" data-reveal>' +
      '<div class="app-top"><span class="app-id">' + esc(a.id) + '</span><span class="app-badge">' + esc(statusLabel(a.status)) + '</span></div>' +
      '<p class="app-date">' + esc(t({ ar: "تاريخ الإرسال", en: "Submitted" })) + ': ' + esc(fmtDate(a.createdAt)) + '</p>' +
      (a.note ? '<p class="app-note"><b>' + esc(t({ ar: "ملاحظة المسؤول", en: "Admin note" })) + ':</b> ' + esc(a.note) + '</p>' : '') +
      (extra || "") +
    '</div>';
  }
  function field(name, label, type, ph, attrs) {
    attrs = attrs || {};
    var pht = typeof ph === "string" ? ph : t(ph);
    return '<label class="ap-field"><span>' + esc(t(label)) + '</span><input type="' + type + '" name="' + name + '" id="ap_' + name + '" placeholder="' + esc(pht) + '"' +
      (attrs.min != null ? ' min="' + attrs.min + '"' : '') + (attrs.max != null ? ' max="' + attrs.max + '"' : '') + ' autocomplete="off"></label>';
  }
  function fieldArea(name, label, ph) {
    return '<label class="ap-field"><span>' + esc(t(label)) + '</span><textarea name="' + name + '" id="ap_' + name + '" rows="3" placeholder="' + esc(t(ph)) + '"></textarea></label>';
  }
  function bindLogout() {
    var b = $("#apLogout");
    if (!b) return;
    b.addEventListener("click", function () {
      b.disabled = true;
      api("/api/logout", { method: "POST" }).then(function () { location.reload(); }).catch(function () { location.reload(); });
    });
  }

  /* ---------- APPLY PAGE ---------- */
  function renderApply() {
    renderRail(null);
    var err = new URLSearchParams(location.search).get("error");
    var top = {
      id: "top", time: "22:00", code: "SIGN ON", issue: "RECRUITMENT · LSPD",
      title: { en: "Apply", ar: "التقديم" },
      note: { ar: "اربط حسابك بالديسكورد أولاً لكي تصلك إشعارات طلبك في الخاص، ثم املأ الطلب وأرسله للمسؤولين.", en: "Link your Discord account first so application notifications arrive in your DMs, then fill and send the form to the admins." },
    };
    $("#sections").innerHTML = '<section class="sec page-top" id="top">' + sectionHead(top) +
      '<div id="applyBody"><div class="ap-card panel"><p class="ap-loading">' + esc(t({ ar: "جارٍ التحميل...", en: "Loading..." })) + '</p></div></div></section>';
    api("/api/me").then(function (me) { renderApplyBody(me, err); })
      .catch(function () { renderApplyBody({ configured: false, user: null }, err); });
  }
  function renderApplyBody(me, err) {
    var box = $("#applyBody");
    if (!box) return;
    var html = "";
    if (err) {
      var errText = { not_configured: { ar: "ربط الديسكورد غير مهيأ بعد.", en: "Discord linking is not set up yet." }, state: { ar: "انتهت صلاحية طلب الربط. أعد المحاولة.", en: "The linking request expired. Try again." } }[err] || { ar: "تعذر إكمال الربط بالديسكورد. حاول مرة أخرى.", en: "Could not complete Discord linking. Try again." };
      html += '<div class="ap-alert">' + esc(t(errText)) + '</div>';
    }
    if (!me.configured) {
      html += apNotice(t({ ar: "ربط الديسكورد غير مفعّل على السيرفر", en: "Discord linking is not enabled on the server" }),
        t({ ar: "أضف بيانات بوت الديسكورد في ملف .env ثم أعد تشغيل السيرفر: DISCORD_CLIENT_ID و DISCORD_CLIENT_SECRET و DISCORD_BOT_TOKEN و ADMIN_IDS.", en: "Add the Discord bot values to .env and restart the server: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN and ADMIN_IDS." }));
      box.innerHTML = html; initReveal(); return;
    }
    if (me.applyOpen === false) {
      html += apNotice(t({ ar: "التقديم مغلق", en: "Applications closed" }), t({ ar: "التقديم مغلق حالياً. يرجى المحاولة لاحقاً.", en: "Applications are currently closed. Please try again later." }));
      box.innerHTML = html; initReveal(); return;
    }
    if (!me.user) {
      html += '<div class="ap-gate" data-reveal>' +
        '<span class="ap-step">STEP 01 · ' + esc(t({ ar: "الربط", en: "LINK" })) + '</span>' +
        '<h3>' + esc(t({ ar: "اربط حسابك بالديسكورد أولاً", en: "Link your Discord account first" })) + '</h3>' +
        '<p>' + esc(t({ ar: "لكي تصلك إشعارات التقديم في الخاص: إشعار عند إرسال الطلب للمسؤولين، وإشعار بالقبول أو الرفض من البانل.", en: "So application notifications arrive in your DMs: one when the request is sent to the admins, and one when the panel accepts or rejects it." })) + '</p>' +
        '<a class="ap-btn discord" href="/auth/discord?next=/apply.html">' + esc(t({ ar: "ربط حساب الديسكورد", en: "Link Discord account" })) + '</a>' +
        '<ol class="ap-steps">' +
          '<li><b>' + esc(t({ ar: "اربط حسابك", en: "Link your account" })) + '</b><span>' + esc(t({ ar: "اضغط الزر وسجّل الدخول بحسابك في الديسكورد.", en: "Click the button and sign in with your Discord account." })) + '</span></li>' +
          '<li><b>' + esc(t({ ar: "قدّم الطلب", en: "Send the application" })) + '</b><span>' + esc(t({ ar: "املأ النموذج وسيرسله البوت للمسؤولين.", en: "Fill the form; the bot sends it to the admins." })) + '</span></li>' +
          '<li><b>' + esc(t({ ar: "انتظر الإشعار", en: "Wait for the DM" })) + '</b><span>' + esc(t({ ar: "يصلك القبول أو الرفض في الخاص، وتقدر تتابع الحالة من صفحة الطلبات.", en: "You get the result in DMs and can track it on the Applications page." })) + '</span></li>' +
        '</ol>' +
      '</div>';
      box.innerHTML = html; initReveal(); return;
    }
    html += '<div class="ap-bar" data-reveal>' + userChip(me.user) +
      '<span class="ap-linked">' + esc(t({ ar: "الحساب مرتبط — الإشعارات تجيك بالخاص", en: "Account linked — notifications arrive in DMs" })) + '</span>' +
      '<button type="button" class="ap-btn ghost" id="apLogout">' + esc(t({ ar: "فصل الحساب", en: "Unlink" })) + '</button></div>';
    box.innerHTML = html;
    bindLogout();
    initReveal();
    api("/api/applications/mine").then(function (r) { renderApplyForm((r.applications || [])[0] || null); })
      .catch(function () { renderApplyForm(null); });
  }
  function renderApplyForm(latest) {
    var box = $("#applyBody");
    if (!box) return;
    var html = box.innerHTML;
    if (latest && latest.status === "pending") {
      html += appStatusCard(latest, '<p class="app-hint">' + esc(t({ ar: "أرسلنا طلبك للمسؤولين. يصلك إشعار في الخاص عند القبول أو الرفض.", en: "Your request was sent to the admins. You will get a DM when it is accepted or rejected." })) + '</p>') +
        '<div class="app-links"><a class="ap-btn ghost" href="applications.html">' + esc(t({ ar: "عرض كل طلباتي", en: "View my applications" })) + '</a><a class="ap-btn ghost" href="index.html">' + esc(t({ ar: "العودة للرئيسية", en: "Back to home" })) + '</a></div>';
      box.innerHTML = html; initReveal(); return;
    }
    if (latest && latest.status === "accepted") {
      html += appStatusCard(latest, '<p class="app-hint">' + esc(t({ ar: "تم قبول طلبك. تابع تعليمات التجنيد في سيرفر الديسكورد.", en: "Your application was accepted. Follow the recruitment steps in the Discord server." })) + '</p>') +
        '<div class="app-links"><a class="ap-btn ghost" href="applications.html">' + esc(t({ ar: "عرض كل طلباتي", en: "View my applications" })) + '</a></div>';
      box.innerHTML = html; initReveal(); return;
    }
    if (latest && latest.status === "rejected") {
      html += appStatusCard(latest, '<p class="app-hint">' + esc(t({ ar: "تقدر تعدّل بياناتك وترسل طلب جديد أدناه.", en: "You can update your answers and send a new request below." })) + '</p>');
    }
    html += '<form class="ap-form panel" id="applyForm" novalidate data-reveal>' +
      '<div class="ap-fgrid">' +
        field("fullName", { ar: "الاسم الكامل (الحقيقي)", en: "Full name" }, "text", { ar: "الاسم الثلاثي", en: "Your full name" }) +
        field("charName", { ar: "اسم الشخصية داخل اللعبة", en: "Character name" }, "text", { ar: "اسم شخصيتك", en: "Your character name" }) +
        field("age", { ar: "العمر", en: "Age" }, "number", "18", { min: 18, max: 99 }) +
      '</div>' +
      fieldArea("experience", { ar: "خبرتك في الرول بلاي", en: "Roleplay experience" }, { ar: "اذكر خبراتك السابقة أو رتبك في السيرفرات الأخرى", en: "Tell us about your previous experience or ranks on other servers" }) +
      fieldArea("motivation", { ar: "ليش تبي تنضم لقسم الشرطة؟", en: "Why do you want to join?" }, { ar: "اكتب سبب انضمامك وما يميزك", en: "Tell us why you want to join and what makes you a good fit" }) +
      '<label class="ap-check"><input type="checkbox" name="agree" id="apAgree"><span>' + esc(t({ ar: "أوافق على قوانين السيرفر وشروط التقديم (العمر 18+، بدون سجل جنائي).", en: "I agree to the server rules and requirements (18+, no criminal record)." })) + '</span></label>' +
      '<div class="ap-err" id="apErr" role="alert" hidden></div>' +
      '<div class="ap-actions"><button type="submit" class="ap-btn primary" id="apSubmit">' + esc(t({ ar: "إرسال الطلب للمسؤولين", en: "Send application to admins" })) + '</button>' +
      '<button type="button" class="ap-btn ghost" id="apReset">' + esc(t({ ar: "مسح الحقول", en: "Clear" })) + '</button></div>' +
      '<p class="ap-privacy">' + esc(t({ ar: "بعد الإرسال يرسل البوت إشعاراً لك في الخاص ويصلك إشعار ثانٍ عند صدور القرار.", en: "After sending, the bot DMs you a confirmation and another notification when a decision is made." })) + '</p>' +
    '</form>';
    box.innerHTML = html;
    initReveal();
    bindApplyForm();
  }
  function bindApplyForm() {
    var form = $("#applyForm");
    if (!form) return;
    var errBox = $("#apErr");
    var btn = $("#apSubmit");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      errBox.hidden = true;
      var fd = new FormData(form);
      var body = {
        fullName: String(fd.get("fullName") || "").trim(),
        charName: String(fd.get("charName") || "").trim(),
        age: Number(fd.get("age") || 0),
        experience: String(fd.get("experience") || "").trim(),
        motivation: String(fd.get("motivation") || "").trim(),
        agree: !!fd.get("agree"),
      };
      btn.disabled = true; btn.classList.add("busy");
      api("/api/applications", { method: "POST", body: body }).then(function () {
        errBox.hidden = true;
        renderApply();
      }).catch(function (err) {
        btn.disabled = false; btn.classList.remove("busy");
        var d = err.data || {};
        var msg = d.message || err.message || t({ ar: "تعذر إرسال الطلب.", en: "Could not send the application." });
        if (d.errors && d.errors.length) msg = d.errors.map(function (x) { return x.msg; }).join(" · ");
        errBox.textContent = msg;
        errBox.hidden = false;
      });
    });
    var reset = $("#apReset");
    if (reset) reset.addEventListener("click", function () { form.reset(); });
  }

  /* ---------- MY APPLICATIONS PAGE ---------- */
  function renderApplications() {
    renderRail(null);
    var top = { id: "top", time: "22:10", code: "MY APPLICATIONS", issue: "RECRUITMENT · LSPD", title: { en: "Applications", ar: "الطلبات" }, note: { ar: "تابع حالة طلبات التقديم الخاصة بك هنا.", en: "Track the status of your applications here." } };
    $("#sections").innerHTML = '<section class="sec page-top" id="top">' + sectionHead(top) + '<div id="appsBody"><div class="ap-card panel"><p class="ap-loading">' + esc(t({ ar: "جارٍ التحميل...", en: "Loading..." })) + '</p></div></div></section>';
    api("/api/me").then(function (me) {
      var box = $("#appsBody");
      if (!me.configured) { box.innerHTML = apNotice(t({ ar: "ربط الديسكورد غير مفعّل", en: "Discord linking is not enabled" }), t({ ar: "أضف بيانات البوت في ملف .env.", en: "Add the bot values to .env." })); initReveal(); return; }
      if (!me.user) {
        box.innerHTML = '<div class="ap-gate" data-reveal><span class="ap-step">STEP 01</span><h3>' + esc(t({ ar: "اربط حسابك بالديسكورد لعرض طلباتك", en: "Link your Discord account to view your applications" })) + '</h3>' +
          '<a class="ap-btn discord" href="/auth/discord?next=/applications.html">' + esc(t({ ar: "ربط حساب الديسكورد", en: "Link Discord account" })) + '</a>' +
          '<div class="app-links"><a class="ap-btn ghost" href="apply.html">' + esc(t({ ar: "صفحة التقديم", en: "Apply page" })) + '</a></div></div>';
        initReveal(); return;
      }
      api("/api/applications/mine").then(function (r) {
        var list = r.applications || [];
        var html = '<div class="ap-bar" data-reveal>' + userChip(me.user) +
          '<span class="ap-linked">' + esc(t({ ar: "الحساب مرتبط", en: "Account linked" })) + '</span>' +
          '<button type="button" class="ap-btn ghost" id="apLogout">' + esc(t({ ar: "فصل الحساب", en: "Unlink" })) + '</button></div>';
        html += list.length ? '<div class="app-list">' + list.map(function (a) { return appStatusCard(a); }).join("") + '</div>'
          : '<div class="ap-card panel" data-reveal><p>' + esc(t({ ar: "ما عندك طلبات تقديم بعد.", en: "You have no applications yet." })) + '</p><div class="app-links"><a class="ap-btn primary" href="apply.html">' + esc(t({ ar: "قدّم الآن", en: "Apply now" })) + '</a></div></div>';
        box.innerHTML = html;
        bindLogout(); initReveal();
      }).catch(function (e) { box.innerHTML = apNotice(t({ ar: "تعذر تحميل الطلبات", en: "Could not load applications" }), e.message); initReveal(); });
    }).catch(function () {
      var box = $("#appsBody");
      if (box) { box.innerHTML = apNotice(t({ ar: "تعذر الاتصال بالسيرفر", en: "Could not reach the server" }), t({ ar: "شغّل الموقع عبر server.js ثم أعد المحاولة.", en: "Run the site through server.js and try again." })); initReveal(); }
    });
  }

  /* ---------- ADMIN REVIEW PANEL ---------- */
  var admState = { me: null, list: [], filter: "all" };
  function renderPanel() {
    renderRail(null);
    var top = { id: "top", time: "22:20", code: "ADMIN PANEL", issue: "RECRUITMENT · REVIEW", title: { en: "Review Panel", ar: "بانل المراجعة" }, note: { ar: "اقبل أو ارفض طلبات التقديم. القرار يُرسل إشعاراً للمتقدم في الخاص عبر البوت.", en: "Accept or reject applications. The decision sends a DM notification to the applicant through the bot." } };
    $("#sections").innerHTML = '<section class="sec page-top" id="top">' + sectionHead(top) + '<div id="panelBody"><div class="ap-card panel"><p class="ap-loading">' + esc(t({ ar: "جارٍ التحميل...", en: "Loading..." })) + '</p></div></div></section>';
    api("/api/me").then(function (me) {
      admState.me = me;
      var box = $("#panelBody");
      if (!me.configured) { box.innerHTML = apNotice(t({ ar: "ربط الديسكورد غير مفعّل", en: "Discord linking is not enabled" }), t({ ar: "أضف بيانات البوت في ملف .env.", en: "Add the bot values to .env." })); initReveal(); return; }
      if (!me.user) {
        box.innerHTML = '<div class="ap-gate" data-reveal><span class="ap-step">ADMIN</span><h3>' + esc(t({ ar: "سجّل الدخول لحساب مسؤول", en: "Sign in with an admin account" })) + '</h3><p>' + esc(t({ ar: "يجب ربط حسابك بالديسكورد لتظهر لك الطلبات.", en: "Link your Discord account to see the applications." })) + '</p><a class="ap-btn discord" href="/auth/discord?next=/panel.html">' + esc(t({ ar: "الدخول بالديسكورد", en: "Sign in with Discord" })) + '</a></div>';
        initReveal(); return;
      }
      if (!me.admin) {
        box.innerHTML = '<div class="ap-bar" data-reveal>' + userChip(me.user) + '<button type="button" class="ap-btn ghost" id="apLogout">' + esc(t({ ar: "فصل الحساب", en: "Unlink" })) + '</button></div>' +
          apNotice(t({ ar: "غير مصرح", en: "Not authorized" }), t({ ar: "هذا البانل مخصص لأصحاب رتبة فريق المراجعة في سيرفر الديسكورد فقط.", en: "This panel is only for members with the review team role in the Discord server." }));
        bindLogout(); initReveal(); return;
      }
      box.innerHTML = '<div class="ap-card panel"><p class="ap-loading">' + esc(t({ ar: "جارٍ تحميل الطلبات...", en: "Loading applications..." })) + '</p></div>';
      loadPanel();
    }).catch(function () {
      var box = $("#panelBody");
      if (box) { box.innerHTML = apNotice(t({ ar: "تعذر الاتصال بالسيرفر", en: "Could not reach the server" }), t({ ar: "شغّل الموقع عبر server.js ثم أعد المحاولة.", en: "Run the site through server.js and try again." })); initReveal(); }
    });
  }
  function loadPanel() {
    api("/api/admin/applications").then(function (r) {
      admState.list = r.applications || [];
      renderPanelList();
    }).catch(function (e) {
      var box = $("#panelBody");
      if (box) { box.innerHTML = apNotice(t({ ar: "تعذر تحميل الطلبات", en: "Could not load applications" }), e.message); initReveal(); }
    });
  }
  function admCard(a) {
    var ans = a.answers || {};
    var pending = a.status === "pending";
    return '<article class="ap-card panel adm-card st-' + esc(a.status) + '" data-reveal>' +
      '<div class="app-top"><span class="app-id">' + esc(a.id) + '</span><span class="app-badge">' + esc(statusLabel(a.status)) + '</span></div>' +
      '<div class="adm-who">' + esc(a.globalName || a.username) + ' <i>@' + esc(a.username) + '</i> · <span class="ltr">' + esc(a.userId) + '</span></div>' +
      '<p class="app-date">' + esc(t({ ar: "تاريخ الإرسال", en: "Submitted" })) + ': ' + esc(fmtDate(a.createdAt)) +
        (a.decidedAt ? ' · ' + esc(t({ ar: "القرار", en: "Decided" })) + ': ' + esc(fmtDate(a.decidedAt)) + ' (' + esc(a.decidedByName || a.decidedBy || "") + ')' : '') + '</p>' +
      '<dl class="adm-ans">' +
        '<div><dt>' + esc(t({ ar: "الاسم الكامل", en: "Full name" })) + '</dt><dd>' + esc(ans.fullName || "—") + '</dd></div>' +
        '<div><dt>' + esc(t({ ar: "اسم الشخصية", en: "Character" })) + '</dt><dd>' + esc(ans.charName || "—") + '</dd></div>' +
        '<div><dt>' + esc(t({ ar: "العمر", en: "Age" })) + '</dt><dd>' + esc(ans.age || "—") + '</dd></div>' +
        '<div class="wide"><dt>' + esc(t({ ar: "الخبرة", en: "Experience" })) + '</dt><dd>' + esc(ans.experience || "—") + '</dd></div>' +
        '<div class="wide"><dt>' + esc(t({ ar: "سبب الانضمام", en: "Motivation" })) + '</dt><dd>' + esc(ans.motivation || "—") + '</dd></div>' +
      '</dl>' +
      (pending
        ? '<div class="adm-act"><textarea class="adm-note" id="note_' + esc(a.id) + '" rows="2" placeholder="' + esc(t({ ar: "ملاحظة للمتقدم (اختياري) — تظهر في إشعار القبول أو الرفض", en: "Note to applicant (optional) — shown in the DM" })) + '"></textarea>' +
          '<div class="adm-btns"><button type="button" class="ap-btn ok adm-decide" data-id="' + esc(a.id) + '" data-d="accepted">' + esc(t({ ar: "قبول", en: "Accept" })) + '</button>' +
          '<button type="button" class="ap-btn bad adm-decide" data-id="' + esc(a.id) + '" data-d="rejected">' + esc(t({ ar: "رفض", en: "Reject" })) + '</button></div></div>'
        : (a.note ? '<p class="app-note"><b>' + esc(t({ ar: "ملاحظة المسؤول", en: "Admin note" })) + ':</b> ' + esc(a.note) + '</p>' : '')) +
    '</article>';
  }
  function decideApplication(id, decision, btn) {
    var noteEl = document.getElementById("note_" + id);
    var note = noteEl ? noteEl.value.trim() : "";
    var card = btn.closest(".adm-card");
    if (card && card.querySelector(".adm-act .ap-err")) card.querySelector(".adm-act .ap-err").remove();
    if (decision === "rejected" && !note) {
      if (noteEl) noteEl.focus();
      if (card) {
        var warn = document.createElement("p");
        warn.className = "ap-err";
        warn.textContent = t({ ar: "اكتب سبب الرفض أولاً.", en: "Write the rejection reason first." });
        card.querySelector(".adm-act").appendChild(warn);
      }
      return;
    }
    if (card) $$("button", card).forEach(function (x) { x.disabled = true; });
    api("/api/admin/applications/" + encodeURIComponent(id) + "/decision", { method: "POST", body: { decision: decision, note: note } })
      .then(function () { loadPanel(); })
      .catch(function (err) {
        if (card) $$("button", card).forEach(function (x) { x.disabled = false; });
        var msg = (err.data && err.data.message) || err.message || t({ ar: "تعذر حفظ القرار.", en: "Could not save the decision." });
        var box = card ? $(".adm-act", card) : null;
        if (box) {
          var e = document.createElement("p");
          e.className = "ap-err"; e.textContent = msg; box.appendChild(e);
        }
      });
  }
  function renderPanelList() {
    var box = $("#panelBody");
    if (!box) return;
    var list = admState.list;
    var counts = { all: list.length, pending: 0, accepted: 0, rejected: 0 };
    list.forEach(function (a) { counts[a.status] = (counts[a.status] || 0) + 1; });
    var tabs = [["all", { ar: "الكل", en: "All" }], ["pending", { ar: "قيد المراجعة", en: "Pending" }], ["accepted", { ar: "مقبول", en: "Accepted" }], ["rejected", { ar: "مرفوض", en: "Rejected" }]];
    var html = '<div class="ap-bar" data-reveal>' + userChip(admState.me.user) +
      '<span class="ap-linked">' + esc(t({ ar: "مسؤول — بانل المراجعة", en: "Admin — review panel" })) + '</span>' +
      '<button type="button" class="ap-btn ghost" id="admRefresh">' + esc(t({ ar: "تحديث", en: "Refresh" })) + '</button>' +
      '<button type="button" class="ap-btn ghost" id="apLogout">' + esc(t({ ar: "فصل الحساب", en: "Unlink" })) + '</button></div>' +
      '<div class="adm-stats" data-reveal>' + tabs.map(function (tb) {
        return '<button type="button" class="adm-tab' + (admState.filter === tb[0] ? " on" : "") + '" data-f="' + tb[0] + '"><b>' + counts[tb[0]] + '</b><span>' + esc(t(tb[1])) + '</span></button>';
      }).join("") + '</div>';
    var shown = list.filter(function (a) { return admState.filter === "all" || a.status === admState.filter; });
    html += shown.length ? '<div class="app-list adm-list">' + shown.map(admCard).join("") + '</div>'
      : '<div class="ap-card panel" data-reveal><p>' + esc(t({ ar: "لا توجد طلبات في هذا التصنيف.", en: "No applications in this filter." })) + '</p></div>';
    box.innerHTML = html;
    bindLogout();
    $$(".adm-tab").forEach(function (b) {
      b.addEventListener("click", function () { admState.filter = b.getAttribute("data-f"); renderPanelList(); });
    });
    var ref = $("#admRefresh");
    if (ref) ref.addEventListener("click", function () { ref.disabled = true; loadPanel(); });
    $$(".adm-decide").forEach(function (b) {
      b.addEventListener("click", function () { decideApplication(b.getAttribute("data-id"), b.getAttribute("data-d"), b); });
    });
    initReveal();
  }

  /* ---------- OPERATIONS CENTER PAGE ---------- */
  function renderOps() {
    renderRail(null);
    var top = { id: "top", time: "09:00", code: "OPERATIONS CENTER", issue: "FIELD · RADIO · LSPD", title: { en: "Operations Center", ar: "مركز العمليات" }, note: { ar: "التوزيع الميداني للوحدات وأكواد الراديو المستخدمة في العمليات.", en: "Field deployment of units and the radio codes used in operations." } };
    var dep = deploymentSec();
    var prot = getSec("protocols");
    var html = '<section class="sec page-top" id="top">' + sectionHead(top) + '</section>' +
      secHtml(dep) + (prot ? secHtml(prot) : "");
    $("#sections").innerHTML = html;
    initScroll(["top", "deployment", "protocols"]);
  }


  /* ============================================================
     FOOTER + TICKER
     ============================================================ */
  function renderFoot() {
    var f = C.footer;
    $("#foot").innerHTML =
      '<a class="foot-brand" href="index.html"><span class="crest">' + esc(t(C.site.crest)) + '</span>' +
        '<div><b>' + esc(t(f.title)) + '</b><span>' + esc(t(f.sub)) + '</span></div></a>' +
      '<nav class="foot-nav" aria-label="Footer">' + C.nav.map(function (n) {
        return '<a href="' + esc(n.href) + '"' + (n.shut ? ' class="shut"' : '') + '><i>' + esc(n.num) + '</i>' + esc(t(n.label)) + '</a>';
      }).join("") + '</nav>' +
      (f.discord ? '<a class="foot-discord" href="' + esc(f.discord.href) + '">' + esc(t(f.discord.label)) + '</a>' : "");
  }

  function renderTicker() {
    var items = (C.dispatch || []).map(function (x) {
      return "<span>" + esc(x) + "</span>";
    }).join("");
    $("#dispatch").innerHTML = '<div class="dispatch-track">' + items + items + '</div>';
  }

  /* ============================================================
     SCROLL BEHAVIOUR
     ============================================================ */
  function initReveal() {
    if (!("IntersectionObserver" in window)) {
      $$("[data-reveal]").forEach(function (el) { el.setAttribute("data-reveal", "on"); });
      return;
    }
    if (secObserver) secObserver.disconnect();
    secObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.setAttribute("data-reveal", "on");
          secObserver.unobserve(e.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -8% 0px" });
    $$("[data-reveal]").forEach(function (el) { secObserver.observe(el); });
  }

  function initScroll(ids) {
    var hud = $("#hud");
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        hud.classList.toggle("stuck", window.scrollY > 24);
        var y = window.scrollY + parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hud-h")) + parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-h") || 0) + 140;
        var active = ids[0];
        for (var i = 0; i < ids.length; i++) {
          var el = document.getElementById(ids[i]);
          if (el && el.offsetTop <= y) active = ids[i];
        }
        updateRail(active);
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();
  }

  function scrollToHash() {
    if (!location.hash) return;
    var el = document.getElementById(location.hash.slice(1));
    if (el) setTimeout(function () { el.scrollIntoView(); }, 80);
  }

  /* ============================================================
     BOOT
     ============================================================ */
  function boot() {
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    document.documentElement.setAttribute("data-theme", theme);

    renderTopnav();
    renderHud();
    renderFoot();
    renderTicker();

    if (PAGE === "handbook") {
      document.title = t({ ar: "الكُتيب", en: "Handbook" }) + " — " + t(C.site.name);
      renderHandbook();
    } else if (PAGE === "protocols") {
      document.title = t({ ar: "البروتوكولات العسكرية", en: "Military Protocols" }) + " — " + t(C.site.name);
      renderProtocols();
    } else if (PAGE === "officer") {
      document.title = t({ ar: "ملف العسكري", en: "Officer Profile" }) + " — " + t(C.site.name);
      renderOfficer();
    } else if (PAGE === "unit") {
      document.title = t({ ar: "أعضاء الوحدة", en: "Unit Members" }) + " — " + t(C.site.name);
      renderUnit();
    } else if (PAGE === "apply") {
      document.title = t({ ar: "التقديم", en: "Apply" }) + " — " + t(C.site.name);
      renderApply();
    } else if (PAGE === "applications") {
      document.title = t({ ar: "الطلبات", en: "Applications" }) + " — " + t(C.site.name);
      renderApplications();
    } else if (PAGE === "panel") {
      document.title = t({ ar: "بانل الطلبات", en: "Review Panel" }) + " — " + t(C.site.name);
      renderPanel();
    } else if (PAGE === "ops") {
      document.title = t({ ar: "مركز العمليات", en: "Operations Center" }) + " — " + t(C.site.name);
      renderOps();
    } else {
      document.title = t(C.site.name) + " — " + t(C.footer.title);
      renderHome();
    }

    initReveal();
    scrollToHash();
  }

  boot();
})();
