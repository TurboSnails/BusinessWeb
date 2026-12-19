/*
 * 指数全景 · 顶栏「资金」入口地址。
 * index.html 里写的是部署处的同源地址：BusinessWeb 站内是 ../lab/etf-flow（ETF 资金净流入），
 * 资金观测台挂在 /index-panorama/ 下时是 ../fund.html#/fund/market。挂在 /index-panorama/ 下时这里不改写，
 * 线上不会出现 localhost。
 * 只有本机单独打开时——file://，或 localhost / 127.0.0.1 上不在 /index-panorama/ 下（如 http.server 8765）——
 * 才改成本机资金观测台的默认地址 http://127.0.0.1:8766/fund.html#/fund/market。
 * 普通 script 与 CommonJS（module.exports = {resolve, LOCAL_FUND_URL}）双用，无依赖；同标签页打开，不加 target。
 */
(function (root) {
  'use strict';
  var LOCAL_FUND_URL = 'http://127.0.0.1:8766/fund.html#/fund/market';
  var MOUNT_RE = /\/index-panorama(\/|$)/;
  var LOOPBACK_RE = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i;

  // 返回要改成的地址；null 表示保留页面里写的同源地址。
  function resolve(loc) {
    if (!loc) return null;
    if (String(loc.protocol || '').toLowerCase() === 'file:') return LOCAL_FUND_URL;
    if (MOUNT_RE.test(String(loc.pathname || ''))) return null;
    return LOOPBACK_RE.test(String(loc.hostname || '')) ? LOCAL_FUND_URL : null;
  }

  var api = { LOCAL_FUND_URL: LOCAL_FUND_URL, resolve: resolve };
  if (typeof module === 'object' && module && module.exports) { module.exports = api; return; }
  var link = root.document && root.document.getElementById('fundLink');
  var href = link ? resolve(root.location) : null;
  if (href) link.setAttribute('href', href);
})(typeof window !== 'undefined' ? window : this);
