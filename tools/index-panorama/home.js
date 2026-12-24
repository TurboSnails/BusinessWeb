/*
 * 指数全景 · 首页模块（PanoHome）
 * 契约：window.PanoHome = {render(container, indices, options), dispose()}
 * options: {range:'10', anchor:'YYYY-MM-DD', anchorNote:'锚点说明文字', onSelect(code), favorites:[codes],
 *           onToggleFavorite(code)->codes, onRangeChange(range)}
 * 所有统计调用 window.PanoMath（stats/compare），本模块不另起一套统计口径；
 * PanoMath 未加载时相应区块显示空态。不生成任何演示/假数据。
 */
(function (root) {
  'use strict';

  var CATEGORIES = ['全局坐标', '核心宽基', '宽基谱系', '行业与主题', '行业指数', '跨境对照'];
  var RANGES = [['1', '近1年'], ['3', '近3年'], ['5', '近5年'], ['10', '近10年'], ['all', '全部']];
  var RANGE_LABEL = { '1': '近1年', '3': '近3年', '5': '近5年', '10': '近10年', 'all': '全部历史' };
  // 默认 PE 分位窗口取站内指标注册表（indicator-registry.js 由 src/features/macro/indicatorRegistry.json 生成，
  // 与指数估值页、今天几星同一份常量）；注册表未加载时按 10 年
  var REG_PE = root.PANO_REGISTRY && root.PANO_REGISTRY.pePercentile;
  var DEFAULT_RANGE = REG_PE && RANGE_LABEL[String(REG_PE.years)] ? String(REG_PE.years) : '10';
  // 四条大盘主线：按代码精确匹配，代码不在数据里则显示缺失卡
  var MAIN_LINES = [
    { code: '000001.SH', name: '上证指数' },
    { code: '399001.SZ', name: '深证成指' },
    { code: '399006.SZ', name: '创业板指' },
    { code: '000688.SH', name: '科创50' }
  ];
  // 叠加线颜色按加入顺序分配；10 色对应同屏上限
  var PALETTE = ['#1d5c9e', '#a8741a', '#0f6e56', '#c0392b', '#6b5ca5', '#1f8fb5', '#c8692f', '#5b6b7f', '#8a3d6b', '#4f7a28'];
  var MAX_OVERLAY = 10;
  // 叠加默认组合：上证 / 沪深300 / 中证500（数据包里没有的代码自动跳过）
  var OVERLAY_DEFAULT = ['000001.SH', '000300.SH', '000905.SH'];
  // 叠加候选分组（本地代码）；只列出数据包里真有收盘价的指数，其余指数归入“其他”分组
  var COMPARE_GROUPS = [
    { k: '大盘核心', codes: ['000016.SH', '000300.SH', '000010.SH', '000001.SH', '000903.SH', '000906.SH'] },
    { k: '中小盘', codes: ['000905.SH', '000852.SH', '000009.SH', '399001.SZ', '399004.SZ', '399005.SZ', '399106.SZ'] },
    { k: '成长板块', codes: ['399006.SZ', '000688.SH'] },
    { k: '风格与跨境', codes: ['000922.CSI', 'HSI.HK', 'HSTECH.HK', 'NDX.US'] }
  ];
  var SORTS = [['default', '默认'], ['chg', '按涨跌'], ['pct', '按PE分位'], ['pbpct', '按PB分位'], ['dy', '按股息率']];
  // 市值口径：只认来源声明的 sources.mcap.marketCapBasis（与详情页同一判定），未声明不默认“总市值”
  var MCAP_BASIS = { free_float: '自由流通市值', freefloat: '自由流通市值', 'free-float': '自由流通市值', tradable: '流通市值', total: '总市值' };

  // ---------------- 工具 ----------------
  // 以外部值（代码/分类）为键的字典一律无原型，避免 constructor/toString 等键命中继承属性
  function dict() { return Object.create(null); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function fmtNum(v, dp) {
    if (!isNum(v)) return '—';
    dp = dp == null ? 2 : dp;
    return v.toLocaleString('zh-CN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function fmtPct(v, dp, signed) {
    if (!isNum(v)) return '—';
    dp = dp == null ? 2 : dp;
    var s = v.toFixed(dp);
    if (signed !== false && v > 0) s = '+' + s;
    return s + '%';
  }
  function fmtYi(v) {
    if (!isNum(v)) return '—';
    if (Math.abs(v) >= 10000) return fmtNum(v / 10000, 2) + '万亿';
    return fmtNum(v, Math.abs(v) >= 100 ? 0 : 1) + '亿';
  }
  function cls(v) { return !isNum(v) ? 'flat' : v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  function arr(s, f) { return s && Array.isArray(s[f]) ? s[f] : []; }
  function lastValid(s, field) {
    var a = arr(s, field), d = arr(s, 'd');
    for (var i = Math.min(a.length, d.length) - 1; i >= 0; i--) {
      if (isNum(a[i])) return { value: a[i], date: d[i], index: i };
    }
    return { value: null, date: null, index: -1 };
  }
  // 最新收盘与同日涨跌（涨跌只取与收盘同一日期的值，不跨日拼接）
  function latestQuote(s) {
    var p = lastValid(s, 'price');
    var chg = null;
    if (p.index >= 0) {
      var c = arr(s, 'chg')[p.index];
      if (isNum(c)) chg = c;
    }
    return { price: p.value, date: p.date, chg: chg, index: p.index };
  }
  function math() { return root.PanoMath || null; }
  function safeStats(s, metric, range, anchor) {
    var M = math();
    if (!M || typeof M.stats !== 'function') return null;
    try { return M.stats(s, metric, range, anchor) || null; } catch (e) { return null; }
  }
  function safeCompare(list, range, anchor) {
    var M = math();
    if (!M || typeof M.compare !== 'function') return { error: 'nomath' };
    try { return M.compare(list, range, anchor) || { error: 'empty' }; } catch (e) { return { error: 'fail', message: e && e.message }; }
  }
  // ---- 稀疏样本门槛（金融呈现；不改 PanoMath）：有效观测 < MIN_HIST 时单期 ECDF 恒为 100%，不当作长期分位 ----
  var MIN_HIST = 2;
  var FREQ_CN = { daily: '日频', weekly: '周频', monthly: '月频', quarterly: '季频', annual: '年频', single: '单期', irregular: '不定期' };
  var FREQ_ALIAS = {
    daily: 'daily', day: 'daily', trading_day: 'daily', '日': 'daily', '日频': 'daily',
    weekly: 'weekly', week: 'weekly', '周': 'weekly', '周频': 'weekly',
    monthly: 'monthly', month: 'monthly', month_end: 'monthly', '月': 'monthly', '月频': 'monthly',
    quarterly: 'quarterly', quarter: 'quarterly', '季': 'quarterly', '季频': 'quarterly',
    annual: 'annual', yearly: 'annual', '年': 'annual', '年频': 'annual',
    single: 'single', snapshot: 'single', latest: 'single', '单期': 'single',
    irregular: 'irregular', '不定期': 'irregular'
  };
  // 来源声明频率：sources[f].frequency 优先，其次 availability[f].frequency
  function declaredFreq(s, f) {
    var src = s && s.sources && s.sources[f], av = s && s.availability && s.availability[f];
    var cands = [src && typeof src === 'object' ? src.frequency : null, av && typeof av === 'object' ? av.frequency : null];
    for (var i = 0; i < cands.length; i++) {
      var k = cands[i] == null ? '' : String(cands[i]).trim().toLowerCase();
      if (k && Object.prototype.hasOwnProperty.call(FREQ_ALIAS, k)) return FREQ_ALIAS[k];
    }
    return null;
  }
  // 分位展示状态：none（无观测）/ sparse（单期或来源声明单期）/ ok
  function pctView(s, f, stt) {
    var n = stt && isNum(stt.count) ? stt.count : 0;
    var fq = declaredFreq(s, f);
    if (!n) return { kind: 'none', n: 0, freq: fq };
    if (n < MIN_HIST || fq === 'single' || !isNum(stt.percentile)) return { kind: 'sparse', n: n, freq: fq };
    return { kind: 'ok', n: n, freq: fq, pct: stt.percentile };
  }
  var SPARSE_TXT = '仅单期·历史样本不足';
  function freqTag(fq) { return fq && fq !== 'daily' ? ' ' + FREQ_CN[fq] : ''; }
  function emptyBox(title, text) {
    return '<div class="empty"><strong>' + esc(title) + '</strong>' + esc(text || '') + '</div>';
  }
  function findByCode(indices, code) {
    for (var i = 0; i < indices.length; i++) if (indices[i] && indices[i].code === code) return indices[i];
    return null;
  }
  function chartsAvailable() { return !!(root.echarts && typeof root.echarts.init === 'function'); }
  // 数据包里真有收盘价观测才算“可用”（叠加候选只列这类指数）
  function hasPrice(s) { return !!s && lastValid(s, 'price').index >= 0; }
  function mcapLabel(s) {
    var src = s && s.sources && s.sources.mcap, b = null;
    if (src && typeof src === 'object') {
      b = src.marketCapBasis;
      if (b == null && src.metadata && typeof src.metadata === 'object') b = src.metadata.marketCapBasis;
    }
    b = String(b == null ? '' : b).trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(MCAP_BASIS, b) ? MCAP_BASIS[b] : '市值（口径未注明）';
  }
  // 标题徽标日期：调用方显式给的 dataDate → 数据包 asOf → 统计锚点
  function dataDate() {
    var d = st.opts.dataDate || (root.PANO_DATA && root.PANO_DATA.asOf) || st.opts.anchor || '';
    return /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? String(d) : '';
  }
  // 北京时间今天（收盘数据按北京时间判断是否当日）
  function bjToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }

  // ---------------- 模块状态 ----------------
  var st = {
    container: null, indices: [], opts: {}, charts: {}, sort: 'default', dir: 1,
    cat: 'all', rankAll: false, open: dict(), overlay: null, ovNotice: '', onClick: null, onChange: null, onResize: null, resizeTimer: 0
  };

  function rangeOf() { return st.opts.range || DEFAULT_RANGE; }
  function favSet() {
    var f = dict(); (st.opts.favorites || []).forEach(function (c) { f[c] = true; }); return f;
  }

  // ---------------- 区块：页头 ----------------
  function headerHTML() {
    var r = rangeOf();
    var seg = RANGES.map(function (x) {
      return '<button type="button" data-action="range" data-key="' + x[0] + '" aria-pressed="' + (x[0] === r) + '">' + x[1] + '</button>';
    }).join('');
    var note = st.opts.anchorNote || (st.opts.anchor ? '统计截至 ' + st.opts.anchor : '');
    var dd = dataDate(), stale = dd && dd < bjToday();
    var badge = dd ? '<span class="date-badge">数据日 <time datetime="' + esc(dd) + '">' + esc(dd) + '</time>' +
      (stale ? ' <span class="db-s">非当日</span>' : '') + '</span>' : '';
    return '<div class="page-hd"><div><div class="title-row"><h1 id="homeTitle" tabindex="-1">指数全景</h1>' + badge + '</div>' +
      '<span class="upd">' + (note ? esc(note) + ' · ' : '') + '各指数最新日期可能不同，均标注在数值旁' +
      (st.opts.notesCount ? ' · <button type="button" class="link-btn" data-action="notes">数据说明 ' + st.opts.notesCount + ' 条 ↓</button>' : '') + '</span></div>' +
      '<div class="range-pick">分位统计区间 <span class="seg seg-gold" role="group" aria-label="统计区间">' + seg + '</span></div></div>';
  }

  // ---------------- 大白话卡片与收起的块 ----------------
  var RANK_PREVIEW = 8;
  var SPAN_CN = { '1': '近 1 年', '3': '近 3 年', '5': '近 5 年', '10': '近 10 年', 'all': '全部记录' };
  // 贵/便宜沿用全景榜的红绿门槛：市盈率分位 ≥80 偏贵，≤20 偏便宜
  function level(v) { return v.kind !== 'ok' || !isNum(v.pct) ? null : v.pct >= 80 ? 'hot' : v.pct <= 20 ? 'cold' : 'mid'; }
  var LEVEL_CN = { hot: '偏贵', cold: '偏便宜', mid: '不贵不便宜' };
  function levelOf(s) { return level(pctView(s, 'pe', safeStats(s, 'pe', rangeOf(), st.opts.anchor))); }
  function tally(list) {
    var t = { n: 0, hot: 0, cold: 0, mid: 0 };
    list.forEach(function (s) { var l = levelOf(s); if (l) { t.n++; t[l]++; } });
    return t;
  }
  function moveText(chg) { return !isNum(chg) ? '没有涨跌数据' : chg > 0 ? '涨 ' + chg.toFixed(2) + '%' : chg < 0 ? '跌 ' + (-chg).toFixed(2) + '%' : '没涨没跌'; }
  function plainCardHTML() {
    if (!st.indices.length) return '';
    var t = tally(st.indices), span = SPAN_CN[rangeOf()];
    var rows = MAIN_LINES.map(function (m) {
      var s = findByCode(st.indices, m.code);
      if (!s) return '';
      var q = latestQuote(s), l = levelOf(s);
      return '<div><dt>' + esc(s.name || m.name) + '</dt><dd><span class="' + cls(q.chg) + '">' + moveText(q.chg) + '</span> · ' + (l ? LEVEL_CN[l] : '贵贱算不出') + '</dd></div>';
    }).join('');
    var title = t.n ? '和' + span + '比：' + t.hot + ' 只指数偏贵，' + t.cold + ' 只偏便宜' : '现在算不出哪些指数贵、哪些便宜';
    return '<div class="plain-card" data-testid="pano-plain"><h2>' + title + '</h2>' +
      '<p><b>要做什么：</b>这页只用来查行情，不用据此买卖。想找某只指数，用搜索框搜名字（手机上先点「目录」）。</p>' +
      (rows ? '<dl>' + rows + '</dl>' : '') +
      (t.n ? '<p class="pc-note">能算的共 ' + t.n + ' 只。偏贵 = 现在的市盈率（股价相当于几年利润）比这段时间里八成以上的时候都高；偏便宜 = 只比两成以内的时候高。记录不够长的按现有记录算。</p>' : '') + '</div>';
  }
  function foldHTML(key, title, hid, plain, body) {
    return '<details class="home-fold" data-fold="' + key + '"' + (st.open[key] ? ' open' : '') + '><summary><h2 id="' + hid + '">' + title + '</h2>' +
      '<span class="hf-plain">' + esc(plain) + '</span></summary><div class="hf-body">' + body + '</div></details>';
  }

  // ---------------- 区块：四大盘 ----------------
  // 每格保留自己的观测日期或样本数，市值名称按来源口径显示。
  function metricCell(label, value, note, title) {
    return '<span class="lc-m"' + (title ? ' title="' + esc(title) + '"' : '') + '>' +
      '<span class="lc-mk">' + esc(label) + '</span><span class="lc-mv">' + value + '</span>' +
      '<span class="lc-md">' + esc(note) + '</span></span>';
  }
  function lineMetricsHTML(s) {
    var pe = lastValid(s, 'pe');
    var peCell = metricCell('市盈率', isNum(pe.value) ? fmtNum(pe.value, 2) + '<small>倍</small>' : '—',
      pe.date || '无观测');
    var mc = lastValid(s, 'mcap'), ml = mcapLabel(s);
    var mcCell = metricCell(ml, isNum(mc.value) ? esc(fmtYi(mc.value)) : '—', mc.date || '无观测',
      ml + '，人民币，按来源口径；' + (mc.date ? '观测日 ' + mc.date : '数据源未提供'));
    var y1 = safeStats(s, 'pe', '1', st.opts.anchor), pv = pctView(s, 'pe', y1);
    var pctVal = pv.kind === 'ok' ? fmtPct(pv.pct, 1, false) : pv.kind === 'sparse' ? '样本不足' : '—';
    var pctNote = pv.kind === 'none' ? '无观测' : 'n=' + pv.n + freqTag(pv.freq);
    var pctCell = metricCell('PE 一年分位', esc(pctVal), pctNote,
      (y1 && y1.latestDate ? '截至 PE 观测日 ' + y1.latestDate + '；' : '') +
      '近1年内实际非空 PE 观测中不高于最新值的占比，n 为样本数；不足 ' + MIN_HIST + ' 个观测或单期不给分位');
    return '<span class="lc-metrics">' + peCell + mcCell + pctCell + '</span>';
  }
  function mainLinesHTML() {
    var cards = MAIN_LINES.map(function (m) {
      var s = findByCode(st.indices, m.code);
      if (!s) {
        return '<div class="line-card missing" role="group" aria-label="' + esc(m.name) + ' 无数据">' +
          '<div class="lc-top"><span class="lc-name">' + esc(m.name) + '</span><span class="lc-code">' + esc(m.code) + '</span></div>' +
          '<div class="lc-hint">数据包中没有该指数，暂无行情。</div></div>';
      }
      var q = latestQuote(s);
      return '<button type="button" class="line-card" data-action="open" data-code="' + esc(s.code) + '" aria-label="查看' + esc(s.name) + '详情">' +
        '<span class="lc-top"><span class="lc-name">' + esc(s.name || m.name) + '</span><span class="lc-date">' +
        (q.date ? '<time datetime="' + esc(q.date) + '">' + esc(q.date) + '</time> 收盘' : '无收盘数据') + '</span></span>' +
        '<span class="lc-q"><span class="lc-price">' + fmtNum(q.price, 2) + '</span><span class="lc-chg ' + cls(q.chg) + '">' + fmtPct(q.chg) + '</span></span>' +
        lineMetricsHTML(s) +
        '<span class="lc-go">查看详情 <span aria-hidden="true">→</span></span></button>';
    }).join('');
    var up = 0, down = 0, date = '';
    MAIN_LINES.forEach(function (m) {
      var q = latestQuote(findByCode(st.indices, m.code));
      if (isNum(q.chg)) { if (q.chg > 0) up++; else if (q.chg < 0) down++; if (q.date > date) date = q.date; }
    });
    var plain = date ? '四个大盘指数最近一个收盘日（' + date + '）：' + up + ' 个涨，' + down + ' 个跌。' : '四个大盘指数的涨跌暂时没有数据。';
    return '<section aria-labelledby="hMain">' + foldHTML('main', '主要指数', 'hMain', plain, '<div class="mainlines">' + cards + '</div>') + '</section>';
  }

  // ---------------- 区块：全景榜 ----------------
  function buildRows() {
    var r = rangeOf(), anchor = st.opts.anchor;
    var mainOrder = dict(); MAIN_LINES.forEach(function (m, i) { mainOrder[m.code] = i; });
    return st.indices.map(function (s, i) {
      var q = latestQuote(s);
      var pe = lastValid(s, 'pe');
      var pv = pctView(s, 'pe', safeStats(s, 'pe', r, anchor));
      var bv = pctView(s, 'pb', safeStats(s, 'pb', r, anchor));
      return {
        s: s, order: (s.code in mainOrder) ? mainOrder[s.code] - 100 : i, q: q,
        pe: pe, pct: pv.kind === 'ok' ? pv.pct : null, pv: pv,
        pb: lastValid(s, 'pb'), pbPct: bv.kind === 'ok' ? bv.pct : null, bv: bv,
        dy: lastValid(s, 'dy'), amt: lastValid(s, 'amt')
      };
    });
  }
  function sortRows(rows) {
    var k = st.sort, dir = st.dir;
    function cmpNull(a, b) {
      var an = isNum(a), bn = isNum(b);
      if (!an && !bn) return 0; if (!an) return 1; if (!bn) return -1;
      return (a - b) * dir;
    }
    rows.sort(function (a, b) {
      var c = 0;
      if (k === 'chg') c = cmpNull(a.q.chg, b.q.chg);
      else if (k === 'pct') c = cmpNull(a.pct, b.pct);
      else if (k === 'pbpct') c = cmpNull(a.pbPct, b.pbPct);
      else if (k === 'dy') c = cmpNull(a.dy.value, b.dy.value);
      return c || (a.order - b.order);
    });
    return rows;
  }
  function defaultDir(k) { return k === 'pct' || k === 'pbpct' ? 1 : -1; } // 分位默认由低到高，涨跌/股息率默认由高到低
  // 分位单元格（PE/PB 共用）：v 为 pctView 结果
  function pctCell(v) {
    if (v.kind === 'sparse') {
      return '<span class="muted pct-sparse" title="有效观测不足 ' + MIN_HIST + ' 个或来源仅单期，分位不代表长期位置">' + SPARSE_TXT + '</span>' +
        '<span class="date">n=' + v.n + freqTag(v.freq) + '</span>';
    }
    if (v.kind !== 'ok' || !isNum(v.pct)) return '<span class="muted">—</span>';
    var c = v.pct >= 80 ? 'hot' : v.pct <= 20 ? 'cold' : '';
    return '<span class="pct-bar"><span class="num">' + fmtPct(v.pct, 1, false) + '</span><span class="bar" aria-hidden="true"><i class="' + c + '" style="width:' + Math.max(2, Math.min(100, v.pct)).toFixed(0) + '%"></i></span></span>' +
      '<span class="date">n=' + v.n + freqTag(v.freq) + (v.n < 60 ? ' 样本少' : '') + '</span>';
  }
  // 直接跟踪本指数的已核实 ETF 数（etf-view.js 动态计算；相关主题不计入）。0 或目录未加载时不显示。
  function etfTag(s) {
    var E = root.PanoEtf;
    var n = E && typeof E.directCount === 'function' ? E.directCount(s.code) : 0;
    if (!n) return '';
    return '<button type="button" class="etf-tag" data-action="open-etf" data-code="' + esc(s.code) + '" title="查看直接跟踪' + esc(s.name) + '的 ' + n + ' 只已核实 ETF">ETF ' + n + '</button>';
  }
  function rankHTML() {
    var favs = favSet();
    var rows = buildRows();
    if (st.cat === 'fav') rows = rows.filter(function (r) { return favs[r.s.code]; });
    else if (st.cat !== 'all') rows = rows.filter(function (r) { return r.s.category === st.cat; });
    sortRows(rows);
    var cats = [['all', '全部']].concat(CATEGORIES.filter(function (c) {
      return st.indices.some(function (s) { return s.category === c; });
    }).map(function (c) { return [c, c]; }));
    var extra = st.indices.filter(function (s) { return CATEGORIES.indexOf(s.category) < 0; }).map(function (s) { return s.category || '未分类'; });
    extra.filter(function (c, i) { return extra.indexOf(c) === i; }).forEach(function (c) { cats.push([c, c]); });
    cats.push(['fav', '★ 收藏']);
    var catSeg = cats.map(function (c) {
      return '<button type="button" data-action="cat" data-key="' + esc(c[0]) + '" aria-pressed="' + (st.cat === c[0]) + '">' + esc(c[1]) + '</button>';
    }).join('');
    var sortSeg = SORTS.map(function (x) {
      var on = st.sort === x[0];
      var arrow = on && x[0] !== 'default' ? (st.dir > 0 ? ' ↑' : ' ↓') : '';
      return '<button type="button" data-action="sort" data-key="' + x[0] + '" aria-pressed="' + on + '">' + x[1] + arrow + '</button>';
    }).join('');
    var head = '<div class="card-hd"><h2 id="hRank">指数全景榜</h2>' +
      '<div class="tools"><span class="seg" role="group" aria-label="排序">' + sortSeg + '</span></div></div>' +
      '<p class="cs">同一天横向比较：谁强谁弱、谁贵谁便宜。点行进入详情，再次点击排序可反向。</p>' +
      '<div class="rank-filter"><span class="seg" role="group" aria-label="按分类筛选">' + catSeg + '</span></div>';
    if (!st.indices.length) return '<section class="card" aria-labelledby="hRank">' + head + emptyBox('暂无指数数据', '数据包未加载或为空，可通过顶部“导入 CSV”补充数据。') + '</section>';
    if (!rows.length) return '<section class="card" aria-labelledby="hRank">' + head + emptyBox(st.cat === 'fav' ? '还没有收藏' : '该分类暂无指数', st.cat === 'fav' ? '点击行首或左侧导航的 ☆ 收藏常看的指数。' : '') + '</section>';
    var shown = st.rankAll ? rows : rows.slice(0, RANK_PREVIEW);
    var more = rows.length > RANK_PREVIEW ? '<button type="button" class="rank-more" data-action="rank-more" aria-expanded="' + st.rankAll + '">' +
      (st.rankAll ? '收起，只看前 ' + RANK_PREVIEW + ' 只' : '再看 ' + (rows.length - RANK_PREVIEW) + ' 只') + '</button>' : '';
    var body = shown.map(function (r) {
      var s = r.s, on = !!favs[s.code];
      return '<tr data-action="open" data-code="' + esc(s.code) + '">' +
        '<td><button type="button" class="star-btn" data-action="fav" data-code="' + esc(s.code) + '" aria-pressed="' + on + '" aria-label="' + (on ? '取消收藏 ' : '收藏 ') + esc(s.name) + '">' + (on ? '★' : '☆') + '</button> ' +
        '<button type="button" class="name-btn" data-action="open" data-code="' + esc(s.code) + '">' + esc(s.name || s.code) + '</button><span class="code">' + esc(s.code) + '</span>' + etfTag(s) + '</td>' +
        '<td><span class="num">' + fmtNum(r.q.price, 2) + '</span><span class="date">' + esc(r.q.date || '无数据') + '</span></td>' +
        '<td class="num ' + cls(r.q.chg) + '">' + fmtPct(r.q.chg) + '</td>' +
        '<td><span class="num">' + fmtNum(r.pe.value, 2) + '</span>' + (r.pe.date && r.pe.date !== r.q.date ? '<span class="date">' + esc(r.pe.date) + '</span>' : '') + '</td>' +
        '<td class="pct-col">' + pctCell(r.pv) + '</td>' +
        '<td><span class="num">' + fmtNum(r.pb.value, 2) + '</span>' + (r.pb.date && r.pb.date !== r.q.date ? '<span class="date">' + esc(r.pb.date) + '</span>' : '') + '</td>' +
        '<td class="pct-col">' + pctCell(r.bv) + '</td>' +
        '<td><span class="num">' + fmtPct(r.dy.value, 2, false) + '</span>' + (r.dy.date && r.dy.date !== r.q.date ? '<span class="date">' + esc(r.dy.date) + '</span>' : '') + '</td>' +
        '<td><span class="num">' + fmtYi(r.amt.value) + '</span>' + (r.amt.date && r.amt.date !== r.q.date ? '<span class="date">' + esc(r.amt.date) + '</span>' : '') + '</td>' +
        '<td><span class="go" aria-hidden="true">详情 ›</span></td>' +
        '</tr>';
    }).join('');
    var note = math() ? 'PE 分位 = ' + RANGE_LABEL[rangeOf()] + '内实际非空 PE 观测中 ≤ 最新值的占比，n 为区间内实际样本数（非日频标注来源声明频率；选择区间长度不代表数据已覆盖该区间）；不足 ' + MIN_HIST + ' 个观测标“' + SPARSE_TXT + '”、不评冷热、排序置后。默认窗口' + RANGE_LABEL[DEFAULT_RANGE] + '取自站内指标注册表，与指数估值页、今天几星的 PE 分位窗口相同。PB 分位同一算法、同一区间；PB 来源与频率各指数不同（申万行业日频、蛋卷周频，部分指数只有近期单期累积或没有 PB），以各指数详情“来源与覆盖”为准。低于 20% 绿色、高于 80% 红色。灰色小字为该字段自身日期（与收盘日不同）。成交额统一为人民币亿元，港股按来源注明的同日参考汇率换算（详见各指数详情“来源与覆盖”）。' :
      '统计模块 analytics.js 未加载，PE/PB 分位暂不可用。';
    return '<section class="card" aria-labelledby="hRank">' + head +
      '<div class="table-wrap" tabindex="0" role="region" aria-label="指数全景榜，可横向滚动"><table class="grid"><thead><tr>' +
      '<th scope="col">指数</th><th scope="col">收盘(点)</th><th scope="col">涨跌</th>' +
      '<th scope="col">PE(倍)</th><th scope="col">PE分位·' + esc(RANGE_LABEL[rangeOf()]) + '</th><th scope="col">PB(倍)</th><th scope="col">PB分位·' + esc(RANGE_LABEL[rangeOf()]) + '</th><th scope="col">股息率</th><th scope="col">成交额</th><th scope="col"><span class="visually-hidden">详情</span></th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' + more +
      '<details class="note-more"><summary>共 ' + rows.length + ' 只 · 分位与日期口径说明</summary><p>' + esc(note) + '</p></details></section>';
  }

  // ---------------- 区块：分类平均涨跌 ----------------
  // 红涨绿跌连续色阶（±3% 封顶）：绿 #0f6e56 → 米 #e8d9a8 → 红 #c0392b
  function mix(a, b, t) { return a.map(function (x, i) { return Math.round(x + (b[i] - x) * t); }); }
  function heatColor(v) {
    if (!isNum(v)) return { bg: '#eef1f5', light: true };
    var t = Math.max(-1, Math.min(1, v / 3)), mid = [232, 217, 168];
    var rgb = t >= 0 ? mix(mid, [192, 57, 43], t) : mix(mid, [15, 110, 86], -t);
    return { bg: 'rgb(' + rgb.join(',') + ')', light: Math.abs(t) < 0.45 };
  }
  function heatHTML() {
    var groups = dict(), order = [];
    st.indices.forEach(function (s) {
      var c = s.category || '未分类';
      if (!groups[c]) { groups[c] = []; order.push(c); }
      groups[c].push(s);
    });
    order.sort(function (a, b) {
      var ia = CATEGORIES.indexOf(a), ib = CATEGORIES.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var intro = '<p class="cs">按分类看各组平均涨跌（同日收盘等权）；点色块筛选上方榜单</p>';
    function wrap(plain, body) { return '<section class="card card-fold" aria-labelledby="hHeat">' + foldHTML('heat', '风格轮动', 'hHeat', plain, intro + body) + '</section>'; }
    if (!order.length) return wrap('暂时没有数据。', emptyBox('暂无数据', ''));
    var avgs = [];
    var cells = order.map(function (c) {
      var mem = groups[c].map(function (s) { return { s: s, q: latestQuote(s) }; });
      var D = null;
      mem.forEach(function (m) { if (isNum(m.q.chg) && (!D || m.q.date > D)) D = m.q.date; });
      var used = mem.filter(function (m) { return D && m.q.date === D && isNum(m.q.chg); });
      var avg = used.length ? used.reduce(function (t, m) { return t + m.q.chg; }, 0) / used.length : null;
      var skipped = mem.length - used.length;
      if (isNum(avg)) avgs.push({ c: c, v: avg });
      var col = heatColor(avg);
      var excluded = mem.filter(function (m) { return used.indexOf(m) < 0; }).map(function (m) { return m.s.name + '（' + (m.q.date || '无数据') + '）'; });
      var title = c + '：' + (D ? D + ' 收盘，计入 ' + used.length + ' 只' + (skipped ? '；未计入（非本组同日）：' + excluded.join('、') : '') : '无同日涨跌数据');
      return '<button type="button" class="heat-cell' + (col.light ? ' light' : '') + '" style="background:' + col.bg + '" data-action="cat" data-key="' + esc(c) + '" aria-pressed="' + (st.cat === c) + '" title="' + esc(title) + '" aria-label="' + esc(title + '，平均涨跌 ' + fmtPct(avg)) + '">' +
        '<span class="hn">' + esc(c) + '</span><span class="hv">' + fmtPct(avg) + '</span>' +
        '<span class="hm">' + (D ? esc(D.slice(5)) + ' · ' + used.length + '/' + mem.length + ' 只' + (skipped ? ' · ' + skipped + ' 只异日' : '') : '无同日数据') + '</span></button>';
    }).join('');
    avgs.sort(function (a, b) { return b.v - a.v; });
    var plain = avgs.length ? '各组最近一个收盘日：最强的是' + avgs[0].c + '（' + fmtPct(avgs[0].v) + '），最弱的是' + avgs[avgs.length - 1].c + '（' + fmtPct(avgs[avgs.length - 1].v) + '）。' : '各组的涨跌暂时算不出来。';
    return wrap(plain, '<div class="heat">' + cells + '</div>' +
      '<div class="hlegend"><span>跌</span><span class="gb" aria-hidden="true"></span><span>涨</span><span style="margin-left:auto">色深按 ±3% 封顶；“异日”成员不计入平均</span></div>');
  }

  // ---------------- 区块：跨境对照 ----------------
  function crossHTML() {
    var r = rangeOf();
    var list = st.indices.filter(function (s) { return s.category === '跨境对照'; });
    var ref = findByCode(st.indices, '000300.SH');
    var intro = '<p class="cs">看外面的水位；以沪深300为本地参照，各市场收盘日不同，日期分别标注</p>';
    function wrap(plain, body) { return '<section class="card card-fold" aria-labelledby="hCross">' + foldHTML('cross', '跨境对照', 'hCross', plain, intro + body) + '</section>'; }
    if (!list.length) return wrap('暂时没有港股、美股指数的数据。', emptyBox('暂无跨境指数', '数据包中没有“跨境对照”分类的指数。'));
    var t = tally(list);
    var plain = t.n ? '港股、美股 ' + list.length + ' 只指数里，能算贵贱的 ' + t.n + ' 只：' + t.hot + ' 只偏贵，' + t.cold + ' 只偏便宜。' : '港股、美股指数现在算不出贵贱，可看收盘和涨跌。';
    var rows = (ref ? [ref] : []).concat(list).map(function (s) {
      var q = latestQuote(s);
      var y1 = safeStats(s, 'price', '1');
      var pe = lastValid(s, 'pe');
      var peSt = safeStats(s, 'pe', r, st.opts.anchor);
      var pv = pctView(s, 'pe', peSt);
      var pctTd = pv.kind === 'ok' ? fmtPct(pv.pct, 1, false) + '<span class="date">n=' + pv.n + freqTag(pv.freq) + '</span>' :
        pv.kind === 'sparse' ? '<span class="muted pct-sparse">' + SPARSE_TXT + '</span><span class="date">n=' + pv.n + freqTag(pv.freq) + '</span>' : '—';
      var dy = lastValid(s, 'dy');
      var isRef = s === ref;
      return '<tr data-action="open" data-code="' + esc(s.code) + '"><td><button type="button" class="name-btn" data-action="open" data-code="' + esc(s.code) + '">' + esc(s.name || s.code) + '</button>' + (isRef ? ' <span class="tag gold">本地参照</span>' : '') + '<span class="date">' + esc(s.code) + '</span></td>' +
        '<td><span class="num">' + fmtNum(q.price, 2) + '</span><span class="date">' + esc(q.date || '无数据') + '</span></td>' +
        '<td class="num ' + cls(q.chg) + '">' + fmtPct(q.chg) + '</td>' +
        '<td class="num ' + cls(y1 && y1.changePct) + '">' + fmtPct(y1 && y1.count > 1 ? y1.changePct : null) + '</td>' +
        '<td><span class="num">' + fmtNum(pe.value, 2) + '</span>' + (pe.date ? '<span class="date">' + esc(pe.date) + '</span>' : '') + '</td>' +
        '<td class="num">' + pctTd + '</td>' +
        '<td><span class="num">' + fmtPct(dy.value, 2, false) + '</span>' + (dy.date ? '<span class="date">' + esc(dy.date) + '</span>' : '') + '</td></tr>';
    }).join('');
    return wrap(plain,
      '<div class="table-wrap" tabindex="0" role="region" aria-label="跨境对照表，可横向滚动"><table class="grid compact"><thead><tr><th scope="col">指数</th><th scope="col">收盘</th><th scope="col">涨跌</th><th scope="col">近1年</th><th scope="col">PE</th><th scope="col">PE分位·' + esc(RANGE_LABEL[r]) + '</th><th scope="col">股息率</th></tr></thead><tbody>' +
      rows + '</tbody></table></div><details class="note-more"><summary>口径说明</summary><p>近1年为收盘点位首末变化（价格指数，不含分红）。跨市场估值口径可能不同，仅作水位参考；样本不足的分位不评冷热。</p></details>');
  }

  // ---------------- 区块：多指数叠加 + 相关性 ----------------
  function initOverlay() {
    // 只在首次（null）给默认选择；用户“清空”后保持空，不在重绘时被默认值顶回
    if (st.overlay) {
      st.overlay = st.overlay.filter(function (c) { return findByCode(st.indices, c); });
      return;
    }
    var pick = function (codes) { return codes.filter(function (c) { return hasPrice(findByCode(st.indices, c)); }); };
    var sel = pick(OVERLAY_DEFAULT);
    if (!sel.length) sel = pick(MAIN_LINES.map(function (m) { return m.code; }));
    if (!sel.length) sel = st.indices.slice(0, 3).map(function (s) { return s.code; });
    st.overlay = sel;
  }
  // 叠加候选分组：前四组按 COMPARE_GROUPS（只留有收盘价的），其余指数按本地分类归入“其他 · 分类”
  function overlayGroups() {
    var used = dict(), out = [];
    COMPARE_GROUPS.forEach(function (g, gi) {
      var list = [];
      g.codes.forEach(function (c) {
        var s = findByCode(st.indices, c);
        if (hasPrice(s) && !used[c]) { used[c] = true; list.push(s); }
      });
      out.push({ k: g.k, key: 'g:' + gi, list: list, preset: true });
    });
    var extra = dict(), order = [];
    st.indices.forEach(function (s) {
      if (used[s.code]) return;
      var c = s.category || '未分类';
      if (!extra[c]) { extra[c] = []; order.push(c); }
      extra[c].push(s);
    });
    order.sort(function (a, b) {
      var ia = CATEGORIES.indexOf(a), ib = CATEGORIES.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    order.forEach(function (c) { out.push({ k: '其他 · ' + c, key: null, list: extra[c], preset: false }); });
    return out;
  }
  function nameOf(code) { var s = findByCode(st.indices, code); return s ? s.name || code : code; }
  // 加入一只：满额时先移出最早加入的一只，并记下提示
  function overlayAdd(code) {
    if (!code || st.overlay.indexOf(code) >= 0 || !findByCode(st.indices, code)) return false;
    st.ovNotice = '';
    if (st.overlay.length >= MAX_OVERLAY) {
      var drop = st.overlay.shift();
      st.ovNotice = '同时最多 ' + MAX_OVERLAY + ' 只：已移出最早加入的「' + nameOf(drop) + '」，换成「' + nameOf(code) + '」。';
    }
    st.overlay.push(code);
    return true;
  }
  function overlayHTML() {
    initOverlay();
    var head0 = '<div class="card-hd">';
    function ovWrap(plain, body) { return '<section class="card card-fold" aria-labelledby="hOverlay">' + foldHTML('overlay', '多指数叠加对比', 'hOverlay', plain, body) + '</section>'; }
    var sub = '<p class="cs">统一起点 = 100（所选指数共同有收盘价的首日）· ' + esc(RANGE_LABEL[rangeOf()]) + ' · 最多 ' + MAX_OVERLAY + ' 只，满额后再加入会替换最早加入的一只；点标签上的 × 移除</p>';
    if (!st.indices.length) return ovWrap('暂时没有数据。', sub + emptyBox('暂无数据', ''));
    var list = st.overlay.map(function (c) { return findByCode(st.indices, c); }).filter(Boolean);
    var res = list.length ? safeCompare(list, rangeOf(), st.opts.anchor) : null;
    var ovPlain = '挑几只指数，放在一张图上比涨跌。', corrPlain = '看选中的指数是不是同涨同跌。';
    if (res && !res.error && res.lines && res.lines.length) {
      var best = null;
      res.lines.forEach(function (l) { var v = l.values[l.values.length - 1]; if (isNum(v) && (!best || v > best.v)) best = { name: l.name, v: v }; });
      if (best) ovPlain = '选中的 ' + res.lines.length + ' 只从同一天起算，表现最好的是' + best.name + '（' + fmtPct(best.v - 100, 1) + '）。';
      var co = res.corr, pair = null;
      if (co && co.matrix && co.codes) co.matrix.forEach(function (row, i) { row.forEach(function (v, j) {
        if (j > i && isNum(v) && (!pair || v > pair.v)) pair = { a: (co.names || co.codes)[i], b: (co.names || co.codes)[j], v: v };
      }); });
      if (pair) corrPlain = '选中的指数里，走得最像的是' + pair.a + '和' + pair.b + '。';
    }
    var chips = st.overlay.map(function (c, i) {
      var s = findByCode(st.indices, c);
      return '<span class="pick on"><span class="dot" style="background:' + PALETTE[i % PALETTE.length] + '"></span>' + esc(s ? s.name : c) +
        '<button type="button" class="star-btn" style="color:var(--hint)" data-action="ov-remove" data-code="' + esc(c) + '" aria-label="从叠加中移除 ' + esc(s ? s.name : c) + '">×</button></span>';
    }).join('');
    var full = st.overlay.length >= MAX_OVERLAY;
    var groups = overlayGroups();
    var choices = groups.filter(function (g) { return g.preset && g.list.length; }).map(function (g) {
      var buttons = g.list.map(function (s) {
        var i = st.overlay.indexOf(s.code);
        return '<button type="button" data-action="ov-toggle" data-code="' + esc(s.code) + '" aria-pressed="' + (i >= 0) + '">' +
          (i >= 0 ? '<span class="dot" aria-hidden="true" style="background:' + PALETTE[i] + '"></span>' : '') + esc(s.name || s.code) + '</button>';
      }).join('');
      return '<div class="ov-choice" role="group" aria-label="' + esc(g.k) + '"><span class="ov-groups-k">' + esc(g.k) +
        '</span><div class="seg">' + buttons + '</div></div>';
    }).join('');
    var opts = '<option value="">' + (full ? '+ 添加（已满 ' + MAX_OVERLAY + ' 只，将替换最早加入的）' : '+ 添加指数…') + '</option>' + groups.map(function (g) {
      var rest = g.list.filter(function (s) { return st.overlay.indexOf(s.code) < 0; });
      if (!rest.length) return '';
      return '<optgroup label="' + esc(g.k) + '">' + rest.map(function (s) { return '<option value="' + esc(s.code) + '">' + esc(s.name + ' ' + s.code) + '</option>'; }).join('') + '</optgroup>';
    }).join('');
    var grpBtns = groups.filter(function (g) { return g.preset && g.list.length; }).map(function (g) {
      return '<button type="button" data-action="ov-preset" data-key="' + esc(g.key) + '" title="' + esc(g.list.map(function (s) { return s.name; }).join('、')) + '">' + esc(g.k) + ' ' + g.list.length + '</button>';
    }).join('');
    var tools = '<div class="tools picker-tools"><label><span class="visually-hidden">添加指数到叠加对比</span><select name="overlayAdd" data-action="ov-add">' + opts + '</select></label>' +
      '<span class="seg" role="group" aria-label="快捷组合">' +
      '<button type="button" data-action="ov-preset" data-key="default">默认三只</button>' +
      '<button type="button" data-action="ov-preset" data-key="main">四大盘</button>' +
      '<button type="button" data-action="ov-preset" data-key="core">核心宽基</button>' +
      '<button type="button" data-action="ov-preset" data-key="fav">我的收藏</button>' +
      '<button type="button" data-action="ov-preset" data-key="clear">清空</button></span></div>';
    var grpRow = grpBtns ? '<div class="ov-groups"><span class="ov-groups-k">按组整组替换</span><span class="seg" role="group" aria-label="按分组整组替换">' + grpBtns + '</span></div>' : '';
    var notice = st.ovNotice ? '<p class="ov-notice">' + esc(st.ovNotice) + '</p>' : '';
    return '<h2 class="sec-t">组合视角</h2>' +
      ovWrap(ovPlain, head0 + tools + '</div>' + sub +
      (choices ? '<div class="ov-choices">' + choices + '</div>' : '') + grpRow + notice +
      '<div id="ovBody"></div>' +
      '<div class="picker" aria-label="已选指数">' + (chips || '<span class="muted small">尚未选择指数。</span>') + '</div>') +
      '<section class="card card-fold" style="margin-top:12px" aria-labelledby="hCorr">' + foldHTML('corr', '相关性矩阵', 'hCorr', corrPlain,
      '<p class="cs">与上方叠加同一组指数和区间；颜色越深，两只指数走势越同步（周收益率 Pearson，缺周不当 0，n 为配对周数）</p><div id="corrBody"></div>') + '</section>';
  }
  function fmtCorr(v) { if (!isNum(v)) return '—'; var t = v.toFixed(2); return t === '-0.00' ? '0.00' : t; }
  function corrColor(v) {
    if (!isNum(v)) return { bg: 'var(--card-soft)', fg: 'var(--muted)' };
    var a = Math.min(1, Math.abs(v));
    var rgb = v >= 0 ? [18, 63, 109] : [200, 105, 47];
    return { bg: 'rgba(' + rgb.join(',') + ',' + (0.08 + a * 0.82).toFixed(3) + ')', fg: a > 0.55 ? '#fff' : 'var(--text)' };
  }
  function drawOverlay() {
    var ov = st.container && st.container.querySelector('#ovBody');
    var cb = st.container && st.container.querySelector('#corrBody');
    if (!ov || !cb) return;
    disposeChart('overlay');
    var list = st.overlay.map(function (c) { return findByCode(st.indices, c); }).filter(Boolean);
    if (!list.length) { ov.innerHTML = emptyBox('未选择指数', '用上方下拉框或快捷按钮添加指数。'); cb.innerHTML = emptyBox('无相关性', '至少选择 2 只指数。'); return; }
    var res = safeCompare(list, rangeOf(), st.opts.anchor);
    if (res.error === 'nomath') {
      ov.innerHTML = emptyBox('统计模块未加载', 'analytics.js（PanoMath.compare）不可用，暂无法计算共同起点叠加。');
      cb.innerHTML = emptyBox('统计模块未加载', '暂无法计算相关性。'); return;
    }
    if (res.error || !res.dates || !res.dates.length || !res.lines) {
      ov.innerHTML = emptyBox('没有共同有效收盘日', '所选指数在' + RANGE_LABEL[rangeOf()] + '内没有共同的正收盘价日期，请换区间或减少指数。' + (res.message ? '（' + res.message + '）' : ''));
      cb.innerHTML = emptyBox('无相关性', '缺少共同日期。'); return;
    }
    var colorOf = dict(); st.overlay.forEach(function (c, i) { colorOf[c] = PALETTE[i % PALETTE.length]; });
    var meta = '<p class="chart-meta">共同区间 ' + esc(res.startDate || res.dates[0]) + ' 至 ' + esc(res.endDate || res.dates[res.dates.length - 1]) + '，共 ' + res.dates.length + ' 个共同交易日；' + esc(res.startDate || res.dates[0]) + ' = 100。末值：' +
      res.lines.map(function (l) { var v = l.values[l.values.length - 1]; return '<span style="color:' + (colorOf[l.code] || 'inherit') + '">' + esc(l.name) + ' ' + fmtNum(v, 1) + '</span>'; }).join('，') + '</p>';
    if (!chartsAvailable()) {
      ov.innerHTML = emptyBox('图表库未加载', 'assets/echarts.min.js 不可用。') + meta;
    } else if (!st.open.overlay) {
      ov.innerHTML = meta;
    } else {
      ov.innerHTML = '<div class="chart" id="ovChart" role="img" aria-label="多指数共同起点叠加走势图"></div>' + meta;
      var ch = root.echarts.init(ov.querySelector('#ovChart'));
      st.charts.overlay = ch;
      ch.setOption({
        animation: false,
        color: res.lines.map(function (l) { return colorOf[l.code] || '#5b6b7f'; }),
        grid: { left: 46, right: 16, top: 30, bottom: 52 },
        tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'cross', snap: true, crossStyle: { color: '#718096', type: 'dashed', width: 1 } }, valueFormatter: function (v) { return isNum(v) ? v.toFixed(2) : '—'; } },
        xAxis: { type: 'category', data: res.dates, boundaryGap: false, axisLabel: { color: '#94a3b8' }, axisLine: { lineStyle: { color: '#e2e8f0' } } },
        yAxis: { type: 'value', scale: true, name: '起点=100', nameTextStyle: { color: '#94a3b8' }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#f0f3f7' } } },
        // 不拦截 touchmove 默认动作：配合 CSS touch-action: pan-y，手机竖滑滚动页面
        dataZoom: [{ type: 'inside', preventDefaultMouseMove: false }, { type: 'slider', height: 18, bottom: 10 }],
        series: res.lines.map(function (l) {
          return { name: l.name, type: 'line', data: l.values, showSymbol: false, lineStyle: { width: 1.6 }, emphasis: { focus: 'series' } };
        })
      });
      if (root.PanoChartEdge) root.PanoChartEdge.attach(ch); // 左右轴边距吸附可见区间首末交易日
    }
    // 相关性
    var corr = res.corr;
    if (!corr || !corr.matrix || !corr.codes || corr.codes.length < 2) {
      cb.innerHTML = emptyBox('无相关性', '至少选择 2 只有共同日期的指数。'); return;
    }
    var names = corr.names || corr.codes;
    var th = '<tr><td></td>' + names.map(function (n, j) { return '<th scope="col" title="' + esc(corr.codes[j]) + '">' + esc(n) + '</th>'; }).join('') + '</tr>';
    var trs = corr.matrix.map(function (row, i) {
      return '<tr><th scope="row" title="' + esc(corr.codes[i]) + '">' + esc(names[i]) + '</th>' + row.map(function (v, j) {
        var n = corr.counts && corr.counts[i] ? corr.counts[i][j] : null;
        var c = corrColor(v);
        var label = names[i] + ' 与 ' + names[j] + ' 相关系数 ' + (isNum(v) ? fmtCorr(v) : '无法计算') + '，样本 ' + (n == null ? '—' : n) + ' 周';
        return '<td style="background:' + c.bg + ';color:' + c.fg + '" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + fmtCorr(v) + '<span class="n">n=' + (n == null ? '—' : n) + '</span></td>';
      }).join('') + '</tr>';
    }).join('');
    cb.innerHTML = '<div class="table-wrap" style="border:0" tabindex="0" role="region" aria-label="相关性矩阵，可横向滚动"><table class="corr">' + th + trs + '</table></div>' +
      '<div class="hlegend"><span>-1 负相关</span><span class="gb corr" aria-hidden="true"></span><span>+1 同涨同跌</span><span style="margin-left:auto">“—”= 样本不足 3 周或方差为 0，无法计算</span></div>';
  }

  // ---------------- 渲染 & 事件 ----------------
  function disposeChart(k) {
    if (st.charts[k]) { try { st.charts[k].dispose(); } catch (e) { /* ignore */ } delete st.charts[k]; }
  }
  function disposeAllCharts() { Object.keys(st.charts).forEach(disposeChart); }

  function renderAll(keepFocus) {
    if (!st.container) return;
    var focusKey = keepFocus ? focusSignature() : null;
    disposeAllCharts();
    st.container.innerHTML = '<div class="home">' + headerHTML() + plainCardHTML() + mainLinesHTML() +
      '<h2 class="sec-t">横向比较</h2>' +
      '<div id="rankSlot">' + rankHTML() + '</div>' +
      '<div class="cgrid g2 g2-cross" style="margin-top:12px"><div id="heatSlot">' + heatHTML() + '</div>' + crossHTML() + '</div>' +
      '<div id="ovSlot">' + overlayHTML() + '</div>' +
      '<p id="ovLive" class="visually-hidden" role="status" aria-live="polite"></p></div>';
    drawOverlay();
    restoreFocus(focusKey);
  }
  // 替换提示写进常驻的 live 区域（叠加区整块重绘不会打断朗读）
  function announceOverlay() {
    var live = st.container && st.container.querySelector('#ovLive');
    if (live) live.textContent = st.ovNotice || '';
  }
  function renderRank(keepFocus) {
    var slot = st.container && st.container.querySelector('#rankSlot');
    if (!slot) return;
    var focusKey = keepFocus ? focusSignature() : null;
    slot.innerHTML = rankHTML();
    restoreFocus(focusKey);
  }
  function renderOverlay(keepFocus) {
    var slot = st.container && st.container.querySelector('#ovSlot');
    if (!slot) return;
    var focusKey = keepFocus ? focusSignature() : null;
    disposeChart('overlay');
    slot.innerHTML = overlayHTML();
    drawOverlay();
    restoreFocus(focusKey);
  }
  function focusSignature() {
    var a = document.activeElement;
    if (!a || !st.container || !st.container.contains(a) || !a.getAttribute) return null;
    var act = a.getAttribute('data-action');
    if (!act) return null;
    return { action: act, key: a.getAttribute('data-key'), code: a.getAttribute('data-code') };
  }
  function restoreFocus(sig) {
    if (!sig || !st.container) return;
    var els = st.container.querySelectorAll('[data-action="' + sig.action + '"]');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if ((sig.key == null || e.getAttribute('data-key') === sig.key) && (sig.code == null || e.getAttribute('data-code') === sig.code)) { e.focus(); return; }
    }
    if (els.length) els[0].focus();
  }

  function handleClick(ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t || !st.container.contains(t) || t.tagName === 'SELECT') return;
    var act = t.getAttribute('data-action'), key = t.getAttribute('data-key'), code = t.getAttribute('data-code');
    if (act === 'notes') {
      if (typeof st.opts.onOpenNotes === 'function') st.opts.onOpenNotes();
    } else if (act === 'open-etf' && code) {
      if (typeof st.opts.onSelectEtf === 'function') st.opts.onSelectEtf(code);
      else if (typeof st.opts.onSelect === 'function') st.opts.onSelect(code);
    } else if (act === 'open' && code) {
      if (typeof st.opts.onSelect === 'function') st.opts.onSelect(code);
    } else if (act === 'fav' && code) {
      var next = typeof st.opts.onToggleFavorite === 'function' ? st.opts.onToggleFavorite(code) : null;
      if (Array.isArray(next)) st.opts.favorites = next.slice();
      else {
        var f = (st.opts.favorites || []).slice(), i = f.indexOf(code);
        if (i >= 0) f.splice(i, 1); else f.push(code);
        st.opts.favorites = f;
      }
      renderRank(true);
    } else if (act === 'sort' && key) {
      if (st.sort === key && key !== 'default') st.dir = -st.dir;
      else { st.sort = key; st.dir = defaultDir(key); }
      renderRank(true);
    } else if (act === 'rank-more') {
      st.rankAll = !st.rankAll;
      renderRank(true);
    } else if (act === 'cat' && key) {
      // 色块再次点击同一分类时取消筛选
      var fromHeat = !!(t.classList && t.classList.contains('heat-cell'));
      var fk = fromHeat ? focusSignature() : null;
      st.cat = (fromHeat && st.cat === key) ? 'all' : key;
      renderRank(!fromHeat);
      var hs = st.container.querySelector('#heatSlot');
      if (hs) { hs.innerHTML = heatHTML(); if (fromHeat) restoreFocus(fk); }
    } else if (act === 'range' && key) {
      if (key === rangeOf()) return;
      st.opts.range = key;
      if (typeof st.opts.onRangeChange === 'function') st.opts.onRangeChange(key);
      renderAll(true);
    } else if ((act === 'ov-toggle' || act === 'ov-remove') && code) {
      var selected = st.overlay.indexOf(code);
      if (selected >= 0) {
        st.overlay.splice(selected, 1);
        st.ovNotice = '';
      } else if (act !== 'ov-toggle' || !overlayAdd(code)) return;
      renderOverlay(act === 'ov-toggle');
      announceOverlay();
      if (act === 'ov-remove') {
        var sel = st.container.querySelector('select[data-action="ov-add"]');
        if (sel) sel.focus();
      }
    } else if (act === 'ov-preset' && key) {
      var pick = [];
      if (key === 'default') pick = OVERLAY_DEFAULT.slice();
      else if (key === 'main') pick = MAIN_LINES.map(function (m) { return m.code; });
      else if (key === 'core') pick = st.indices.filter(function (s) { return s.category === '核心宽基'; }).map(function (s) { return s.code; });
      else if (key === 'fav') pick = (st.opts.favorites || []).slice();
      else if (key.indexOf('g:') === 0) {
        var g = COMPARE_GROUPS[+key.slice(2)];
        pick = g ? g.codes.filter(function (c) { return hasPrice(findByCode(st.indices, c)); }) : [];
      }
      pick = pick.filter(function (c) { return findByCode(st.indices, c); });
      st.ovNotice = pick.length > MAX_OVERLAY ? '同时最多 ' + MAX_OVERLAY + ' 只：只取了前 ' + MAX_OVERLAY + ' 只（共 ' + pick.length + ' 只）。' : '';
      st.overlay = pick.slice(0, MAX_OVERLAY);
      renderOverlay(true);
      announceOverlay();
    }
  }
  // toggle 不冒泡，用捕获监听；叠加图要在块打开后（有宽度）才画
  function handleToggle(ev) {
    var t = ev.target, key = t && t.getAttribute ? t.getAttribute('data-fold') : null;
    if (!key || !!st.open[key] === !!t.open) return;
    st.open[key] = !!t.open;
    if (key === 'overlay' && t.open) drawOverlay();
  }
  function handleChange(ev) {
    var t = ev.target;
    if (!t || t.getAttribute('data-action') !== 'ov-add') return;
    if (!overlayAdd(t.value)) return;
    renderOverlay(false);
    announceOverlay();
    var sel = st.container.querySelector('select[data-action="ov-add"]');
    if (sel && !sel.disabled) sel.focus();
  }

  function render(container, indices, options) {
    dispose();
    st.container = container;
    st.indices = Array.isArray(indices) ? indices.filter(function (s) { return s && s.code; }) : [];
    st.opts = {};
    var o = options || {};
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) st.opts[k] = o[k];
    st.opts.favorites = Array.isArray(o.favorites) ? o.favorites.slice() : [];
    if (!RANGE_LABEL[st.opts.range]) st.opts.range = DEFAULT_RANGE;
    st.ovNotice = '';   // 替换提示只在当次操作后显示，重新进入首页时不残留
    st.onClick = handleClick; st.onChange = handleChange;
    container.addEventListener('click', st.onClick);
    container.addEventListener('change', st.onChange);
    container.addEventListener('toggle', handleToggle, true);
    st.onResize = function () {
      clearTimeout(st.resizeTimer);
      st.resizeTimer = setTimeout(function () {
        Object.keys(st.charts).forEach(function (k) { try { st.charts[k].resize(); } catch (e) { /* ignore */ } });
      }, 120);
    };
    root.addEventListener('resize', st.onResize);
    renderAll(false);
  }

  function dispose() {
    disposeAllCharts();
    clearTimeout(st.resizeTimer);
    if (st.onResize) root.removeEventListener('resize', st.onResize);
    if (st.container) {
      if (st.onClick) st.container.removeEventListener('click', st.onClick);
      if (st.onChange) st.container.removeEventListener('change', st.onChange);
      st.container.removeEventListener('toggle', handleToggle, true);
      st.container.innerHTML = '';
    }
    st.container = null; st.onClick = st.onChange = st.onResize = null;
  }

  root.PanoHome = {
    render: render,
    dispose: dispose,
    // 供 app.js 复用的展示工具（非契约接口）
    util: { esc: esc, isNum: isNum, fmtNum: fmtNum, fmtPct: fmtPct, fmtYi: fmtYi, cls: cls, lastValid: lastValid, latestQuote: latestQuote },
    CATEGORIES: CATEGORIES.slice(),
    MAIN_LINES: MAIN_LINES.map(function (m) { return m.code; })
  };
})(typeof window !== 'undefined' ? window : this);
