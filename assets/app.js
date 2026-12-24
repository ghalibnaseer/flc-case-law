/* FLC & Associates LLP: Case Law Database (static, no dependencies) */
(function () {
  'use strict';

  var PAGE = 40;
  var state = { q: '', subject: '', topic: '', side: '', prov: '', status: '', court: '', outcome: '', from: '', to: '', sort: 'rel', cite: '', id: '', saved: '' };
  var current = state;
  var RESET = { q: '', subject: '', topic: '', side: '', prov: '', status: '', court: '', outcome: '', from: '', to: '', sort: 'rel', saved: '' };
  var SAVE_KEY = 'flc-saved-entries', saved = loadSaved();
  function loadSaved() { try { var a = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function storeSaved() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch (e) {} }
  var DB = [], shown = PAGE, byCite = {};
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function compact(s) { return String(s).toLowerCase().replace(/[\s.,:;()\-\/]/g, ''); }
  function uniq(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); }

  /* ---------- load ---------- */
  fetch('data/cases.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function () {
      $('cards').innerHTML = '';
      $('status').innerHTML = '<div class="empty">The database could not be loaded. Please refresh the page.</div>';
      $('dbMeta').textContent = '';
    });

  function init(data) {
    DB = data.records.map(function (r, i) {
      r._i = i;
      var cites = r.citations.concat(r.relied, r.contrary);
      r._hay = [r.heading, r.text, r.topic, r.subject, r.title, r.court, r.outcome, (r.judges || []).join(' '), r.argued || '', r.assisted || '',
        (r.provisions || []).join(' '), cites.join(' ')].join(' ').toLowerCase();
      r._compact = compact(r._hay);
      r.citations.forEach(function (c) { (byCite[c] = byCite[c] || { main: [], rel: [], con: [] }).main.push(r); });
      r.relied.forEach(function (c) { (byCite[c] = byCite[c] || { main: [], rel: [], con: [] }).rel.push(r); });
      r.contrary.forEach(function (c) { (byCite[c] = byCite[c] || { main: [], rel: [], con: [] }).con.push(r); });
      return r;
    });
    var d = data.generated ? new Date(data.generated) : null;
    $('dbMeta').textContent = DB.length + ' entries' + (d ? ' · updated ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
    $('yr').textContent = new Date().getFullYear();
    buildFilters();
    readHash();
    bind();
    render();
  }

  /* ---------- filters ---------- */
  function counts(key) {
    var m = {};
    DB.forEach(function (r) { var v = r[key]; if (v) m[v] = (m[v] || 0) + 1; });
    return m;
  }
  function fillSelect(el, label, values) {
    el.innerHTML = '<option value="">' + esc(label) + '</option>' + values.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
  }
  function buildFilters() {
    var subj = counts('subject'), order = [];
    DB.forEach(function (r) { if (order.indexOf(r.subject) < 0) order.push(r.subject); });
    $('subjectList').innerHTML = '<li><button type="button" data-subject="" class="on"><span>All subjects</span><span class="n">' + DB.length + '</span></button></li>' +
      order.map(function (s) {
        return '<li><button type="button" data-subject="' + esc(s) + '"><span>' + esc(s) + '</span><span class="n">' + subj[s] + '</span></button></li>';
      }).join('');
    var courts = counts('court');
    fillSelect($('fCourt'), 'All courts', Object.keys(courts).sort(function (a, b) { return courts[b] - courts[a]; }));
    var outs = counts('outcome');
    fillSelect($('fOutcome'), 'Any outcome', Object.keys(outs).sort());
    var years = uniq(DB.map(function (r) { return r.year; })).sort();
    fillSelect($('fFrom'), 'Any', years.map(String));
    fillSelect($('fTo'), 'Any', years.slice().reverse().map(String));
    var pm = {};
    DB.forEach(function (r) { (r.provisions || []).forEach(function (p) { pm[p] = (pm[p] || 0) + 1; }); });
    var provs = Object.keys(pm).sort(function (a, b) { return pm[b] - pm[a] || a.localeCompare(b, 'en', { numeric: true }); });
    $('fProv').innerHTML = '<option value="">Any provision</option>' + provs.map(function (p) {
      return '<option value="' + esc(p) + '">' + esc(p) + ' (' + pm[p] + ')</option>';
    }).join('');
  }
  function buildTopics() {
    var g = $('topicGroup');
    if (!state.subject) { g.hidden = true; return; }
    var m = {}, order = [];
    DB.forEach(function (r) {
      if (r.subject !== state.subject) return;
      var t = r.topic || 'General';
      if (!m[t]) { m[t] = 0; order.push(t); }
      m[t]++;
    });
    if (order.length < 2) { g.hidden = true; return; }
    g.hidden = false;
    $('fTopic').innerHTML = '<option value="">All topics (' + order.reduce(function (a, t) { return a + m[t]; }, 0) + ')</option>' +
      order.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + ' (' + m[t] + ')</option>'; }).join('');
    $('fTopic').value = state.topic;
  }

  /* ---------- search ---------- */
  /* Words people type around a section number or a case name, which the entries often leave out. */
  var FILLER = {};
  'section sections sec sec. s s. ss ss. u/s article articles art art. arts of the a an and & under read with in on v v. vs vs. versus'
    .split(' ').forEach(function (w) { FILLER[w] = 1; });
  /* Abbreviations and the full names they stand for: either form finds both. */
  var SYNONYMS = [
    ['ppc', 'pakistan penal code', 'penal code'], ['crpc', 'cr.p.c', 'code of criminal procedure', 'criminal procedure code', 'criminal procedure'],
    ['cpc', 'c.p.c', 'code of civil procedure', 'civil procedure code', 'civil procedure'],
    ['qso', 'qanun-e-shahadat order', 'qanun-e-shahadat', 'qanun e shahadat'], ['cnsa', 'narcotic substances'], ['peca', 'electronic crimes'],
    ['mflo', 'muslim family laws'], ['fir', 'f.i.r', 'first information report'],
    ['lhc', 'lahore high court'], ['ihc', 'islamabad high court'], ['shc', 'sindh high court'],
    ['phc', 'peshawar high court'], ['bhc', 'balochistan high court'], ['fcc', 'federal constitutional court'],
    ['dna', 'd.n.a'], ['atc', 'anti-terrorism court'], ['ata', 'anti-terrorism act'],
    /* Names and legal words that are spelt in more than one way: any form finds them all. */
    ['muhammad', 'mohammad', 'mohammed', 'muhammed', 'mohamed', 'mohd'], ['ahmad', 'ahmed'], ['hussain', 'husain', 'hussein'],
    ['shakeel', 'shakil'], ['rehman', 'rahman'], ['sheikh', 'shaikh'], ['iqbal', 'eqbal'], ['saeed', 'saeid'],
    ['chaudhry', 'chaudhary', 'choudhry', 'choudhary', 'chaudhri'], ['bashir', 'basheer'], ['nazir', 'nazeer'],
    ['qatl', 'qatal'], ['mehr', 'mahr'], ['khula', 'khulla'], ['talaq', 'talak'], ['wakf', 'waqf'], ['hiba', 'hibba'],
    ['judgment', 'judgement'], ['defence', 'defense'], ['licence', 'license'], ['honour', 'honor'],
    ['offence', 'offense'], ['baluchistan', 'balochistan']
  ];
  var SYN = {}, PHRASES = [];
  SYNONYMS.forEach(function (g) {
    g.forEach(function (w) { SYN[w] = g; if (/\s/.test(w)) PHRASES.push([w, g[0]]); });
  });
  PHRASES.sort(function (a, b) { return b[0].length - a[0].length; });

  function terms(q) {
    var out = [], re = /"([^"]+)"|(\S+)/g, m, all = [];
    if (q.indexOf('"') < 0) {   // a full name typed in words counts as its abbreviation
      q = q.toLowerCase();
      PHRASES.forEach(function (p) { q = q.split(p[0]).join(p[1]); });
    }
    while ((m = re.exec(q))) {
      var t = (m[1] || m[2]).toLowerCase();
      if (!t) continue;
      all.push(t);
      if (m[1] || !FILLER[t]) out.push(t);
    }
    return out.length ? out : all;   // a search made only of filler words is searched as typed
  }
  function hasTerm(r, t) {
    var alts = SYN[t] || [t];
    for (var i = 0; i < alts.length; i++) {
      if (r._hay.indexOf(alts[i]) >= 0 || r._compact.indexOf(compact(alts[i])) >= 0) return true;
    }
    return false;
  }
  /* ---------- spelling ---------- */
  /* A typed word that no entry contains is replaced by the closest word that entries do use. */
  var VOCAB = null, WORDS = [], FIXES = {}, HYPHEN = {};
  function buildVocab() {
    VOCAB = Object.create(null);
    var plain = Object.create(null);   // entries that write the word without a hyphen
    DB.forEach(function (r) {
      var seen = Object.create(null);
      (r._hay.match(/[a-z]{3,}/g) || []).forEach(function (w) { if (!seen[w]) { seen[w] = 1; VOCAB[w] = (VOCAB[w] || 0) + 1; plain[w] = (plain[w] || 0) + 1; } });
      (r._hay.match(/[a-z]+(?:-[a-z]+)+/g) || []).forEach(function (h) {   // "pre-emption" is also known as "preemption"
        var w = h.replace(/-/g, '');
        if (!seen[w]) { seen[w] = 1; VOCAB[w] = (VOCAB[w] || 0) + 1; plain[w] = plain[w] || 0; HYPHEN[w] = h; } else if (!HYPHEN[w]) HYPHEN[w] = h;
      });
    });
    Object.keys(HYPHEN).forEach(function (w) { if (plain[w] * 2 > VOCAB[w]) delete HYPHEN[w]; });
    WORDS = Object.keys(VOCAB).sort();
  }
  function isWordStart(t) {   // true while a real word is still being typed
    var lo = 0, hi = WORDS.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (WORDS[mid] < t) lo = mid + 1; else hi = mid; }
    return lo < WORDS.length && WORDS[lo].indexOf(t) === 0;
  }
  function vowel(c) { return 'aeiouy'.indexOf(c) >= 0; }
  /* Edit distance in which the usual slips (swapped letters, wrong vowel, doubled letter) cost less. */
  function distance(a, b, max) {
    var n = a.length, m = b.length, pp = [], p = [], c, i, j;
    for (j = 0; j <= m; j++) p[j] = j;
    for (i = 1; i <= n; i++) {
      c = [i]; var best = i;
      for (j = 1; j <= m; j++) {
        var x = a[i - 1], y = b[j - 1];
        var sub = x === y ? 0 : (vowel(x) && vowel(y) ? 0.7 : 1);
        var del = x === a[i - 2] ? 0.5 : 1, ins = y === b[j - 2] ? 0.5 : 1;
        var v = Math.min(p[j - 1] + sub, p[j] + del, c[j - 1] + ins);
        if (i > 1 && j > 1 && x === b[j - 2] && a[i - 2] === y && x !== y) v = Math.min(v, pp[j - 2] + 0.7);
        c[j] = v; if (v < best) best = v;
      }
      if (best > max + 1) return 99;
      pp = p; p = c;
    }
    return p[m];
  }
  function nearest(t) {
    if (t in FIXES) return FIXES[t];
    var max = t.length < 6 ? 1 : t.length < 9 ? 1.7 : 2.4, best = '', bs = 1e9;
    WORDS.forEach(function (w) {
      if (Math.abs(w.length - t.length) > 2 || VOCAB[w] < 2) return;
      var d = distance(t, w, max);
      if (d > max) return;
      var s = d + (w[0] === t[0] ? 0 : 0.6) - Math.min(0.6, Math.log(VOCAB[w]) / 12);
      if (s < bs) { bs = s; best = w; }
    });
    return (FIXES[t] = best);
  }
  function correct(q, ts) {
    var fixes = [], out = ts.map(function (t) {
      if (!/^[a-z]{4,}$/.test(t) || SYN[t] || q.indexOf('"' + t + '"') >= 0) return t;
      if (!VOCAB) buildVocab();
      if (isWordStart(t)) return t;
      if (t.length > 6 && DB.some(function (r) { return hasTerm(r, t); })) return t;   // two words typed as one
      var w = nearest(t);
      if (!w) return t;
      w = HYPHEN[w] || w;
      fixes.push([t, w]);
      return w;
    });
    return { ts: out, fixes: fixes };
  }

  function matches(r, ts) {
    for (var i = 0; i < ts.length; i++) if (!hasTerm(r, ts[i])) return false;
    return true;
  }
  function score(r, ts, qc) {
    var s = 0, cites = compact(r.citations.join(' '));
    if (qc.length > 5 && cites.indexOf(qc) >= 0) s += 50;
    var title = (r.title || '').toLowerCase(), heading = (r.heading || '').toLowerCase(), topic = (r.topic || '').toLowerCase(), text = r.text.toLowerCase();
    ts.forEach(function (t) {
      // the word as typed counts fully; another spelling or form of it counts a little less
      var has = function (field, pts) {
        if (field.indexOf(t) >= 0) return pts;
        return SYN[t] && SYN[t].some(function (w) { return field.indexOf(w) >= 0; }) ? pts * 0.8 : 0;
      };
      if (cites.indexOf(compact(t)) >= 0) s += 6;
      s += has(title, 4) + has(heading, 4) + has(topic, 3) + has(text, 1);
    });
    return s;
  }

  function filtered(st) {
    var state = st || current;
    var fixed = correct(state.q.toLowerCase(), terms(state.q)), ts = fixed.ts, qc = compact(state.q);
    var list = DB.filter(function (r) {
      if (state.id) return r.id === state.id;
      if (state.cite) return r.citations.indexOf(state.cite) >= 0 || r.relied.indexOf(state.cite) >= 0 || r.contrary.indexOf(state.cite) >= 0;
      if (state.subject && r.subject !== state.subject) return false;
      if (state.topic && (r.topic || 'General') !== state.topic) return false;
      if (state.saved && saved.indexOf(r.id) < 0) return false;
      if (state.side && r.side !== state.side) return false;
      if (state.prov && (r.provisions || []).indexOf(state.prov) < 0) return false;
      if (state.status && r.status !== state.status) return false;
      if (state.court && r.court !== state.court) return false;
      if (state.outcome && r.outcome !== state.outcome) return false;
      if (state.from && (!r.year || r.year < +state.from)) return false;
      if (state.to && (!r.year || r.year > +state.to)) return false;
      if (ts.length && !matches(r, ts)) return false;
      return true;
    });
    if (state.sort === 'new' || state.sort === 'old') {
      var dir = state.sort === 'new' ? -1 : 1;
      list.sort(function (a, b) { return ((a.year || 0) - (b.year || 0)) * dir || a._i - b._i; });
    } else if (ts.length && !st) {
      list.forEach(function (r) { r._s = score(r, ts, qc); });
      list.sort(function (a, b) { return b._s - a._s || a._i - b._i; });
    }
    return { list: list, ts: ts, fixes: fixed.fixes };
  }

  /* ---------- render ---------- */
  function hl(text, ts) {
    var h = esc(text);
    if (!ts.length) return h;
    var words = [];
    ts.forEach(function (t) { (SYN[t] || [t]).forEach(function (w) { if (words.indexOf(w) < 0) words.push(w); }); });
    var quote = function (x) { return esc(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
    words.sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
      if (t.length < 2) return;
      var src = quote(t), c = compact(t);
      if (/\d/.test(t) && c.length > 1 && c.length <= 24) src = c.split('').map(quote).join('[\\s.,:;()\\-\\/]*');
      var re = new RegExp('(' + src + ')(?![^<]*>)', 'gi');
      h = h.replace(re, '<mark>$1</mark>');
    });
    return h;
  }

  function render() {
    syncControls();
    var res = filtered(), list = res.list, ts = res.ts;
    renderStatus(list.length);
    renderSpelling(res.fixes, list.length);
    renderCitePanel();
    renderListPanel(list);
    $('filtersDone').textContent = 'Show ' + list.length + (list.length === 1 ? ' entry' : ' entries');
    $('listCount').textContent = saved.length;
    $('listBtn').setAttribute('aria-pressed', state.saved ? 'true' : 'false');
    var ol = $('cards');
    ol.innerHTML = '';
    if (!list.length) {
      ol.innerHTML = state.saved && !saved.length
        ? '<li class="empty">Your list is empty. Press Save on an entry to add it here.</li>'
        : noResults(ts);
      $('moreWrap').hidden = true;
      return;
    }
    var tpl = $('cardTpl');
    list.slice(0, shown).forEach(function (r) { ol.appendChild(card(r, ts, tpl)); });
    $('moreWrap').hidden = list.length <= shown;
    $('moreBtn').textContent = 'Show more entries (' + (list.length - shown) + ' remaining)';
  }

  var FILTER_KEYS = ['subject', 'topic', 'side', 'prov', 'status', 'court', 'outcome', 'from', 'to', 'saved'];
  function withState(changes) {
    var c = {}; Object.keys(state).forEach(function (k) { c[k] = state[k]; });
    Object.keys(changes).forEach(function (k) { c[k] = changes[k]; });
    return c;
  }
  function renderSpelling(fixes, n) {
    var el = $('spelling');
    el.hidden = !fixes.length || !n;
    if (el.hidden) { el.innerHTML = ''; return; }
    var exact = state.q;
    fixes.forEach(function (f) { exact = exact.replace(new RegExp('(^|\\s)' + f[0] + '(?=\\s|$)', 'gi'), '$1"' + f[0] + '"'); });
    el.innerHTML = 'Showing results for ' + fixes.map(function (f) { return '<strong>' + esc(f[1]) + '</strong>'; }).join(' and ') +
      '. <button type="button" class="try-exact" data-try="' + esc(JSON.stringify({ q: exact })) + '">Search for ' +
      fixes.map(function (f) { return '“' + esc(f[0]) + '”'; }).join(' and ') + ' as typed</button>';
  }
  function noResults(ts) {
    var tries = [];
    var offer = function (label, changes) {
      var n = filtered(withState(changes)).list.length;
      if (n) tries.push('<button type="button" class="try" data-try="' + esc(JSON.stringify(changes)) + '">' + label + ' <span>' + n + (n === 1 ? ' entry' : ' entries') + '</span></button>');
    };
    if (!state.id && !state.cite) {
      var filtersOn = FILTER_KEYS.some(function (k) { return state[k]; });
      if (filtersOn && state.q) {
        var clear = {}; FILTER_KEYS.forEach(function (k) { clear[k] = ''; });
        offer('Search the whole database for “' + esc(state.q) + '”', clear);
      }
      if (ts.length > 1) {
        ts.forEach(function (t) {
          if (tries.length >= 4) return;
          var rest = ts.filter(function (x) { return x !== t; }).map(function (x) { return /\s/.test(x) ? '"' + x + '"' : x; }).join(' ');
          offer('Without “' + esc(t) + '”', { q: rest });
        });
      }
      if (filtersOn && !state.q) offer('Clear the filters', (function () { var c = {}; FILTER_KEYS.forEach(function (k) { c[k] = ''; }); return c; })());
    }
    return '<li class="empty"><p class="empty-h">No entries match' + (state.q ? ' “' + esc(state.q) + '”' : '') + '.</p>' +
      (tries.length ? '<p>Closest searches that do have results:</p><div class="tries">' + tries.join('') + '</div>'
        : '<p>Try fewer or different words, a citation such as 2026 SCMR 115, or a section number such as 489-F.</p>') + '</li>';
  }

  function card(r, ts, tpl) {
    var li = tpl.content.firstElementChild.cloneNode(true);
    li.id = r.id;
    if (r.heading) { var hd = li.querySelector('.heading'); hd.innerHTML = hl(r.heading, ts); hd.hidden = false; li.classList.add('has-heading'); }
    var c = li.querySelector('.cites');
    c.innerHTML = r.citations.length
      ? r.citations.map(function (k) { return '<span class="c" data-cite="' + esc(k) + '" title="Show all entries referring to ' + esc(k) + '">' + hl(k, ts) + '</span>'; }).join('<span class="sep">|</span>')
      : '<span class="nocite">' + (r.relied.length ? 'See authorities below' : 'No reported citation') + '</span>';
    var b = [];
    if (r.side === 'Accused') b.push('<span class="badge b-acc">Accused side</span>');
    if (r.side === 'Complainant') b.push('<span class="badge b-com">Complainant side</span>');
    if (r.outcome) b.push('<span class="badge b-out">' + esc(r.outcome) + '</span>');
    if (r.status === 'Verified') b.push('<span class="badge b-ok" title="Citation checked against the report">Verified</span>');
    if (r.status === 'Unverified') b.push('<span class="badge b-unv" title="Not yet checked against the report">Unverified</span>');
    if (r.status === 'Needs correction') b.push('<span class="badge b-rev" title="This entry is being checked by the firm">Under review</span>');
    li.querySelector('.badges').innerHTML = b.join('');
    var meta = [];
    if (r.title) meta.push('<span class="title">' + hl(r.title, ts) + '</span>');
    if (r.court) meta.push(esc(r.court));
    if (r.judges && r.judges.length) meta.push(esc(r.judges.join(', ')));
    li.querySelector('.meta').innerHTML = meta.join(' · ');
    li.querySelector('.crumb').innerHTML = '<button type="button" data-subject="' + esc(r.subject) + '">' + esc(r.subject) + '</button>' +
      (r.topic ? ' › <button type="button" data-subject="' + esc(r.subject) + '" data-topic="' + esc(r.topic) + '">' + esc(r.topic) + '</button>' : '');
    var body = li.querySelector('.body');
    body.innerHTML = hl(r.text, ts);
    var lines = r.text.split('\n').length;
    if (r.text.length > 520 || lines > 6) {
      body.classList.add('clamp');
      var ex = li.querySelector('.expand');
      ex.hidden = false;
      ex.addEventListener('click', function () {
        var open = body.classList.toggle('clamp');
        ex.textContent = open ? 'Show full entry' : 'Show less';
      });
    }
    var refs = [];
    if (r.argued) refs.push('<div class="refrow counsel"><span class="lbl">Argued by</span><span class="who">' + hl(r.argued, ts) + '</span></div>');
    if (r.assisted) refs.push('<div class="refrow counsel"><span class="lbl">Assisted by</span><span class="who">' + hl(r.assisted, ts) + '</span></div>');
    if (r.relied.length) refs.push(refRow('Relied upon', r.relied, ''));
    if (r.contrary.length) refs.push(refRow('Contrary', r.contrary, 'contra'));
    var others = 0;
    r.citations.forEach(function (k) {
      var x = byCite[k]; if (!x) return;
      others += uniq(x.main.concat(x.rel, x.con)).filter(function (y) { return y !== r; }).length;
    });
    if (others) refs.push('<div class="refrow"><span class="lbl">Also cited in</span><button type="button" class="ref" data-cite="' + esc(r.citations[0]) + '">' + others + ' other entr' + (others === 1 ? 'y' : 'ies') + '</button></div>');
    li.querySelector('.refs').innerHTML = refs.join('');
    li.querySelector('.copy').addEventListener('click', function () { copy(citeText(r)); });
    var sv = li.querySelector('.save');
    var paint = function () { var on = saved.indexOf(r.id) >= 0; sv.textContent = on ? 'Saved' : 'Save'; sv.classList.toggle('on', on); sv.setAttribute('aria-pressed', on ? 'true' : 'false'); };
    paint();
    sv.addEventListener('click', function () {
      var i = saved.indexOf(r.id);
      if (i >= 0) saved.splice(i, 1); else saved.push(r.id);
      storeSaved();
      if (state.saved) render(); else { paint(); $('listCount').textContent = saved.length; }
    });
    var a = li.querySelector('.link');
    a.href = '#id=' + encodeURIComponent(r.id);
    li.querySelector('.id').textContent = r.id;
    return li;
  }
  function refRow(label, keys, cls) {
    return '<div class="refrow"><span class="lbl">' + label + '</span>' + keys.map(function (k) {
      return '<button type="button" class="ref ' + cls + '" data-cite="' + esc(k) + '">' + esc(k) + '</button>';
    }).join('') + '</div>';
  }
  function citeText(r) {
    var c = r.citations.join('; ');
    var t = (r.title || '').replace(/\s+Vs\.?\s+/i, ' v. ').replace(/\s+vs\.?\s+/i, ' v. ');
    return t ? t + (c ? ' (' + c + ')' : '') : c || r.id;
  }
  function copy(text) {
    var done = function () { toast('Copied: ' + text); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast(text); }
      document.body.removeChild(ta);
    }
  }
  var toastT;
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg.length > 110 ? msg.slice(0, 107) + '…' : msg;
    clearTimeout(toastT); toastT = setTimeout(function () { t.remove(); }, 2200);
  }

  function renderStatus(n) {
    var p = [];
    var pill = function (label, key) { return '<span class="pill">' + esc(label) + '<button type="button" data-clear="' + key + '" aria-label="Remove filter">&times;</button></span>'; };
    if (state.id) p.push(pill('Entry ' + state.id, 'id'));
    if (state.cite) p.push(pill('Citation: ' + state.cite, 'cite'));
    if (state.id || state.cite) { $('status').innerHTML = '<span><strong>' + n + '</strong> of ' + DB.length + ' entries</span>' + p.join(''); return; }
    if (state.saved) p.push(pill('My list', 'saved'));
    if (state.q) p.push(pill('“' + state.q.replace(/^"|"$/g, '') + '”', 'q'));
    if (state.subject) p.push(pill(state.subject, 'subject'));
    if (state.topic) p.push(pill(state.topic, 'topic'));
    if (state.side) p.push(pill(state.side + ' side', 'side'));
    if (state.prov) p.push(pill(state.prov, 'prov'));
    if (state.status) p.push(pill(state.status === 'Needs correction' ? 'Under review' : state.status, 'status'));
    if (state.court) p.push(pill(state.court, 'court'));
    if (state.outcome) p.push(pill(state.outcome, 'outcome'));
    if (state.from || state.to) p.push(pill((state.from || '…') + '–' + (state.to || '…'), 'years'));
    $('status').innerHTML = '<span><strong>' + n + '</strong> of ' + DB.length + ' entries</span>' + p.join('');
  }
  function renderCitePanel() {
    var el = $('citePanel');
    if (!state.cite) { el.hidden = true; return; }
    var x = byCite[state.cite] || { main: [], rel: [], con: [] };
    var parts = [];
    if (x.main.length) parts.push(x.main.length + ' as the main authority');
    if (x.rel.length) parts.push(x.rel.length + ' as an authority relied upon');
    if (x.con.length) parts.push(x.con.length + ' as contrary authority');
    el.innerHTML = '<h2>' + esc(state.cite) + '</h2><p>Referred to in ' + (parts.join(', ') || 'no entries') + '.</p>';
    el.hidden = false;
  }

  function renderListPanel(list) {
    var el = $('listPanel');
    if (!state.saved || state.id || state.cite) { el.hidden = true; return; }
    el.innerHTML = '<h2>My list</h2><p>Entries you have saved on this device. They are not shared with anyone else.</p>' +
      (list.length ? '<div class="list-actions"><button type="button" data-list="copy">Copy all citations</button><button type="button" data-list="print">Print list</button><button type="button" data-list="clear">Clear list</button></div>' : '');
    el.hidden = false;
  }

  /* ---------- state & events ---------- */
  function syncControls() {
    $('q').value = state.q;
    $('clearQ').hidden = !state.q;
    Array.prototype.forEach.call(document.querySelectorAll('#subjectList button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-subject') === state.subject);
    });
    buildTopics();
    Array.prototype.forEach.call(document.querySelectorAll('#sideChips .chip'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-side') === state.side);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#statusChips .chip'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-status') === state.status);
    });
    $('fProv').value = state.prov;
    $('fCourt').value = state.court; $('fOutcome').value = state.outcome;
    $('fFrom').value = state.from; $('fTo').value = state.to; $('fSort').value = state.sort;
  }
  function writeHash() {
    var p = [];
    Object.keys(state).forEach(function (k) {
      if (state[k] && !(k === 'sort' && state[k] === 'rel')) p.push(k + '=' + encodeURIComponent(state[k]));
    });
    var h = p.join('&');
    if (location.hash.slice(1) !== h) history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }
  function readHash() {
    var h = location.hash.slice(1);
    Object.keys(state).forEach(function (k) { state[k] = k === 'sort' ? 'rel' : ''; });
    if (/^FLC-\d+$/.test(h)) { state.id = h; return; }
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('='); if (i < 0) return;
      var k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
      if (k in state) state[k] = v;
    });
  }
  function set(changes) {
    Object.keys(changes).forEach(function (k) { state[k] = changes[k]; });
    shown = PAGE;
    writeHash();
    render();
  }
  function go(changes) {  // a navigation: clear single-entry and citation views
    var c = { id: '', cite: '' };
    Object.keys(changes).forEach(function (k) { c[k] = changes[k]; });
    set(c);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bind() {
    var t;
    $('q').addEventListener('input', function (e) {
      clearTimeout(t);
      var v = e.target.value;
      t = setTimeout(function () { go({ q: v.trim() }); }, 180);
    });
    $('searchForm').addEventListener('submit', function (e) { e.preventDefault(); go({ q: $('q').value.trim() }); });
    $('clearQ').addEventListener('click', function () { go({ q: '' }); $('q').focus(); });
    $('subjectList').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      go({ subject: b.getAttribute('data-subject'), topic: '' });
    });
    $('fTopic').addEventListener('change', function (e) { go({ topic: e.target.value }); });
    $('sideChips').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      go({ side: b.getAttribute('data-side') });
    });
    $('statusChips').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      go({ status: b.getAttribute('data-status') });
    });
    $('fProv').addEventListener('change', function (e) { go({ prov: e.target.value }); });
    $('listBtn').addEventListener('click', function () {
      var c = {}; Object.keys(RESET).forEach(function (k) { c[k] = RESET[k]; });
      c.saved = state.saved ? '' : '1';
      go(c);
    });
    $('listPanel').addEventListener('click', function (e) {
      var b = e.target.closest('[data-list]'); if (!b) return;
      var k = b.getAttribute('data-list');
      if (k === 'copy') copy(filtered().list.map(citeText).join('\n'));
      if (k === 'print') { shown = 9999; render(); window.print(); }
      if (k === 'clear') { saved = []; storeSaved(); render(); }
    });
    var sheet = function (open) {
      $('filterPanel').classList.toggle('open', open);
      $('sheetBackdrop').hidden = !open;
      document.body.classList.toggle('sheet-open', open);
      $('filtersToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    $('filtersDone').addEventListener('click', function () { sheet(false); });
    $('filtersClose').addEventListener('click', function () { sheet(false); });
    $('sheetBackdrop').addEventListener('click', function () { sheet(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') sheet(false); });
    $('filtersToggle').addEventListener('click', function () { sheet(!$('filterPanel').classList.contains('open')); });
    $('fCourt').addEventListener('change', function (e) { go({ court: e.target.value }); });
    $('fOutcome').addEventListener('change', function (e) { go({ outcome: e.target.value }); });
    $('fFrom').addEventListener('change', function (e) { go({ from: e.target.value }); });
    $('fTo').addEventListener('change', function (e) { go({ to: e.target.value }); });
    $('fSort').addEventListener('change', function (e) { set({ sort: e.target.value }); });
    $('resetAll').addEventListener('click', function () {
      go(JSON.parse(JSON.stringify(RESET)));
    });
    $('moreBtn').addEventListener('click', function () { shown += PAGE; render(); });
    $('status').addEventListener('click', function (e) {
      var b = e.target.closest('[data-clear]'); if (!b) return;
      var k = b.getAttribute('data-clear'), c = {};
      if (k === 'years') { c.from = ''; c.to = ''; } else c[k] = '';
      if (k === 'subject') c.topic = '';
      set(c);
    });
    $('spelling').addEventListener('click', function (e) {
      var b = e.target.closest('[data-try]'); if (b) go(JSON.parse(b.getAttribute('data-try')));
    });
    $('cards').addEventListener('click', function (e) {
      var tr = e.target.closest('[data-try]');
      if (tr) { go(JSON.parse(tr.getAttribute('data-try'))); return; }
      var el = e.target.closest('[data-cite]');
      if (el) { go({ cite: el.getAttribute('data-cite'), saved: '' }); return; }
      var s = e.target.closest('.crumb [data-subject]');
      if (s) go({ q: '', subject: s.getAttribute('data-subject'), topic: s.getAttribute('data-topic') || '' });
    });
    window.addEventListener('hashchange', function () { readHash(); shown = PAGE; render(); });
    document.querySelector('.brand').addEventListener('click', function (e) {
      e.preventDefault();
      go(JSON.parse(JSON.stringify(RESET)));
    });
  }
})();
