/* 指数全景 · 数据包无损压缩（PanoPack）
 *
 * 发布到站点的 data-bundle.js 超过 Cloudflare Pages 单文件上限（25 MiB），主要是逐日写出的大量 null 和日期字符串。
 * 发布时压缩、页面加载时还原，还原结果与原数据包逐值一致：
 *   - 日期轴 d → [首日, 相邻日期的间隔天数…]；
 *   - 13 个字段 → [首个非空观测的下标, 首个到最后一个非空观测之间的原值]，首尾 null 不再逐个写出，中间 null 原样保留；
 *     整列全空的字段不写。
 * 其他键（来源、覆盖、警告、未知字段等）原样保留。源目录与 Python 管线仍读写原格式 window.PANO_DATA={...};
 * 只有 scripts/index-panorama-sync.mjs 发布到 public/index-panorama 的那份是压缩格式：
 *   window.PANO_DATA=PanoPack.unpack({...});
 * 浏览器里本文件须在 data-bundle.js 之前加载；源目录直接打开 index.html 时读到原格式，本文件不起作用。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PanoPack = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FIELDS = ['price', 'chg', 'pe', 'pb', 'dy', 'mcap', 'amt', 'turn', 'eps', 'roe', 'bps', 'volume', 'np'];
  var DAY = 86400000;
  var ISO = /^\d{4}-\d{2}-\d{2}$/;
  var PREFIX = 'window.PANO_DATA=PanoPack.unpack(';

  function toMs(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function iso(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function assign(to, from) { for (var k in from) if (Object.prototype.hasOwnProperty.call(from, k)) to[k] = from[k]; return to; }

  function packDates(code, d) {
    var gaps = [];
    for (var i = 0; i < d.length; i++) {
      if (!ISO.test(d[i]) || iso(toMs(d[i])) !== d[i]) throw new Error(code + ' 日期不是 ISO 格式：' + d[i]);
      if (i) {
        var g = (toMs(d[i]) - toMs(d[i - 1])) / DAY;
        if (!(g >= 1)) throw new Error(code + ' 日期未严格升序：' + d[i - 1] + ' → ' + d[i]);
        gaps.push(g);
      }
    }
    return [d[0], gaps];
  }

  function pack(data) {
    var out = assign({}, data);
    out.packed = 1;
    out.indices = data.indices.map(function (s) {
      var n = s.d.length, o = {}, cols = {};
      Object.keys(s).forEach(function (k) {
        var v = s[k];
        if (k === 'd') return;
        if (FIELDS.indexOf(k) >= 0 && Array.isArray(v) && v.length === n) {
          var i = 0, j = n;
          while (i < j && v[i] === null) i++;
          while (j > i && v[j - 1] === null) j--;
          if (i < j) cols[k] = [i, v.slice(i, j)];
          return;
        }
        o[k] = v;
      });
      o.pd = packDates(s.code, s.d);
      o.pc = cols;
      o.pf = FIELDS.filter(function (f) { return Array.isArray(s[f]) && s[f].length === n; });
      return o;
    });
    return out;
  }

  function unpack(p) {
    var out = assign({}, p);
    delete out.packed;
    out.indices = p.indices.map(function (o) {
      var d = [o.pd[0]], t = toMs(o.pd[0]);
      for (var i = 0; i < o.pd[1].length; i++) { t += o.pd[1][i] * DAY; d.push(iso(t)); }
      var s = {};
      Object.keys(o).forEach(function (k) { if (k !== 'pd' && k !== 'pc' && k !== 'pf') s[k] = o[k]; });
      s.d = d;
      o.pf.forEach(function (f) {
        var col = new Array(d.length), c = o.pc[f];
        for (var j = 0; j < d.length; j++) col[j] = null;
        if (c) for (var m = 0; m < c[1].length; m++) col[c[0] + m] = c[1][m];
        s[f] = col;
      });
      return s;
    });
    return out;
  }

  function packedText(data) { return PREFIX + JSON.stringify(pack(data)) + ');\n'; }

  return { pack: pack, unpack: unpack, packedText: packedText, PREFIX: PREFIX, FIELDS: FIELDS.slice() };
});
