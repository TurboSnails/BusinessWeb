<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>周末比特币反弹 · L-414</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f7f3;color:#182e37;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:auto;padding:26px 18px 45px}
nav,.options,.buttons,.line{display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
nav,small,.note,label{font-size:.88rem;color:#465e67}
nav{border-bottom:1px solid #c3cdcc;padding-bottom:14px}
a{color:#0a6563;text-underline-offset:4px}
h1{font-size:clamp(1.38rem,5.5vw,2rem);line-height:1.32;margin:26px 0 10px}
h2{font-size:1.04rem;margin:0 0 16px}
p{margin:8px 0 20px}
button,select{font:inherit;font-size:.95rem;padding:9px 15px;border:1px solid #bccbce;color:inherit;background:white;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#1c4d57;color:white;border-color:#1c4d57}
select{color:#182e37;max-width:100%}
label{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
section{background:white;border:1px solid #d5dedd;border-radius:12px;padding:clamp(15px,3vw,26px);margin:16px 0}
.line{margin-bottom:5px}
.track{background:#eef2f1;height:12px;position:relative}
.track:after{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid #56727a}
.bar{position:absolute;top:0;bottom:0;background:#007665}
.bar.neg{background:#b44724}
.item{margin-bottom:16px}
#comparison{display:block;font-size:1.25rem;padding:12px 0 4px;border-top:1px solid #d5dedd}
#detail{margin-bottom:0}
#method{border-left:3px solid #1c4d57;padding:0 0 0 12px;margin:22px 0}
@media(max-width:500px){main{padding:18px 12px}.buttons,label{width:100%}.buttons button,select{flex:auto;padding:9px 5px}.item .line{font-size:.9rem}}
</style>
<style>
.track:after{display:none}
.bar{background:#b44724}
#risk{font-size:clamp(2.1rem,6vw,2.8rem);font-weight:700;color:#953c1d}
#miss{display:block;color:#465e67}
#when{margin-bottom:8px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:12px 24px;padding:16px 0;border-top:1px solid #d5dedd;margin:16px 0 0}
.facts b{display:block;font-size:1.18rem}
</style>
<style>
#mean{font-size:2.2rem}
.track{height:14px;border-radius:4px}
.bar{background:#136d68}
#period,#case{min-width:125px}
#foot{margin-bottom:0}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-414 · BTC / USD</span></nav>
<h1>周末下跌后，碰到旧价格就能赚钱吗？</h1>
<p>用芝加哥时间周五 16 点前的现货成交价作参考。周日 17 点跌超 2% 时，等五分钟买入，持有 24 小时。途中回到旧价也按原计划退出。</p>
<div class="options">
<label>样本<select id="period"><option value="full">2018 至 2025 年</option><option value="early">2018 至 2021 年</option><option value="late">2022 至 2025 年</option></select></label>
<label>情景<select id="case"><option value="main">原交易假设</option><option value="cost2x">交易成本翻倍</option><option value="late">进出各晚五分钟</option></select></label>
</div>
<section aria-live="polite">
<h2 id="count"></h2>
<strong id="mean"></strong> <small>平均净收益</small>
<p id="compare"></p>
<div id="bars"></div>
<p id="foot"></p>
</section>
<section>
<h2>从 1,000 美元开始，逐笔全额复投</h2>
<div class="facts" aria-live="polite">
<div><small>期末余额</small><b id="end"></b></div>
<div><small>按平仓净值算的最大回撤</small><b id="draw"></b></div>
<div><small>最差单笔持仓低价净收益</small><b id="low"></b></div>
<div><small>固定千美元交易超量笔数</small><b id="thin"></b></div>
</div>
</section>
<p class="note">每段单独起算，现金零息。超量指买卖至少一侧超过五分钟成交量的 1%。基准情景每边按手续费 0.40%、滑点 0.05% 计算。采用固定时钟和现货价格，不代表实际期货缺口、成交或未来收益。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const pct=x=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+'%'
function render(){
 const r=data[el('case').value][el('period').value]
 el('count').textContent=r.n+' 个信号 · '+r.traded+' 笔成交'
 el('mean').textContent=pct(r.mean)
 el('mean').style.color=r.mean<0?'#96371d':'#006657'
 el('compare').textContent='不计交易成本，平均每笔 '+pct(r.gross)+'。'
 el('bars').innerHTML=[['盘中触及旧价',r.hit],['触及且退出时盈利',r.recoveredWin],['全部盈利交易',r.wins]].map(([label,n])=>'<div class="item"><div class="line"><span>'+label+'</span><b>'+n+' 笔</b></div><div class="track"><div class="bar" style="width:'+n*100/r.n+'%"></div></div></div>').join('')
 el('foot').textContent='有 '+r.recoveredLoss+' 笔曾触及旧价，按时卖出仍然净亏。各行均以全部信号为分母，不能相加。'
 el('end').textContent=r.ending.toFixed(2)+' 美元'
 el('draw').textContent=pct(r.dd)
 el('low').textContent=pct(r.worstLow)
 el('thin').textContent=r.thin+' 笔'
}
el('period').onchange=el('case').onchange=render
render()
</script>
</html>
