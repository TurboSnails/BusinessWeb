"""Build a self-contained Chinese viewer from the published L-390 aggregates."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
HTML = r'''<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>议息间隔的五日收益差 · L-390</title>
<style>
* { box-sizing:border-box }
body { margin:0; background:#f5f6f2; color:#182e40; font:16px/1.55 system-ui,sans-serif; font-variant-numeric:tabular-nums }
main { max-width:800px; margin:auto; padding:clamp(14px,4vw,34px) }
header,.row,.axis { display:flex; justify-content:space-between; align-items:baseline; gap:6px }
header { font-size:14px; padding-bottom:12px; border-bottom:1px solid #bac7cb }
a { color:#135c72; text-underline-offset:3px }
h1 { margin:20px 0 6px; font-size:clamp(22px,4vw,32px); line-height:1.3 }
h2 { font-size:19px; margin:0 }
p { margin:6px 0 }
.note,.axis,small,header { color:#455967 }
.note,small,.axis { font-size:14px }
nav { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; margin:16px 0 }
button { border:1px solid #a1b4ba; background:white; color:#193b51; font:inherit; font-weight:650; min-height:44px; border-radius:5px; padding:0 3px; cursor:pointer }
button:hover { border-color:#14374d }
button[aria-pressed=true] { background:#14374d; color:white; border-color:#14374d }
button:focus-visible { outline:3px solid #a44415; outline-offset:2px }
section { background:white; border-radius:8px; border:1px solid #d0dadd; padding:clamp(12px,3vw,26px) }
.summary { display:grid; grid-template-columns:repeat(3,1fr); margin:12px 0 18px; border-bottom:1px solid #d8dfe0; padding-bottom:14px; text-align:center }
.summary strong { display:block; font-size:clamp(18px,4vw,26px) }
.summary div+div { border-left:1px solid #d8dfe0 }
.axis span { width:25%; text-align:center }
.axis span:first-child { width:12.5%; text-align:left }
.axis span:last-child { width:12.5%; text-align:right }
.period { margin-top:14px }
.positive { color:#006752 }
.negative { color:#a43a12 }
.track { position:relative; height:21px; margin:5px 0; background:#eff2f3 }
.track::after { content:""; position:absolute; left:50%; top:-3px; bottom:-3px; width:1px; background:#233948 }
.bar { position:absolute; top:3px; bottom:3px; background:currentColor }
footer { margin-top:14px }
@media(max-width:420px) {
 body { font-size:15px }
 small,.note,.axis { font-size:13px }
 .row small { display:block }
}
</style>
<main>
<header><a href="RESULTS.md">← 回测报告</a><span>L-390 · 美股</span></header>
<h1>议息后隔周买入，能跑赢前五天吗？</h1>
<p>2022 年以来，四只 ETF 均落后。全期四项检验均未过观察线。</p>
<nav aria-label="切换基金">
<button type="button" data-symbol="SPY" aria-pressed="true">SPY</button>
<button type="button" data-symbol="QQQ" aria-pressed="false">QQQ</button>
<button type="button" data-symbol="IWM" aria-pressed="false">IWM</button>
<button type="button" data-symbol="OEF" aria-pressed="false">OEF</button>
</nav>
<section aria-live="polite" aria-atomic="true">
<h2 id="fund"></h2>
<p id="range" class="note"></p>
<div class="summary">
<div><small>五日净均</small><strong id="net"></strong></div>
<div><small>前五日毛均</small><strong id="ref"></strong></div>
<div><small>平均差额</small><strong id="diff"></strong></div>
</div>
<h2>各时期平均差额</h2>
<p class="note">每笔五日净收益减去前五日毛收益，单位为基点。</p>
<div class="axis" aria-hidden="true"><span>−80</span><span>−40</span><span>0</span><span>+40</span><span>+80</span></div>
<div id="periods"></div>
</section>
<footer class="note">
<p>每次预定议息声明后，第 8 和第 18 个交易日收盘分别买入，持有五个交易日。买卖各扣 5 基点。100 基点等于 1%。</p>
<p>按声明年份分段，交易日计数跳过休市日。各基金共用交易日期，按声明年聚类，四项单侧检验做 Holm 校正。历史探索未验证实际成交。</p>
</footer>
<noscript>请启用 JavaScript，或打开上方回测报告查看全部数据。</noscript>
</main>
<script>
const data = __DATA__
const names = {SPY:'标普 500', QQQ:'纳指 100', IWM:'罗素 2000', OEF:'标普 100'}
const el = id => document.getElementById(id)
const fmt = value => (value < 0 ? '−' : '+') + Math.abs(value).toFixed(2)
const buttons = document.querySelectorAll('[data-symbol]')
function render(symbol) {
  const s = data[symbol]
  buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.symbol === symbol)))
  el('fund').textContent = symbol + ' · ' + names[symbol]
  el('range').textContent = '2002.01–2026.11 · ' + s.n + ' 笔 · Holm p = ' + s.holm.toFixed(3)
  for (const key of ['net','ref','diff']) el(key).textContent = fmt(s[key])
  el('periods').innerHTML = Object.entries(s.byPeriod).map(([period,row]) => {
    const positive = row.diff >= 0
    const tone = positive ? 'positive' : 'negative'
    const width = Math.abs(row.diff) / 160 * 100
    return `<div class="period" data-period="${period}">
      <div class="row"><span>${period.replace('-', '–')} <small>${row.n} 笔</small></span>
      <strong class="${tone}">${positive ? '领先' : '落后'} ${Math.abs(row.diff).toFixed(2)}</strong></div>
      <div class="track" aria-hidden="true"><div class="bar ${tone}" style="${positive ? 'left' : 'right'}:50%;width:${width}%"></div></div>
      <div class="note">净均 ${fmt(row.net)} · 前五日毛均 ${fmt(row.ref)}</div>
    </div>`
  }).join('')
}
buttons.forEach(b => b.addEventListener('click', () => render(b.dataset.symbol)))
render('SPY')
</script>
</html>
'''


def build():
    stats = json.loads((HERE / "results.json").read_text())["stats"]
    assert list(stats) == ["SPY", "QQQ", "IWM", "OEF"]
    data = {}
    for sym, row in stats.items():
        assert not row["observe"]
        assert all(abs(p["diff"]) <= 80 for p in row["byPeriod"].values())
        assert row["byPeriod"]["2022-2026"]["diff"] < 0
        data[sym] = {key: row[key] for key in ("n", "net", "ref", "diff", "holm", "byPeriod")}
    (HERE / "viewer.html").write_text(HTML.replace("__DATA__", json.dumps(data, allow_nan=False)))


if __name__ == "__main__":
    build()
