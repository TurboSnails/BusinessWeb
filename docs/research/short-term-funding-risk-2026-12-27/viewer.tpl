<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>高资金费交易的年度盈亏｜BCH 与 XRP</title>
<style>
*{box-sizing:border-box}
body{margin:auto;max-width:850px;padding:clamp(16px,5vw,44px);background:#fcfbf6;color:#173444;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:#02695f;text-underline-offset:4px}
h1{font:700 clamp(24px,4vw,36px)/1.4 "Songti SC",serif;margin:24px 0 10px;text-wrap:balance}
p{margin:8px 0 18px}
nav,.controls,.total,.row,header{display:flex;align-items:center;gap:12px}
nav{justify-content:space-between;font-size:14px;padding-bottom:14px;border-bottom:1px solid #cbd4d0}
.controls{flex-wrap:wrap;border-block:1px solid #8eaaa6;padding:16px 0;gap:10px}
select{font:inherit;max-width:100%;height:44px;background:white;border:1px solid #8ea2a4;border-radius:4px;color:inherit;padding:0 10px}
label{display:flex;gap:6px;align-items:center;min-height:44px}
input{width:18px;height:18px;accent-color:#02695f}
:focus-visible{outline:3px solid #994510;outline-offset:3px}
header{justify-content:space-between;margin:16px 0;flex-wrap:wrap}
strong{font-size:26px}
.row{height:46px;border-top:1px solid #d7e0dd;gap:8px}
.plot{flex:1;position:relative;background:#edf1eb;height:16px}
.plot:before{position:absolute;content:"";left:50%;height:22px;top:-3px;border-left:1px solid #526a73}
i{position:absolute;height:100%;background:#02695f}
.neg{background:#994510}
b{min-width:96px;text-align:right}
small{color:#526771;font-size:14px}
.row small{min-width:44px;text-align:right}
footer{margin-top:20px;border-top:1px solid #8eaaa6;color:#526771;font-size:14px;padding-top:12px}
#note{min-height:46px;font-size:14px}
@media(max-width:500px){.controls{gap:4px}select{width:100%}.row{gap:4px}b{min-width:78px;font-size:14px}.row small{min-width:36px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><a href="../short-term-funding-2026-12-27/RESULTS.md">BTC 与 ETH 原研究</a></nav>
<h1>扣除成本后，哪年还赚钱？</h1>
<p>每个账户起始 10,000 USDT。按开仓年汇总模拟订单，每笔持有十个自然日，持仓期间跳过新信号。</p>
<div class="controls">
<select id="coin" aria-label="品种"><option>BCH</option><option>XRP</option></select>
<select id="mode" aria-label="成交和成本假设">
<option value="pnl">正常成交</option>
<option value="double">手续费与滑点翻倍</option>
<option value="delay">进出均晚一小时</option>
<option value="normal4">正常成交，扣 4% 年化占款</option>
<option value="cap">按五分钟成交量的 1% 限量</option>
<option value="charged">限量并扣 4% 年化占款</option>
</select>
<label><input id="late" type="checkbox">只看 2023 年起</label>
</div>
<section aria-live="polite">
<header><span id="count"></span><strong id="total"></strong></header>
<div id="chart"></div>
<p id="note"></p>
<small id="best"></small>
</section>
<footer>中线为零，左侧亏损，右侧盈利。刻度按当前选择调整。近期只取原账户对应订单，未重设本金。两币在同一市场多次同时触发，盈亏不可直接相加。</footer>
</main>
<script>
const books=__BOOKS__
const el=id=>document.getElementById(id)
const amount=n=>(n>0?'+':n<0?'−':'')+Math.abs(n).toFixed(2)
const sum=(rows,field)=>rows.reduce((s,r)=>s+r[field],0)
function show(){
 const c=el('coin').value, field=el('mode').value, first=el('late').checked?2023:2020
 const orders=books[c].filter(r=>Number(r.date.slice(0,4))>=first)
 const total=sum(orders,field)
 const years=Array.from({length:2027-first},(_,i)=>{
 const y=i+first, part=orders.filter(r=>r.date.startsWith(String(y)))
 return {y,n:part.length,p:sum(part,field)}
 })
 const scale=Math.max(...years.map(r=>Math.abs(r.p)))
 el('count').textContent=c+'　'+orders.length+' 笔累计盈亏'
 el('total').textContent=amount(total)+' USDT'
 el('chart').innerHTML=years.map(r=>{
 const size=scale?Math.abs(r.p)/scale*50:0
 return '<div class="row"><span>'+r.y+'</span><small>'+r.n+' 笔</small><div class="plot" aria-hidden="true"><i class="'+(r.p<0?'neg':'')+'" style="left:'+(r.p<0?50-size:50)+'%;width:'+size+'%"></i></div><b>'+amount(r.p)+'</b></div>'
 }).join('')
 const best=orders.reduce((a,b)=>a[field]>b[field]?a:b)
 el('note').textContent='移除 '+best.date+' 开仓的最赚钱一笔，剩余 '+amount(total-best[field])+' USDT。此处只做归因，不重排交易。'
 el('best').textContent=(field==='cap'||field==='charged')?'按原订单量限制成交。开仓只用首个窗口，退出可分批，双方均以较小一腿成交量的 1% 为限。':'两腿假设按五分钟成交均价同步成交，扣除手续费与滑点。未模拟真实挂单队列。'
}
for(const id of ['coin','mode','late'])el(id).onchange=show
show()
</script>
</html>
