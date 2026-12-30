(function () {
  'use strict';

  var DATA = window.ASEAN_DATA;
  if (!DATA) {
    document.body.innerHTML = '<p style="padding:24px">Data dashboard tidak ditemukan. Jalankan ulang skrip pengambilan data.</p>';
    return;
  }

  var COUNTRIES = DATA.countries;
  var INDICATORS = DATA.indicators;
  var LATEST = DATA.latest;
  var SERIES = DATA.series;
  var SCORING_YEAR_MAX = DATA.meta.scoringYearMax;
  var YEARS = DATA.meta.years;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MAX_WEIGHT = 40;
  var WEIGHT_STEP = 5;

  var COUNTRY_COLORS = {
    IDN: '#60A5FA',
    MYS: '#34D399',
    THA: '#FBBF24',
    VNM: '#F87171',
    PHL: '#A78BFA',
    SGP: '#22D3EE',
    BRN: '#FB923C',
    KHM: '#4ADE80',
    LAO: '#F472B6',
    MMR: '#94A3B8'
  };

  var SCATTER_LABEL_POS = {
    SGP: { dx: 14, dy: 14, anchor: 'start' },
    MYS: { dx: 12, dy: 4, anchor: 'start' },
    THA: { dx: -12, dy: -12, anchor: 'end' },
    VNM: { dx: 12, dy: 4, anchor: 'start' },
    IDN: { dx: 12, dy: 4, anchor: 'start' },
    PHL: { dx: -12, dy: 4, anchor: 'end' },
    KHM: { dx: 12, dy: -6, anchor: 'start' },
    LAO: { dx: -12, dy: 12, anchor: 'end' },
    MMR: { dx: 12, dy: 4, anchor: 'start' }
  };

  var numberFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
  var integerFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
  var compactFmt = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });

  function el(id) { return document.getElementById(id); }
  function countryByCode(code) {
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i].code === code) return COUNTRIES[i];
    return null;
  }
  function indicatorByCode(code) {
    for (var i = 0; i < INDICATORS.length; i++) if (INDICATORS[i].code === code) return INDICATORS[i];
    return null;
  }
  function fmtScore(v) { return numberFmt.format(v); }
  function fmtValue(ind, v) {
    if (v === null || v === undefined) return '—';
    var s;
    if (ind.code === 'SP.POP.TOTL') s = integerFmt.format(v);
    else if (ind.code === 'NY.GDP.PCAP.CD') s = 'US$' + integerFmt.format(v);
    else s = numberFmt.format(v) + '%';
    return s;
  }
  function fmtYearTick(v) {
    if (Math.abs(v) >= 1000) return compactFmt.format(v);
    if (Math.abs(v) >= 10) return numberFmt.format(Math.round(v));
    return numberFmt.format(v);
  }
  function svg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }
  function svgText(parent, x, y, text, cls, extra) {
    var t = svg('text', { x: x, y: y });
    if (cls) t.setAttribute('class', cls);
    if (extra) Object.keys(extra).forEach(function (k) { t.setAttribute(k, extra[k]); });
    t.textContent = text;
    parent.appendChild(t);
    return t;
  }
  function elWith(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  /* ---------------- scoring ---------------- */

  function defaultWeights() {
    var w = {};
    INDICATORS.forEach(function (ind) { w[ind.code] = ind.weight; });
    return w;
  }

  function normalizedScores(ind) {
    var values = {};
    var hasAny = false;
    COUNTRIES.forEach(function (c) {
      var rec = LATEST[c.code] && LATEST[c.code][ind.code];
      if (rec && rec.year <= SCORING_YEAR_MAX) {
        values[c.code] = ind.log ? Math.log(rec.value) : rec.value;
        hasAny = true;
      }
    });
    var out = {};
    if (!hasAny) return out;
    var keys = Object.keys(values);
    var lo = Infinity, hi = -Infinity;
    keys.forEach(function (k) { if (values[k] < lo) lo = values[k]; if (values[k] > hi) hi = values[k]; });
    keys.forEach(function (k) {
      var s = hi > lo ? (values[k] - lo) / (hi - lo) : 0;
      if (ind.invert) s = 1 - s;
      out[k] = s;
    });
    return out;
  }

  function computeScores(weights) {
    var acc = {};
    COUNTRIES.forEach(function (c) { acc[c.code] = { sum: 0, weight: 0, indicators: 0 }; });
    INDICATORS.forEach(function (ind) {
      var w = weights[ind.code] || 0;
      if (w <= 0) return;
      var scores = normalizedScores(ind);
      Object.keys(scores).forEach(function (code) {
        acc[code].sum += scores[code] * w;
        acc[code].weight += w;
        acc[code].indicators += 1;
      });
    });
    var rows = [];
    COUNTRIES.forEach(function (c) {
      var a = acc[c.code];
      if (a.weight <= 0) return;
      rows.push({ code: c.code, name: c.name, score: 100 * a.sum / a.weight, usedWeight: a.weight, indicatorCount: a.indicators });
    });
    rows.sort(function (a, b) { return b.score - a.score || a.code.localeCompare(b.code); });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    return rows;
  }

  function rankMap(rows) {
    var m = {};
    rows.forEach(function (r) { m[r.code] = r.rank; });
    return m;
  }

  /* ---------------- shared renderers ---------------- */

  function renderRanking(container, rows, baseRanks, showDelta) {
    clear(container);
    if (!rows.length) {
      container.appendChild(elWith('p', 'empty-state', 'Tidak ada negara yang bisa diskor. Naikkan minimal satu bobot indikator.'));
      return;
    }
    rows.forEach(function (r, i) {
      var row = elWith('div', 'rank-row' + (i === 0 ? ' is-top' : '') + (r.code === 'BRN' ? ' is-bn' : ''));
      row.appendChild(elWith('span', 'rank-pos', String(r.rank)));
      row.appendChild(elWith('span', 'rank-name', r.name));
      var track = elWith('div', 'rank-track');
      var bar = elWith('div', 'rank-bar');
      bar.style.width = Math.max(0, Math.min(100, r.score)).toFixed(1) + '%';
      bar.style.background = 'linear-gradient(90deg, ' + COUNTRY_COLORS[r.code] + '55, ' + COUNTRY_COLORS[r.code] + ')';
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(elWith('span', 'rank-score', fmtScore(r.score)));
      if (showDelta && baseRanks[r.code]) {
        var diff = baseRanks[r.code] - r.rank;
        var dText = diff > 0 ? '▲ ' + diff + ' dari peringkat default' : diff < 0 ? '▼ ' + Math.abs(diff) + ' dari peringkat default' : 'Sama dengan peringkat default';
        row.appendChild(elWith('span', 'rank-delta ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : ''), dText));
      }
      container.appendChild(row);
    });
  }

  /* ---------------- header / ringkasan ---------------- */

  var weights = defaultWeights();
  var defaultRows = computeScores(weights);
  var defaultRanks = rankMap(defaultRows);

  function renderHero() {
    var facts = el('heroFacts');
    clear(facts);
    var totalPoints = 0;
    Object.keys(SERIES).forEach(function (code) {
      Object.keys(SERIES[code]).forEach(function (cc) { totalPoints += Object.keys(SERIES[code][cc]).length; });
    });
    var items = [
      ['10', 'negara ASEAN'],
      ['8', 'indikator World Bank'],
      ['2010–2025', 'cakupan tren'],
      [integerFmt.format(totalPoints), 'titik data']
    ];
    items.forEach(function (it) {
      var chip = elWith('span', 'fact-chip');
      var strong = elWith('strong', null, it[0]);
      chip.appendChild(strong);
      chip.appendChild(document.createTextNode(' ' + it[1]));
      facts.appendChild(chip);
    });
  }

  function renderKpis() {
    var grid = el('kpiGrid');
    clear(grid);
    var top = defaultRows[0];
    var coverage = 0;
    COUNTRIES.forEach(function (c) { if (LATEST[c.code]) coverage += Object.keys(LATEST[c.code]).length; });
    var cards = [
      { label: 'Peringkat 1 (bobot default)', value: top ? top.name : '—', note: top ? 'Skor ' + fmtScore(top.score) + ' dari 100' : '' },
      { label: 'Negara dianalisis', value: '10', note: 'Seluruh anggota ASEAN' },
      { label: 'Indikator', value: '8', note: 'Lintas 5 pilar' },
      { label: 'Data poin', value: integerFmt.format(coverage), note: 'Nilai terbaru ≤ ' + SCORING_YEAR_MAX + ' dipakai untuk skor' }
    ];
    cards.forEach(function (c) {
      var card = elWith('div', 'kpi-card');
      card.appendChild(elWith('div', 'kpi-label', c.label));
      card.appendChild(elWith('div', 'kpi-value', c.value));
      card.appendChild(elWith('div', 'kpi-note', c.note));
      grid.appendChild(card);
    });
  }

  function renderQuality() {
    var tbody = el('qualityTable').querySelector('tbody');
    clear(tbody);
    defaultRows.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.appendChild(elWith('td', 'country', r.name));
      var tdCount = elWith('td', 'num', String(r.indicatorCount) + ' / ' + INDICATORS.length);
      tr.appendChild(tdCount);
      tr.appendChild(elWith('td', 'num', String(r.usedWeight)));
      var oldest = null;
      INDICATORS.forEach(function (ind) {
        if ((weights[ind.code] || 0) <= 0) return;
        var rec = LATEST[r.code] && LATEST[r.code][ind.code];
        if (rec && rec.year <= SCORING_YEAR_MAX && (oldest === null || rec.year < oldest)) oldest = rec.year;
      });
      tr.appendChild(elWith('td', 'num', oldest === null ? '—' : String(oldest)));
      tr.appendChild(elWith('td', 'num', fmtScore(r.score)));
      tbody.appendChild(tr);
    });
  }

  /* ---------------- simulator ---------------- */

  function buildSliders() {
    var wrap = el('sliders');
    clear(wrap);
    INDICATORS.forEach(function (ind) {
      var row = elWith('div', 'slider-row');
      var head = elWith('div', 'slider-head');
      var label = elWith('label', null, ind.name);
      label.setAttribute('for', 'w-' + ind.code);
      var pillar = elWith('span', 'pillar', ind.pillar);
      label.appendChild(pillar);
      var output = elWith('output', null, String(weights[ind.code]));
      output.setAttribute('for', 'w-' + ind.code);
      output.id = 'out-' + ind.code;
      head.appendChild(label);
      head.appendChild(output);
      row.appendChild(head);
      var input = document.createElement('input');
      input.type = 'range';
      input.id = 'w-' + ind.code;
      input.min = '0';
      input.max = String(MAX_WEIGHT);
      input.step = String(WEIGHT_STEP);
      input.value = String(weights[ind.code]);
      input.setAttribute('aria-label', 'Bobot ' + ind.name);
      input.addEventListener('input', function () {
        weights[ind.code] = Number(input.value);
        output.textContent = input.value;
        updateSimulator();
      });
      row.appendChild(input);
      wrap.appendChild(row);
    });
  }

  function syncSliders() {
    INDICATORS.forEach(function (ind) {
      var input = el('w-' + ind.code);
      var out = el('out-' + ind.code);
      if (input) input.value = String(weights[ind.code]);
      if (out) out.textContent = String(weights[ind.code]);
    });
  }

  function markPreset(id) {
    ['presetDefault', 'presetNoFindex', 'presetFindex40'].forEach(function (pid) {
      var b = el(pid);
      if (b) b.setAttribute('aria-pressed', pid === id ? 'true' : 'false');
    });
  }

  function updateSimulator() {
    var total = 0;
    INDICATORS.forEach(function (ind) { total += weights[ind.code] || 0; });
    el('totalWeight').textContent = String(total);
    var rows = computeScores(weights);
    renderRanking(el('rankingSim'), rows, defaultRanks, true);
    var tbody = el('simTable').querySelector('tbody');
    clear(tbody);
    if (!rows.length) {
      var trEmpty = document.createElement('tr');
      var tdEmpty = elWith('td', 'empty-state', 'Semua bobot 0 — atur minimal satu indikator.');
      tdEmpty.colSpan = 5;
      trEmpty.appendChild(tdEmpty);
      tbody.appendChild(trEmpty);
    } else {
      rows.forEach(function (r) {
        var tr = document.createElement('tr');
        tr.appendChild(elWith('td', 'num', String(r.rank)));
        tr.appendChild(elWith('td', 'country', r.name));
        tr.appendChild(elWith('td', 'num', fmtScore(r.score)));
        var diff = defaultRanks[r.code] ? defaultRanks[r.code] - r.rank : 0;
        var delta = elWith('td', 'num ' + (diff > 0 ? 'delta-up' : diff < 0 ? 'delta-down' : 'delta-flat'),
          diff > 0 ? '▲ ' + diff : diff < 0 ? '▼ ' + Math.abs(diff) : '—');
        tr.appendChild(delta);
        tr.appendChild(elWith('td', 'num', String(r.usedWeight)));
        tbody.appendChild(tr);
      });
    }
    var note = el('simNote');
    if (!rows.length) {
      note.textContent = 'Naikkan minimal satu bobot untuk melihat peringkat.';
    } else {
      var brunei = rows.filter(function (r) { return r.code === 'BRN'; })[0];
      var parts = ['Total bobot ' + total + '. Skor dihitung ulang langsung di browser.'];
      if (brunei && brunei.usedWeight < total) {
        parts.push('Brunei hanya punya ' + brunei.indicatorCount + ' dari ' + INDICATORS.length + ' indikator, jadi diskor dari bobot yang tersedia (' + brunei.usedWeight + ').');
      }
      if (total !== 100) parts.push('Total bobot tidak harus 100 karena skor dibagi total bobot yang tersedia.');
      note.textContent = parts.join(' ');
    }
  }

  function applyPreset(kind) {
    weights = defaultWeights();
    if (kind === 'nofindex') weights['FX.OWN.TOTL.ZS'] = 0;
    if (kind === 'findex40') weights['FX.OWN.TOTL.ZS'] = 40;
    syncSliders();
    markPreset(kind === 'nofindex' ? 'presetNoFindex' : kind === 'findex40' ? 'presetFindex40' : 'presetDefault');
    updateSimulator();
  }

  function resetWeights() {
    weights = defaultWeights();
    syncSliders();
    markPreset('presetDefault');
    updateSimulator();
  }

  /* ---------------- profil negara ---------------- */

  function renderProfile(code) {
    var country = countryByCode(code);
    var ind = indicatorByCode;
    var labelCountry = el('legendCountry');
    if (labelCountry) labelCountry.textContent = country ? country.name : code;

    var chart = el('profileChart');
    clear(chart);
    var tbody = el('profileTable').querySelector('tbody');
    clear(tbody);

    var strongest = null;
    INDICATORS.forEach(function (indicator) {
      var scores = normalizedScores(indicator);
      var mine = scores[code];
      var all = Object.keys(scores).map(function (k) { return scores[k]; });
      var avg = all.length ? all.reduce(function (a, b) { return a + b; }, 0) / all.length : 0;
      var rec = LATEST[code] && LATEST[code][indicator.code];

      var row = elWith('div', 'prof-row');
      var lab = elWith('div', 'prof-label');
      lab.appendChild(elWith('strong', null, indicator.name));
      lab.appendChild(elWith('span', null, mine === undefined ? 'tidak tersedia' : fmtScore(mine * 100)));
      row.appendChild(lab);

      var bars = elWith('div', 'prof-bars');
      [['country', mine, COUNTRY_COLORS[code] || '#60A5FA'], ['avg', avg, 'rgba(161,161,170,0.55)']].forEach(function (spec) {
        var line = elWith('div', 'prof-bar-line');
        var track = elWith('div', 'prof-bar-track');
        var bar = elWith('div', 'prof-bar ' + spec[0]);
        bar.style.width = (spec[1] === undefined ? 0 : Math.max(0, Math.min(1, spec[1])) * 100).toFixed(1) + '%';
        if (spec[0] === 'country') bar.style.background = 'linear-gradient(90deg, ' + spec[2] + '66, ' + spec[2] + ')';
        track.appendChild(bar);
        line.appendChild(track);
        line.appendChild(elWith('span', 'prof-val', spec[1] === undefined ? '—' : fmtScore(spec[1] * 100)));
        bars.appendChild(line);
      });
      row.appendChild(bars);
      chart.appendChild(row);

      var tr = document.createElement('tr');
      tr.appendChild(elWith('td', null, indicator.name));
      tr.appendChild(elWith('td', 'num', fmtValue(indicator, rec ? rec.value : null)));
      tr.appendChild(elWith('td', 'num', rec ? String(rec.year) : '—'));
      tr.appendChild(elWith('td', 'num', mine === undefined ? '—' : fmtScore(mine * 100)));
      tbody.appendChild(tr);

      if (mine !== undefined && (!strongest || mine > strongest.score)) {
        strongest = { name: indicator.name, score: mine };
      }
    });

    var kpiWrap = el('profileKpis');
    clear(kpiWrap);
    var mineRow = defaultRows.filter(function (r) { return r.code === code; })[0];
    var kpis = [
      { label: 'Skor total (bobot default)', value: mineRow ? fmtScore(mineRow.score) : '—', note: 'Dari ' + (mineRow ? mineRow.indicatorCount : 0) + ' indikator tersedia' },
      { label: 'Peringkat (bobot default)', value: mineRow ? '#' + mineRow.rank : '—', note: 'Dari ' + defaultRows.length + ' negara' },
      { label: 'Skor indikator terkuat', value: strongest ? fmtScore(strongest.score * 100) : '—', note: strongest ? strongest.name : 'Tidak ada data' }
    ];
    kpis.forEach(function (k) {
      var card = elWith('div', 'kpi-card');
      card.appendChild(elWith('div', 'kpi-label', k.label));
      card.appendChild(elWith('div', 'kpi-value', k.value));
      card.appendChild(elWith('div', 'kpi-note', k.note));
      kpiWrap.appendChild(card);
    });
  }

  function setupProfile() {
    var select = el('profileCountry');
    COUNTRIES.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.code;
      opt.textContent = c.name;
      select.appendChild(opt);
    });
    select.value = 'IDN';
    select.addEventListener('change', function () { renderProfile(select.value); });
    renderProfile(select.value);
  }

  /* ---------------- peta peluang ---------------- */

  function renderScatter() {
    var host = el('scatterChart');
    clear(host);
    var W = 760, H = 430, M = { top: 24, right: 32, bottom: 56, left: 64 };
    var plotW = W - M.left - M.right;
    var plotH = H - M.top - M.bottom;
    var root = svg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'Diagram sebar pengguna internet versus kepemilikan rekening bank di 9 negara ASEAN, ukuran gelembung menunjukkan populasi'
    });

    function xPos(v) { return M.left + (v / 100) * plotW; }
    function yPos(v) { return M.top + plotH - (v / 100) * plotH; }

    for (var g = 0; g <= 100; g += 20) {
      root.appendChild(svg('line', { x1: M.left, x2: M.left + plotW, y1: yPos(g), y2: yPos(g), class: 'grid-line' }));
      root.appendChild(svg('line', { x1: xPos(g), x2: xPos(g), y1: M.top, y2: M.top + plotH, class: 'grid-line' }));
      svgText(root, M.left - 10, yPos(g) + 4, g + '%', 'tick-label', { 'text-anchor': 'end' });
      svgText(root, xPos(g), M.top + plotH + 20, g + '%', 'tick-label', { 'text-anchor': 'middle' });
    }
    root.appendChild(svg('line', { x1: M.left, x2: M.left + plotW, y1: M.top + plotH, y2: M.top + plotH, class: 'axis-line' }));
    root.appendChild(svg('line', { x1: M.left, x2: M.left, y1: M.top, y2: M.top + plotH, class: 'axis-line' }));
    svgText(root, M.left + plotW / 2, H - 14, 'Pengguna internet (% populasi, terbaru ≤ ' + SCORING_YEAR_MAX + ')', 'tick-label', { 'text-anchor': 'middle' });
    var yTitle = svgText(root, 16, M.top + plotH / 2, 'Kepemilikan rekening (% dewasa 15+)', 'tick-label', { 'text-anchor': 'middle', transform: 'rotate(-90 16 ' + (M.top + plotH / 2) + ')' });

    var points = [];
    COUNTRIES.forEach(function (c) {
      var net = LATEST[c.code] && LATEST[c.code]['IT.NET.USER.ZS'];
      var fin = LATEST[c.code] && LATEST[c.code]['FX.OWN.TOTL.ZS'];
      var pop = LATEST[c.code] && LATEST[c.code]['SP.POP.TOTL'];
      if (!net || !fin) return;
      points.push({ code: c.code, name: c.name, x: net.value, y: fin.value, pop: pop ? pop.value : 1, netYear: net.year, finYear: fin.year });
    });

    var maxPop = points.reduce(function (m, p) { return Math.max(m, p.pop); }, 1);
    function radius(pop) { return 6 + 30 * Math.sqrt(pop / maxPop); }

    // Larger bubbles first so smaller ones stay visible on top.
    points.slice().sort(function (a, b) { return b.pop - a.pop; }).forEach(function (p) {
      var cx = xPos(p.x), cy = yPos(p.y), r = radius(p.pop);
      var color = COUNTRY_COLORS[p.code] || '#60A5FA';
      var group = svg('g');
      var circle = svg('circle', { cx: cx, cy: cy, r: r, fill: color, 'fill-opacity': '0.20', stroke: color, 'stroke-width': '1.6' });
      var title = svg('title');
      title.textContent = p.name + ': internet ' + fmtScore(p.x) + '% (' + p.netYear + '), rekening ' + fmtScore(p.y) + '% (' + p.finYear + '), populasi ' + integerFmt.format(p.pop);
      circle.appendChild(title);
      group.appendChild(circle);
      var pos = SCATTER_LABEL_POS[p.code] || { dx: r + 4, dy: 4, anchor: 'start' };
      var label = svgText(group, cx + pos.dx, cy + pos.dy, p.code, 'point-label', { 'text-anchor': pos.anchor });
      root.appendChild(group);
    });
    host.appendChild(root);

    var notes = el('scatterNotes');
    clear(notes);
    var missing = COUNTRIES.filter(function (c) {
      return !(LATEST[c.code] && LATEST[c.code]['FX.OWN.TOTL.ZS']) || !(LATEST[c.code] && LATEST[c.code]['IT.NET.USER.ZS']);
    }).map(function (c) { return c.name; });
    var chips = [];
    if (missing.length) chips.push(['Tidak digambar', missing.join(', ') + ' — data Findex tidak tersedia']);
    var myanmar = LATEST['MMR'] && LATEST['MMR']['IT.NET.USER.ZS'];
    if (myanmar && myanmar.year < SCORING_YEAR_MAX) chips.push(['Myanmar', 'pengguna internet memakai data ' + myanmar.year]);
    chips.push(['Ukuran gelembung', 'populasi terbaru ≤ ' + SCORING_YEAR_MAX]);
    chips.forEach(function (c) {
      var chip = elWith('span', 'note-chip');
      chip.appendChild(elWith('strong', null, c[0]));
      chip.appendChild(document.createTextNode(' ' + c[1]));
      notes.appendChild(chip);
    });
  }

  function renderFindexList() {
    var host = el('findexList');
    clear(host);
    var rows = COUNTRIES.map(function (c) {
      var rec = LATEST[c.code] && LATEST[c.code]['FX.OWN.TOTL.ZS'];
      return { name: c.name, value: rec ? rec.value : null, year: rec ? rec.year : null };
    }).sort(function (a, b) {
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });
    rows.forEach(function (r) {
      var row = elWith('div', 'findex-item');
      row.appendChild(elWith('span', null, r.name));
      row.appendChild(elWith('span', null, r.value === null ? 'tidak tersedia' : fmtScore(r.value) + '% (' + r.year + ')'));
      host.appendChild(row);
    });
  }

  /* ---------------- tren ---------------- */

  var trendSelection = { IDN: true, MYS: true, SGP: true };
  var trendCode = 'NY.GDP.PCAP.CD';

  function drawTrend() {
    var host = el('trendChart');
    clear(host);
    var ind = indicatorByCode(trendCode);
    var active = COUNTRIES.filter(function (c) { return trendSelection[c.code]; });
    var W = 760, H = 420, M = { top: 22, right: 28, bottom: 48, left: 72 };
    var plotW = W - M.left - M.right;
    var plotH = H - M.top - M.bottom;
    var root = svg('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'Grafik tren ' + ind.name + ' 2010 sampai 2025 untuk negara terpilih'
    });

    var minV = Infinity, maxV = -Infinity;
    active.forEach(function (c) {
      var ser = SERIES[ind.code] && SERIES[ind.code][c.code];
      if (!ser) return;
      YEARS.forEach(function (y) {
        var v = ser[String(y)];
        if (v !== undefined) { if (v < minV) minV = v; if (v > maxV) maxV = v; }
      });
    });

    if (!isFinite(minV)) {
      host.appendChild(elWith('p', 'empty-state', 'Pilih minimal satu negara untuk melihat tren.'));
      return;
    }
    if (minV === maxV) { minV -= 1; maxV += 1; }
    var pad = (maxV - minV) * 0.08;
    minV -= pad; maxV += pad;

    var x0 = YEARS[0], x1 = YEARS[YEARS.length - 1];
    function xPos(year) { return M.left + ((year - x0) / (x1 - x0)) * plotW; }
    function yPos(v) { return M.top + plotH - ((v - minV) / (maxV - minV)) * plotH; }

    for (var i = 0; i <= 5; i++) {
      var val = minV + (maxV - minV) * i / 5;
      root.appendChild(svg('line', { x1: M.left, x2: M.left + plotW, y1: yPos(val), y2: yPos(val), class: 'grid-line' }));
      svgText(root, M.left - 10, yPos(val) + 4, fmtYearTick(val), 'tick-label', { 'text-anchor': 'end' });
    }
    for (var year = x0; year <= x1; year += 2) {
      root.appendChild(svg('line', { x1: xPos(year), x2: xPos(year), y1: M.top, y2: M.top + plotH, class: 'grid-line' }));
      svgText(root, xPos(year), M.top + plotH + 20, String(year), 'tick-label', { 'text-anchor': 'middle' });
    }
    root.appendChild(svg('line', { x1: M.left, x2: M.left + plotW, y1: M.top + plotH, y2: M.top + plotH, class: 'axis-line' }));
    root.appendChild(svg('line', { x1: M.left, x2: M.left, y1: M.top, y2: M.top + plotH, class: 'axis-line' }));

    active.forEach(function (c) {
      var ser = SERIES[ind.code] && SERIES[ind.code][c.code];
      if (!ser) return;
      var color = COUNTRY_COLORS[c.code] || '#60A5FA';
      var path = '';
      var penDown = false;
      for (var y = x0; y <= x1; y++) {
        var v = ser[String(y)];
        if (v === undefined) { penDown = false; continue; }
        var px = xPos(y), py = yPos(v);
        path += (penDown ? ' L ' : ' M ') + px.toFixed(1) + ' ' + py.toFixed(1);
        penDown = true;
      }
      if (path) root.appendChild(svg('path', { d: path.trim(), class: 'trend-line', stroke: color }));
      for (var yy = x0; yy <= x1; yy++) {
        var vv = ser[String(yy)];
        if (vv === undefined) continue;
        var dot = svg('circle', { cx: xPos(yy), cy: yPos(vv), r: 3.4, fill: color, class: 'point-dot' });
        var tip = svg('title');
        tip.textContent = c.name + ' ' + yy + ': ' + fmtValue(ind, vv);
        dot.appendChild(tip);
        root.appendChild(dot);
      }
    });
    host.appendChild(root);
  }

  function setupTrend() {
    var select = el('trendIndicator');
    INDICATORS.forEach(function (ind) {
      var opt = document.createElement('option');
      opt.value = ind.code;
      opt.textContent = ind.name + ' (' + ind.unit + ')';
      select.appendChild(opt);
    });
    select.value = trendCode;
    select.addEventListener('change', function () {
      trendCode = select.value;
      drawTrend();
    });

    var chips = el('trendCountries');
    COUNTRIES.forEach(function (c) {
      var btn = elWith('button', 'chip');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', trendSelection[c.code] ? 'true' : 'false');
      var dot = elWith('span', 'chip-dot');
      dot.style.background = COUNTRY_COLORS[c.code];
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(c.name));
      btn.addEventListener('click', function () {
        trendSelection[c.code] = !trendSelection[c.code];
        btn.setAttribute('aria-pressed', trendSelection[c.code] ? 'true' : 'false');
        drawTrend();
      });
      chips.appendChild(btn);
    });
    drawTrend();
  }

  /* ---------------- metodologi ---------------- */

  function renderMethodology() {
    var tbody = el('weightTable').querySelector('tbody');
    clear(tbody);
    INDICATORS.forEach(function (ind) {
      var tr = document.createElement('tr');
      tr.appendChild(elWith('td', 'country', ind.name));
      tr.appendChild(elWith('td', null, ind.pillar));
      tr.appendChild(elWith('td', 'num', String(ind.weight)));
      var tf = ind.invert ? 'min-max, dibalik' : ind.log ? 'log + min-max' : 'min-max';
      tr.appendChild(elWith('td', null, tf));
      tbody.appendChild(tr);
    });

    var total = 0;
    INDICATORS.forEach(function (ind) {
      Object.keys(SERIES[ind.code] || {}).forEach(function (cc) {
        total += Object.keys(SERIES[ind.code][cc]).length;
      });
    });
    el('dataCoverage').textContent = integerFmt.format(total) + ' titik data tersedia dari 8 indikator × 10 negara × 16 tahun (2010–2025), diambil ' + DATA.meta.fetched + ' via World Bank Open Data API.';
  }

  /* ---------------- tabs ---------------- */

  function setupTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
    function activate(tab) {
      tabs.forEach(function (t) {
        var selected = t === tab;
        t.setAttribute('aria-selected', selected ? 'true' : 'false');
        t.tabIndex = selected ? 0 : -1;
        var panel = el(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !selected;
      });
    }
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { activate(tab); });
      tab.addEventListener('keydown', function (e) {
        var idx = tabs.indexOf(tab);
        var next = null;
        if (e.key === 'ArrowRight') next = tabs[(idx + 1) % tabs.length];
        else if (e.key === 'ArrowLeft') next = tabs[(idx - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') next = tabs[0];
        else if (e.key === 'End') next = tabs[tabs.length - 1];
        if (next) { e.preventDefault(); next.focus(); activate(next); }
      });
    });
  }

  /* ---------------- init ---------------- */

  renderHero();
  renderKpis();
  renderQuality();
  renderRanking(el('rankingDefault'), defaultRows, null, false);
  buildSliders();
  markPreset('presetDefault');
  updateSimulator();
  setupProfile();
  renderScatter();
  renderFindexList();
  setupTrend();
  renderMethodology();
  setupTabs();

  el('presetDefault').addEventListener('click', function () { applyPreset('default'); });
  el('presetNoFindex').addEventListener('click', function () { applyPreset('nofindex'); });
  el('presetFindex40').addEventListener('click', function () { applyPreset('findex40'); });
  el('resetWeights').addEventListener('click', resetWeights);
})();
