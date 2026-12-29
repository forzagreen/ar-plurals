/* المصادر ومعاني صيغ الزوائد — searchable table + Sankey + correspondence matrix over
   window.MASDARS (data.js). Two tables share one UI; each row is a correspondence
   src → dst with a type, a condition/phrase, examples, a note and a page. */
(function () {
  "use strict";

  var REPO_URL = ""; // set to the GitHub repository URL to show the header link
  var SEP = "\u0001"; // internal id separator (never appears in data)

  var DB = window.MASDARS || { tables: { masdar: { rows: [] }, maani: { rows: [] } }, generated: "" };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  // read a themeable token so the canvas Sankey matches the active light/dark palette
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  /* ------------------------- counted-noun agreement ------------------------- */
  // 1 → مفرد، 2 → مثنى، 3–10 → جمع، 11+ → مفرد منصوب (تمييز).
  function counted(n, f) {
    if (n === 1) return f.one;
    if (n === 2) return f.two;
    if (n <= 10) return n + " " + f.few;
    return n + " " + f.many;
  }
  var WAZN_GEN = { one: "وزن واحد", two: "وزنين اثنين", few: "أوزان", many: "وزنًا" };
  var SIGHA_GEN = { one: "صيغة واحدة", two: "صيغتين اثنتين", few: "صيغ", many: "صيغة" };
  var MAANA_NOM = { one: "معنى واحد", two: "معنيان اثنان", few: "معانٍ", many: "معنًى" };
  // the unit printed after a bare number in the header stats
  function unit(n, few, many) { return n >= 3 && n <= 10 ? few : many; }

  /* ------------------------------ table configs ----------------------------- */
  var CONF = {
    masdar: {
      title: "المصادر", file: "المصادر",
      srcLabel: "الفعل", dstLabel: "المصدر", condLabel: "الشرط", typeLabel: "الحكم",
      srcAxis: "أوزان الفعل", dstAxis: "أوزان المصدر",
      filterSrc: "وزن الفعل", filterDst: "وزن المصدر",
      focusSrc: "ركّز على وزن فعل", focusDst: "ركّز على وزن مصدر",
      types: ["قياسي", "سماعي", "نادر", "شاذ"],
      legend: ["قياسي", "سماعي أو نادر أو شاذ", "قياسي وغيره"],
      modeSrc: "فعل ← مصدر", modeDst: "مصدر ← فعل",
      placeholder: "ابحث عن وزن أو مثال أو دلالة… (مثلًا: فعالة، صوت، كتب)",
      subtitle: "تقابُل <strong>أوزان الأفعال</strong> و<strong>أوزان مصادرها</strong>: القياسيّ منها والسماعيّ والشاذّ، مع شروطها وأمثلتها.",
      verticalCols: false,
      srcTip: function (n) { return "وزن فعل، مصدره على " + counted(n, WAZN_GEN); },
      dstTip: function (n) { return "وزن مصدر، يَرِد من " + counted(n, WAZN_GEN) + " للفعل"; },
      stats: function (rows, nSrc, nDst) {
        return [[rows, unit(rows, "تقابُلات", "تقابُلًا")], [nSrc, unit(nSrc, "أوزان للفعل", "وزنًا للفعل")],
          [nDst, unit(nDst, "أوزان للمصدر", "وزنًا للمصدر")]];
      }
    },
    maani: {
      title: "معاني صيغ الزوائد", file: "معاني صيغ الزوائد",
      srcLabel: "الصيغة", dstLabel: "المعنى", condLabel: "عبارة الكتاب", typeLabel: "الورود",
      srcAxis: "صيغ الأفعال المزيدة", dstAxis: "المعاني",
      filterSrc: "الصيغة", filterDst: "المعنى",
      focusSrc: "ركّز على صيغة", focusDst: "ركّز على معنى",
      types: ["مشهور", "قليل", "نادر"],
      legend: ["مشهور", "قليل أو نادر", "مشهور وغيره"],
      modeSrc: "صيغة ← معنى", modeDst: "معنى ← صيغة",
      placeholder: "ابحث عن صيغة أو معنى أو مثال… (مثلًا: استفعل، المطاوعة، استغفر)",
      subtitle: "ما تدلّ عليه <strong>صيغ الأفعال المزيدة</strong> من <strong>المعاني</strong>، مع عبارة الكتاب وأمثلته.",
      verticalCols: true,
      srcTip: function (n) { return "صيغة، لها " + counted(n, MAANA_NOM); },
      dstTip: function (n) { return "معنى، يَرِد في " + counted(n, SIGHA_GEN); },
      stats: function (rows, nSrc, nDst) {
        return [[rows, unit(rows, "تقابُلات", "تقابُلًا")], [nSrc, unit(nSrc, "صيغ", "صيغة")],
          [nDst, unit(nDst, "معانٍ", "معنًى")]];
      }
    }
  };
  var TABLE_IDS = ["masdar", "maani"];
  var cur = "masdar", C = CONF[cur], ROWS = DB.tables[cur].rows;

  /* ----------------------------- Arabic helpers ----------------------------- */
  var DIAC = /[ً-ْٰـ]/;      // harakat + superscript alef + tatweel (all stripped by normalize)
  var HARAKA = /[ً-ْٰ]/;     // vowel marks only (no tatweel) — significant when the user types them
  var TATWEEL = "ـ";
  function fold(ch) {
    if ("أإآٱ".indexOf(ch) >= 0) return "ا";
    if (ch === "ى") return "ي";
    if (ch === "ة") return "ه";
    return ch;
  }
  function buildNorm(str) {
    var norm = "", map = [];
    for (var i = 0; i < str.length; i++) {
      if (DIAC.test(str[i])) continue;
      norm += fold(str[i]); map.push(i);
    }
    return { norm: norm, map: map };
  }
  function normalize(str) { return buildNorm(str).norm; }
  // like buildNorm but KEEPS harakat (folds letters, drops only tatweel) — for diacritic-sensitive search
  function buildNormH(str) {
    var norm = "", map = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === TATWEEL) continue;
      norm += HARAKA.test(ch) ? ch : fold(ch); map.push(i);
    }
    return { norm: norm, map: map };
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  // turn a harakat-bearing query into a regex source: letters the user vowelled must carry that
  // exact haraka; letters left bare match any/no haraka. Runs against a buildNormH() haystack.
  function buildQueryRegex(qh) {
    var src = "";
    for (var i = 0; i < qh.length; i++) {
      if (HARAKA.test(qh[i])) continue; // stray mark with no preceding letter — skip
      src += escRe(qh[i]);
      var har = "";
      while (i + 1 < qh.length && HARAKA.test(qh[i + 1])) { har += qh[++i]; }
      src += har || "[ً-ْٰ]*";
    }
    return src;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  // paint <mark> around the given [start,end) ranges of the original string
  function paintRanges(str, ranges) {
    if (!ranges.length) return esc(str);
    var out = "", pos = 0;
    ranges.forEach(function (r) {
      out += esc(str.slice(pos, r[0])) + "<mark>" + esc(str.slice(r[0], r[1])) + "</mark>";
      pos = r[1];
    });
    return out + esc(str.slice(pos));
  }
  // highlight of normalized query nq within str; diacritic-sensitive when the active query is vowelled
  function hl(str, nq) {
    if (!nq) return esc(str);
    if (state.hasDiac && state.rxg) return hlRegex(str, state.rxg);
    var b = buildNorm(str), hay = b.norm, from = 0, idx, ranges = [];
    while ((idx = hay.indexOf(nq, from)) !== -1) {
      ranges.push([b.map[idx], b.map[idx + nq.length - 1] + 1]);
      from = idx + nq.length;
    }
    return paintRanges(str, ranges);
  }
  function hlRegex(str, rx) {
    var b = buildNormH(str), hay = b.norm, ranges = [], m;
    rx.lastIndex = 0;
    while ((m = rx.exec(hay)) !== null) {
      if (!m[0].length) { rx.lastIndex++; continue; }
      ranges.push([b.map[m.index], b.map[m.index + m[0].length - 1] + 1]);
    }
    return paintRanges(str, ranges);
  }

  /* ------------------------------ derived index ----------------------------- */
  // sources keep the order of the book (first appearance); targets are alphabetical
  var sources = [], targets = [], sections = [], cellMap = {}, outAdj = {}, inAdj = {};
  function buildIndex() {
    sources = []; targets = []; sections = []; cellMap = {}; outAdj = {}; inAdj = {};
    var ss = {}, ts = {}, secs = {};
    ROWS.forEach(function (r) {
      if (!ss[r.src]) { ss[r.src] = 1; sources.push(r.src); }
      if (!ts[r.dst]) { ts[r.dst] = 1; targets.push(r.dst); }
      if (r.sec && !secs[r.sec]) { secs[r.sec] = 1; sections.push(r.sec); }
      var k = r.src + SEP + r.dst;
      (cellMap[k] = cellMap[k] || []).push(r);
      (outAdj[r.src] = outAdj[r.src] || {})[r.dst] = 1;
      (inAdj[r.dst] = inAdj[r.dst] || {})[r.src] = 1;
      if (r._n) return; // already indexed on an earlier visit to this table
      var all = [r.src, r.dst, r.type, r.cond, r.examples, r.note, r.sec || "", r.trans || "", r.sem || ""].join(" ");
      r._ns = normalize(r.src);
      r._nd = normalize(r.dst);
      r._n = normalize(all);
      r._nh = buildNormH(all).norm;
    });
    targets.sort(new Intl.Collator("ar").compare);
  }
  function outDeg(s) { return Object.keys(outAdj[s] || {}).length; }
  function inDeg(d) { return Object.keys(inAdj[d] || {}).length; }

  /* --------------------------- example rendering ---------------------------- */
  function tag(type) {
    var i = C.types.indexOf(type);
    return '<span class="tag t' + (i < 0 ? 2 : i) + '">' + esc(type) + "</span>";
  }
  // a → b pairs read right-to-left, so the arrow points left; a gloss trails in a lighter face
  function exChip(e, nq) {
    var h = '<span class="pair"><b>' + hl(e.a, nq) + "</b>";
    if (e.b) h += "<i>←</i><b>" + hl(e.b, nq) + "</b>";
    if (e.g) h += '<span class="gloss">' + hl(e.g, nq) + "</span>";
    return h + "</span>";
  }
  function renderExamples(r, nq) {
    var h = '<div class="ex-pairs">' + (r.ex || []).map(function (e) { return exChip(e, nq); }).join("") + "</div>";
    if (r.note) h += '<span class="ex-note">' + hl(r.note, nq) + "</span>";
    return h;
  }
  function condCell(r, nq) {
    var h = r.cond ? '<span class="cond-text">' + hl(r.cond, nq) + "</span>" : '<span class="muted">—</span>';
    var meta = [];
    if (r.sec && r.sec.indexOf("مصادر") !== 0) meta.push(esc(r.sec));
    if (r.page) meta.push("ص " + esc(r.page));
    return h + '<span class="row-meta">' + meta.join(" · ") + "</span>";
  }

  /* ================================ TABLE =================================== */
  // exact: null (free search) | {s,d} (exact pattern filter from a click)
  // hasDiac: the query carries harakat → match/highlight diacritic-sensitively via rx/rxg
  var state = { q: "", nq: "", type: "all", sec: "all", mode: "flat", exact: null, hasDiac: false, rx: null, rxg: null };

  // recompute the search state from a raw query string
  function applyQuery(raw) {
    state.q = raw;
    state.nq = normalize(raw);
    state.hasDiac = !!state.nq && HARAKA.test(raw);
    if (state.hasDiac) {
      var src = buildQueryRegex(buildNormH(raw).norm);
      state.rx = new RegExp(src);        // stateless test() over r._nh
      state.rxg = new RegExp(src, "g");  // exec() loop for highlighting
    } else { state.rx = state.rxg = null; }
  }

  function matchRow(r) {
    if (state.type !== "all" && r.type !== state.type) return false;
    if (state.sec !== "all" && r.sec !== state.sec) return false;
    if (state.exact) {
      if (state.exact.s != null && r.src !== state.exact.s) return false;
      if (state.exact.d != null && r.dst !== state.exact.d) return false;
      return true;
    }
    if (!state.nq) return true;
    if (state.hasDiac) return state.rx.test(r._nh);
    return r._n.indexOf(state.nq) !== -1;
  }
  // ranking for free-text search: exact column match first, then pattern, then the rest
  function tier(r) {
    if (r._ns === state.nq || r._nd === state.nq) return 0;
    if (r._ns.indexOf(state.nq) !== -1 || r._nd.indexOf(state.nq) !== -1) return 1;
    return 2;
  }
  function patternCell(p, nq, role) {
    return '<span class="pattern clickable" data-pattern="' + esc(p) + '" data-role="' + role +
      '">' + hl(p, nq) + "</span>";
  }

  function renderTable() {
    var rows = ROWS.filter(matchRow);
    if (!state.exact && state.nq && state.mode === "flat") {
      rows = rows.slice().sort(function (a, b) { return tier(a) - tier(b); }); // stable
    }
    $("#result-count").textContent = "عدد النتائج: " + rows.length + " من " + ROWS.length;
    renderActiveFilter();
    var table = $("#table"), empty = $("#empty");
    if (!rows.length) { table.innerHTML = ""; empty.hidden = false; return; }
    empty.hidden = true;
    if (state.mode === "flat") renderFlat(table, rows);
    else renderGrouped(table, rows, state.mode === "bySrc");
    wirePatterns(table);
  }
  function tailCells(r) {
    return '<td class="col-cond">' + condCell(r, state.nq) + "</td><td>" + tag(r.type) +
      '</td><td class="col-examples">' + renderExamples(r, state.nq) + "</td>";
  }
  function headRow(a, b) {
    return "<thead><tr><th>" + a + "</th><th>" + b + "</th><th>" + C.condLabel + "</th><th>" +
      C.typeLabel + "</th><th>الأمثلة</th></tr></thead><tbody>";
  }
  function renderFlat(table, rows) {
    var h = headRow(C.srcLabel, C.dstLabel);
    rows.forEach(function (r) {
      h += "<tr><td>" + patternCell(r.src, state.nq, "s") + "</td><td>" +
        patternCell(r.dst, state.nq, "d") + "</td>" + tailCells(r) + "</tr>";
    });
    table.innerHTML = h + "</tbody>";
  }
  function renderGrouped(table, rows, bySrc) {
    var gk = bySrc ? "src" : "dst", ok = bySrc ? "dst" : "src";
    var gRole = bySrc ? "s" : "d", oRole = bySrc ? "d" : "s";
    var order = bySrc ? sources : targets;
    var buckets = {};
    rows.forEach(function (r) { (buckets[r[gk]] = buckets[r[gk]] || []).push(r); });
    var h = bySrc ? headRow(C.srcLabel, C.dstLabel) : headRow(C.dstLabel, C.srcLabel);
    order.forEach(function (key) {
      var items = buckets[key]; if (!items) return;
      items.forEach(function (r, i) {
        h += "<tr" + (i === 0 ? ' class="group-start"' : "") + ">";
        if (i === 0) h += '<td class="col-group" rowspan="' + items.length + '">' +
          patternCell(key, state.nq, gRole) + '<span class="count-pill">' + items.length + "</span></td>";
        h += "<td>" + patternCell(r[ok], state.nq, oRole) + "</td>" + tailCells(r) + "</tr>";
      });
    });
    table.innerHTML = h + "</tbody>";
  }
  function wirePatterns(scope) {
    scope.querySelectorAll(".pattern.clickable").forEach(function (el) {
      el.addEventListener("click", function () {
        var pat = el.getAttribute("data-pattern"), role = el.getAttribute("data-role");
        if (role === "d") filterExact({ d: pat }, "byDst");
        else filterExact({ s: pat }, "bySrc");
      });
    });
  }
  function opt(kind, name) { return '<option value="' + kind + SEP + esc(name) + '">' + esc(name) + "</option>"; }
  // clicking a pattern → exact filter on it; a matrix cell → exact pair
  function filterExact(exact, mode) {
    state.exact = exact;
    applyQuery("");
    $("#search").value = "";
    if (mode) setMode(mode);
    renderTable();
    switchView("table");
  }
  function clearFilter() {
    state.exact = null; applyQuery("");
    $("#search").value = "";
    renderTable();
  }
  function setMode(mode) {
    state.mode = mode;
    var btn = document.querySelector('#mode-filter .chip[data-mode="' + mode + '"]');
    if (btn) setActive("#mode-filter", btn);
  }
  function renderActiveFilter() {
    var el = $("#active-filter");
    if (!state.exact) { el.hidden = true; el.innerHTML = ""; return; }
    var label;
    if (state.exact.s != null && state.exact.d != null)
      label = "<b>" + esc(state.exact.s) + "</b> ← <b>" + esc(state.exact.d) + "</b>";
    else if (state.exact.s != null) label = C.filterSrc + ": <b>" + esc(state.exact.s) + "</b>";
    else label = C.filterDst + ": <b>" + esc(state.exact.d) + "</b>";
    el.innerHTML = '<span class="filter-chip">عرض ' + label +
      ' <button class="x" type="button" aria-label="إلغاء التصفية">✕</button></span>';
    el.hidden = false;
    el.querySelector(".x").addEventListener("click", clearFilter);
  }

  /* ================================ MATRIX ================================= */
  var matrixOrder = "degree";
  function renderMatrix() {
    var coll = new Intl.Collator("ar");
    var rowsOrder = sources.slice(), colsOrder = targets.slice();
    if (matrixOrder === "degree") {
      rowsOrder.sort(function (a, b) { return outDeg(b) - outDeg(a) || sources.indexOf(a) - sources.indexOf(b); });
      colsOrder.sort(function (a, b) { return inDeg(b) - inDeg(a) || coll.compare(a, b); });
    }
    var primary = C.types[0];
    var h = '<table class="matrix' + (C.verticalCols ? " vertical-cols" : "") + '"><thead><tr><th class="corner">' +
      '<span class="cax">' + C.dstAxis + ' ←</span><span class="rax">' + C.srcAxis + " ↓</span></th>";
    colsOrder.forEach(function (d) {
      h += '<th class="col-h"><span class="pattern clickable" data-pattern="' + esc(d) +
        '" data-role="d" title="' + esc(d) + " — " + esc(C.dstTip(inDeg(d))) + '">' + esc(d) + "</span></th>";
    });
    h += "</tr></thead><tbody>";
    rowsOrder.forEach(function (s) {
      h += '<tr><th class="row-h"><span class="pattern clickable" data-pattern="' + esc(s) +
        '" data-role="s" title="' + esc(s) + " — " + esc(C.srcTip(outDeg(s))) + '">' + esc(s) + "</span></th>";
      var row = outAdj[s] || {};
      colsOrder.forEach(function (d) {
        if (!row[d]) { h += '<td class="m-cell"></td>'; return; }
        var recs = cellMap[s + SEP + d] || [];
        var hasP = recs.some(function (r) { return r.type === primary; });
        var hasO = recs.some(function (r) { return r.type !== primary; });
        var cls = hasP && hasO ? "both" : hasO ? "adj" : "noun";
        h += '<td class="m-cell on ' + cls + '" data-s="' + esc(s) + '" data-d="' + esc(d) + '"></td>';
      });
      h += "</tr>";
    });
    $("#matrix").innerHTML = h + "</tbody></table>";
    wirePatterns($("#matrix"));
    wireMatrixCells();
  }
  function wireMatrixCells() {
    var tip = $("#tooltip"), m = $("#matrix");
    m.querySelectorAll(".m-cell.on").forEach(function (c) {
      c.addEventListener("mouseenter", function () {
        var s = c.getAttribute("data-s"), d = c.getAttribute("data-d");
        var recs = cellMap[s + SEP + d] || [];
        var body = recs.map(function (r) {
          return '<div class="tip-row">' + tag(r.type) + "<div>" +
            (r.cond ? '<div class="tip-cond">' + esc(r.cond) + "</div>" : "") +
            '<div class="ex-pairs">' + (r.ex || []).map(function (e) { return exChip(e, ""); }).join("") +
            "</div></div></div>";
        }).join("");
        tip.innerHTML = '<div class="tip-title"><b>' + esc(s) + "</b> ← <b>" + esc(d) + "</b></div>" + body;
        tip.hidden = false;
      });
      c.addEventListener("mousemove", function (e) { placeTip(e); });
      c.addEventListener("mouseleave", function () { tip.hidden = true; });
      c.addEventListener("click", function () {
        filterExact({ s: c.getAttribute("data-s"), d: c.getAttribute("data-d") }, "flat");
      });
    });
    function placeTip(e) {
      var pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
      var x = e.clientX - pad - w, y = e.clientY + pad;
      if (x < 6) x = e.clientX + pad;
      if (y + h > window.innerHeight - 6) y = e.clientY - pad - h;
      tip.style.left = Math.max(6, x) + "px";
      tip.style.top = Math.max(6, y) + "px";
    }
  }

  /* ================================ SANKEY ================================= */
  var chart = null, chartReady = false, graphDrawn = false;
  function ensureChart() {
    if (chartReady) return !!chart;
    chartReady = true;
    if (!window.echarts) { $("#sankey").style.display = "none"; $("#sankey-fallback").hidden = false; return false; }
    chart = window.echarts.init($("#sankey"), null, { renderer: "canvas" });
    window.addEventListener("resize", function () { if (chart) chart.resize(); });
    // clicking a node focuses on it — same as picking it from the dropdown
    chart.on("click", function (p) {
      if (p.dataType !== "node") return;
      var sel = $("#focus-select");
      sel.value = p.data.name;
      renderGraph(sel.value);
    });
    return true;
  }
  function nodeName(id) { return id.slice(2); }
  function buildGraph(focus) {
    var pairs = [];
    if (focus === "*") ROWS.forEach(function (r) { pairs.push([r.src, r.dst]); });
    else {
      var kind = focus[0], name = focus.slice(2);
      if (kind === "S") Object.keys(outAdj[name] || {}).forEach(function (d) { pairs.push([name, d]); });
      else Object.keys(inAdj[name] || {}).forEach(function (s) { pairs.push([s, name]); });
    }
    var nodeSet = {}, links = [], seen = {};
    pairs.forEach(function (pr) {
      var sId = "S" + SEP + pr[0], dId = "D" + SEP + pr[1];
      nodeSet[sId] = "S"; nodeSet[dId] = "D";
      var k = sId + ">" + dId; if (seen[k]) return; seen[k] = 1;
      links.push({ source: sId, target: dId, value: (cellMap[pr[0] + SEP + pr[1]] || []).length || 1 });
    });
    var cSrc = cssVar("--sankey-singular", "#1f6f54"), cDst = cssVar("--sankey-plural", "#c8772b");
    var nodes = Object.keys(nodeSet).map(function (id) {
      var isS = nodeSet[id] === "S";
      // sources on the right (depth 1), targets on the left (depth 0) — flows R→L like Arabic
      return { name: id, depth: isS ? 1 : 0, itemStyle: { color: isS ? cSrc : cDst } };
    });
    return { nodes: nodes, links: links };
  }
  function renderGraph(focus) {
    if (!ensureChart()) return;
    var g = buildGraph(focus);
    var perCol = Math.max(
      g.nodes.filter(function (n) { return n.name[0] === "S"; }).length,
      g.nodes.filter(function (n) { return n.name[0] === "D"; }).length);
    var dense = g.nodes.length > 70;
    var fs = dense ? 12 : 16;
    var isDark = document.documentElement.dataset.theme === "dark";
    // faint base links read lighter on dark, so lift their opacity a touch there
    var lineOp = dense ? (isDark ? 0.13 : 0.08) : (isDark ? 0.4 : 0.3);
    // give every node room to breathe so the all-at-once view stays legible
    $("#sankey").style.height = Math.min(4400, Math.max(460, perCol * 30 + 90)) + "px";
    chart.resize();
    chart.setOption({
      animation: false,
      tooltip: {
        trigger: "item", confine: true,
        backgroundColor: cssVar("--tip-bg", "#fff"), borderColor: cssVar("--line", "#e3dccc"),
        textStyle: { color: cssVar("--ink", "#20303a"), fontFamily: "Noto Naskh Arabic, serif", fontSize: 15 },
        formatter: function (p) {
          if (p.dataType === "edge") {
            var s = nodeName(p.data.source), t = nodeName(p.data.target);
            var recs = cellMap[s + SEP + t] || [];
            var ex = recs.map(function (r) {
              var items = (r.ex || []).slice(0, 4).map(function (x) { return esc(x.b ? x.a + " ← " + x.b : x.a); }).join("، ");
              return "<b>" + esc(r.type) + "</b>" + (r.cond && cur === "masdar" ? " (" + esc(r.cond) + ")" : "") + (items ? ": " + items : "");
            }).join("<br>");
            return "<b>" + esc(s) + "</b> ← <b>" + esc(t) + "</b>" + (ex ? "<br>" + ex : "");
          }
          var nm = nodeName(p.data.name), k = p.data.name[0];
          return "<b>" + esc(nm) + "</b> — " + esc(k === "S" ? C.srcTip(outDeg(nm)) : C.dstTip(inDeg(nm)));
        },
        extraCssText: "max-width:420px;white-space:normal;direction:rtl;text-align:right;"
      },
      series: [{
        type: "sankey", right: 120, left: 190, top: 18, bottom: 18,
        nodeWidth: 13, nodeGap: dense ? 7 : 11, draggable: false,
        nodeAlign: "justify", layoutIterations: 64,
        emphasis: { focus: "adjacency", blurScope: "coordinateSystem", lineStyle: { opacity: 0.6 } },
        blur: { itemStyle: { opacity: 0.25 }, label: { opacity: 0.15 }, lineStyle: { opacity: 0.03 } },
        label: { fontFamily: "Noto Naskh Arabic, serif", fontSize: fs, fontWeight: "bold",
          color: cssVar("--ink", "#20303a"), formatter: function (p) { return nodeName(p.name); } },
        lineStyle: { color: "gradient", opacity: lineOp, curveness: 0.5 },
        data: g.nodes, links: g.links
      }]
    }, true);
  }
  function populateFocus() {
    var sel = $("#focus-select");
    sel.innerHTML = '<option value="*">جميع التقابُلات</option>' +
      '<optgroup label="' + C.focusSrc + '">' + sources.map(function (s) { return opt("S", s); }).join("") +
      '</optgroup><optgroup label="' + C.focusDst + '">' + targets.map(function (d) { return opt("D", d); }).join("") + "</optgroup>";
    sel.value = "*";
  }

  /* ============================ TABLES & TABS ============================== */
  var VIEWS = ["table", "graph", "matrix"];
  var view = "table", matrixDrawn = false;
  function setHash() {
    var h = cur + "/" + view;
    if (location.hash.slice(1) !== h) history.replaceState(null, "", "#" + h);
  }
  function switchView(v, skipHash) {
    if (VIEWS.indexOf(v) === -1) v = "table";
    view = v;
    document.querySelectorAll(".tab").forEach(function (t) {
      var on = t.dataset.view === v;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    VIEWS.forEach(function (x) { $("#view-" + x).classList.toggle("is-active", x === v); });
    $("#tooltip").hidden = true;
    if (v === "matrix" && !matrixDrawn) { matrixDrawn = true; renderMatrix(); }
    if (v === "graph") {
      if (!graphDrawn) { graphDrawn = true; renderGraph($("#focus-select").value); }
      else if (chart) chart.resize();
    }
    if (!skipHash) setHash();
  }
  // make table `id` current: rebuild the index, relabel every control, redraw the open view
  function switchTable(id, skipHash) {
    if (TABLE_IDS.indexOf(id) === -1) id = "masdar";
    cur = id; C = CONF[id]; ROWS = DB.tables[id].rows;
    buildIndex();
    state.type = "all"; state.sec = "all"; state.mode = "flat"; state.exact = null; applyQuery("");
    document.querySelectorAll(".dataset").forEach(function (b) {
      var on = b.dataset.table === id;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    $("#subtitle").innerHTML = C.subtitle;
    $("#search").value = ""; $("#search").placeholder = C.placeholder;
    $("#type-label").textContent = C.typeLabel;
    $("#type-filter").innerHTML = '<button class="chip is-active" data-type="all">الكل</button>' +
      C.types.map(function (t) { return '<button class="chip" data-type="' + esc(t) + '">' + esc(t) + "</button>"; }).join("");
    $("#mode-filter").innerHTML = '<button class="chip is-active" data-mode="flat">الجدول الكامل</button>' +
      '<button class="chip" data-mode="bySrc">' + C.modeSrc + '</button><button class="chip" data-mode="byDst">' + C.modeDst + "</button>";
    var secBox = $("#sec-control");
    secBox.hidden = !sections.length;
    $("#sec-select").innerHTML = '<option value="all">كل الأبواب</option>' +
      sections.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + "</option>"; }).join("");
    $("#legend").innerHTML = '<span><i class="sw noun"></i> ' + C.legend[0] + '</span><span><i class="sw adj"></i> ' +
      C.legend[1] + '</span><span><i class="sw both"></i> ' + C.legend[2] + "</span>" +
      '<span class="legend-hint">مرّر على أيِّ خليّة لرؤية الأمثلة، أو انقر عليها لعرضها في الجدول</span>';
    $("#ax-src").textContent = C.srcAxis; $("#ax-dst").textContent = C.dstAxis;
    var enc = encodeURIComponent(C.file);
    $("#dl-csv").href = "data/csv/" + enc + ".csv";
    $("#dl-json").href = "data/json/" + enc + ".json";
    $("#dl-xlsx").href = "data/xlsx/" + enc + ".xlsx";
    $("#dl-label").textContent = "تنزيل «" + C.title + "»:";
    renderStats();
    populateFocus();
    renderTable();
    matrixDrawn = false; graphDrawn = false;
    switchView(view, skipHash);
  }
  // #masdar/table · #maani/graph · or a bare view / table name
  function route() {
    var parts = decodeURIComponent(location.hash.slice(1)).split("/");
    var t = TABLE_IDS.indexOf(parts[0]) !== -1 ? parts[0] : cur;
    var v = VIEWS.indexOf(parts[1]) !== -1 ? parts[1] : VIEWS.indexOf(parts[0]) !== -1 ? parts[0] : view;
    if (t !== cur) { view = v; switchTable(t, true); }
    else switchView(v, true);
  }

  /* ================================ THEME ================================== */
  // choice ∈ {auto, light, dark}; "auto" follows the OS. The resolved light/dark
  // value drives CSS via <html data-theme>, and re-tints the canvas Sankey.
  var prefersDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function themeChoice() { try { return localStorage.getItem("theme") || "auto"; } catch (e) { return "auto"; } }
  function resolveTheme(choice) {
    return (choice === "dark" || (choice === "auto" && prefersDark && prefersDark.matches)) ? "dark" : "light";
  }
  function applyTheme(choice) {
    var root = document.documentElement, resolved = resolveTheme(choice);
    root.dataset.theme = resolved;
    root.dataset.themeChoice = choice;
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#14181b" : "#f5f1e8");
    document.querySelectorAll(".theme-btn").forEach(function (b) {
      var on = b.dataset.themeChoice === choice;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (graphDrawn && chart) renderGraph($("#focus-select").value); // recolor canvas viz
  }
  function setTheme(choice) {
    try { localStorage.setItem("theme", choice); } catch (e) {}
    applyTheme(choice);
  }
  function wireTheme() {
    $("#theme-toggle").addEventListener("click", function (e) {
      var b = e.target.closest(".theme-btn"); if (b) setTheme(b.dataset.themeChoice);
    });
    if (prefersDark) {
      var onSys = function () { if (themeChoice() === "auto") applyTheme("auto"); };
      if (prefersDark.addEventListener) prefersDark.addEventListener("change", onSys);
      else if (prefersDark.addListener) prefersDark.addListener(onSys);
    }
    applyTheme(themeChoice());
  }

  /* =============================== bootstrap =============================== */
  function renderStats() {
    $("#stats").innerHTML = C.stats(ROWS.length, sources.length, targets.length)
      .map(function (it) { return '<div class="stat"><b>' + it[0] + "</b><span>" + it[1] + "</span></div>"; }).join("");
    if (DB.generated) $("#generated").innerHTML = 'آخر تحديث للبيانات: <span dir="ltr">' + esc(DB.generated) + "</span>";
    if (REPO_URL) { var rl = $("#repo-link"); rl.href = REPO_URL; rl.hidden = false; }
  }
  function setActive(group, btn) {
    document.querySelectorAll(group + " .chip").forEach(function (c) { c.classList.remove("is-active"); });
    btn.classList.add("is-active");
  }
  function wire() {
    var s = $("#search"), t;
    s.addEventListener("input", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        state.exact = null; // typing leaves the exact-pattern filter
        applyQuery(s.value.trim()); renderTable();
      }, 110);
    });
    $("#focus-select").addEventListener("change", function () { renderGraph($("#focus-select").value); });
    $("#sankey-reset").addEventListener("click", function () {
      var sel = $("#focus-select"); sel.value = "*"; renderGraph("*");
    });
    $("#type-filter").addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (!b) return;
      state.type = b.dataset.type; setActive("#type-filter", b); renderTable();
    });
    $("#sec-select").addEventListener("change", function () {
      state.sec = $("#sec-select").value; renderTable();
    });
    $("#mode-filter").addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (!b) return;
      state.mode = b.dataset.mode; setActive("#mode-filter", b); renderTable();
    });
    $("#matrix-order").addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (!b) return;
      matrixOrder = b.dataset.order; setActive("#matrix-order", b); renderMatrix();
    });
    document.querySelector(".tabs").addEventListener("click", function (e) {
      var b = e.target.closest(".tab"); if (b) switchView(b.dataset.view);
    });
    document.querySelector(".datasets").addEventListener("click", function (e) {
      var b = e.target.closest(".dataset"); if (b && b.dataset.table !== cur) switchTable(b.dataset.table);
    });
  }

  wire();
  wireTheme();
  var first = decodeURIComponent(location.hash.slice(1)).split("/");
  if (VIEWS.indexOf(first[1]) !== -1) view = first[1];
  else if (VIEWS.indexOf(first[0]) !== -1) view = first[0];
  switchTable(TABLE_IDS.indexOf(first[0]) !== -1 ? first[0] : "masdar", true);
  window.addEventListener("hashchange", route);
})();
