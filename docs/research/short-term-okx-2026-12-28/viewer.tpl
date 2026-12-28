<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>高资金费的十日配对 · 三所复核 L-340</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f6f6;color:#162f42;font:16px/1.65 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:860px;margin:auto;padding:24px 4% 72px}
header,.line,nav,.ends{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
header,small,.ends,footer{font-size:14px;color:#475f6d}
a{color:#195977;text-underline-offset:4px}
h1{font-size:clamp(22px,4vw,32px);margin:22px 0 8px;line-height:1.4}
h2{font-size:19px;margin:0}
p{margin:8px 0 16px}
button,select{color:inherit;font:inherit;font-size:15px;background:white;border:1px solid #96abb1;border-radius:6px;min-height:42px;padding:4px 14px;cursor:pointer;max-width:100%}
button[aria-pressed=true]{color:white;background:#12394d;border-color:#12394d}
:focus-visible{outline:3px solid #aa592d;outline-offset:3px}
section{background:white;padding:20px 4%;margin:16px 0;border-top:3px solid #234b62}
#lead{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid #b2c6cc;margin:20px 0 8px;padding-top:14px}
#lead b{display:block;font-size:clamp(18px,4vw,28px)}
#lead div:last-child{text-align:right}
#lead div:nth-child(2){text-align:center}
svg{display:block;width:100%;margin-top:15px}
#pnl{font-size:22px}
#caption{background:#eef5f6;padding:12px;font-size:15px}
.pos{color:#006f62}.neg{color:#ab4424}
table{width:100%;text-align:right;border-collapse:collapse;margin:12px 0}
th,td{border-bottom:1px solid #d8e2e6;font-size:15px;padding:9px 0}
th{font-weight:500;color:#476273}
th:first-child,td:first-child{text-align:left}
.track{height:10px;margin:6px 0 0;background:linear-gradient(to right,transparent 49.6%,#879ea9 49.6% 50.4%,transparent 50.4%),#eef2f4}
.track div{height:100%}
.entry{display:grid;grid-template-columns:23% 1fr 1fr 1fr;gap:3%;padding:12px 0;align-items:center;text-align:right;border-bottom:1px solid #dbe4e7}
.entry span:first-child{text-align:left}
.entry small{display:block}
.entry b{font-weight:600}
#venues{margin-bottom:14px}
@media(max-width:520px){main{padding:15px 3% 48px}section{padding:14px 3%}body{font-size:15px}th,td,.entry,.ends,small{font-size:13px}#lead small{font-size:12px}.entry{gap:2%;grid-template-columns:25% 1fr 1fr 1fr}#lead b{font-size:17px}button,select{padding:4px 8px}h2{font-size:17px}#caption{font-size:14px}}
</style>
<main>
<header><a href="RESULTS.md">← 回测报告</a><span>L-340　/　2022.03 — 2026.11</span></header>
<h1>高资金费的收益，账户能拿到多少？</h1>
<p>在 OKX 买现货、卖等量永续，持有十天。每天都能算一次信号收益，但同一笔钱要等平仓后的次日才能再用。</p>
<div class="line"><nav aria-label="币种"><button data-coin="BTC">BTC</button><button data-coin="ETH">ETH</button></nav><small>初始 10,000 USDT · 模拟账户</small></div>
<div id="lead" aria-live="polite"></div>
<section>
<div class="line"><h2>累计盈亏</h2><label>口径 <select id="mode"><option value="pnl">原模拟成交</option><option value="after4">扣年化 4% 占款</option><option value="lag">永续腿晚五分钟</option><option value="proxy">全部按分钟估价</option><option value="worst">窗内最不利成交</option></select></label></div>
<div class="line"><b id="pnl" aria-live="polite"></b><small>按平仓笔次排列</small></div>
<svg role="img" aria-label="逐笔累计盈亏曲线，虚线表示盈亏平衡" viewBox="0 0 660 174"></svg>
<div class="ends"><span id="first"></span><span id="last"></span></div>
<p id="caption"></p>
<small>切换只改变上图，保留原订单数量。最不利成交取买入窗最高价、卖出窗最低价。下表始终为原模拟账户，单位为 USDT。</small>
<table><thead><tr><th>入场年</th><th>信号</th><th>开仓</th><th>累计盈亏</th></tr></thead><tbody id="years"></tbody></table>
</section>
<section>
<h2>同日触发的平台越多，净收益越高吗？</h2>
<p id="sample"></p>
<div id="venues"></div>
<small>每列先看该所是否触发，再数同日触发的交易所。上行是十日净均，单位为基点，下行是天数。仅三所同日触发的一行使用完全相同的日期。横条以零为中心，左右界为 ±16 基点。</small>
</section>
<section>
<h2>这些信号里，有几笔能开仓？</h2>
<table><thead><tr><th>触发所数</th><th>信号</th><th>开仓</th><th>盈亏（USDT）</th></tr></thead><tbody id="attribution"></tbody></table>
<p id="takeaway"></p>
<small>表中交易均按 OKX 自己的信号模拟。按其他交易所的情况事后分解，不能把其中一行当成单独交易规则的业绩。</small>
</section>
<footer>两币均未通过观察门槛。同一市场周期下的换所复核不具备独立留出期。历史报价无法证明双腿能同步成交。</footer>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
const signed=v=>(v<0?'−':v>0?'+':'')+Math.abs(v).toFixed(2), tone=v=>v<0?'neg':'pos'
let coin='BTC'
function path(){
 const r=data[coin], a=[0]
 for(const v of r.paths[$('mode').value])a.push(a.at(-1)+v)
 const lo=Math.min(...a),hi=Math.max(...a),y=v=>160-(v-lo)*146/(hi-lo||1)
 const pts=a.map((v,i)=>[8+644*i/(a.length-1),y(v)])
 const color=a.at(-1)>=0?'#007869':'#b2502e'
 document.querySelector('svg').innerHTML='<path d="M4 '+y(0)+'H656" stroke="#637b89" stroke-width="2" stroke-dasharray="5 6"/><polyline fill="none" stroke="'+color+'" stroke-width="3.5" points="'+pts.map(p=>p.join(',')).join(' ')+'"/>'+pts.map(([x,b],i)=>'<circle cx="'+x+'" cy="'+b+'" r="4" fill="'+color+'"><title>第 '+i+' 笔后 '+signed(a[i])+' USDT</title></circle>').join('')
 $('first').textContent='首笔入场 '+r.dates[0]
 $('last').textContent='末笔入场 '+r.dates.at(-1)
 $('pnl').className=tone(a.at(-1))
 $('pnl').textContent=signed(a.at(-1))+' USDT'
 $('caption').textContent=r.full.n+' 笔中有 '+r.paths[$('mode').value].filter(v=>v>0).length+' 笔盈利。累计盈亏最高 '+signed(hi)+'，最低 '+signed(lo)+' USDT，均按平仓后计算。'
}
function table(obj){
 return Object.entries(obj).map(([k,g])=>'<tr><td>'+k+'</td><td>'+g.signals+'</td><td>'+g.orders+'</td><td class="'+tone(g.net)+'">'+signed(g.net)+'</td></tr>').join('')
}
function draw(){
 const r=data[coin]
 for(const b of document.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.coin===coin))
 $('lead').innerHTML=[['触发天数',r.base.n],['十日净均（基点）',signed(r.base.mean*10000)],['模拟开仓',r.full.n+' 笔']].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
 path()
 $('years').innerHTML=table(r.years)
 $('sample').textContent='三所都有完整报价的 '+r.matched.toLocaleString('zh-CN')+' 个起点，分别在原交易所买入和平仓。'
 $('venues').innerHTML='<div class="entry"><span>同日触发</span><span>OKX</span><span>Binance</span><span>Bybit</span></div>'+[1,2,3,0].map(i=>'<div class="entry"><span>'+['本所未触发','仅本所','两所','三所'][i]+'</span>'+Object.values(r.venues).map(v=>{
 const x=v[i].unit*10000,w=Math.min(50,Math.abs(x)*50/16)
 return '<span><b class="'+tone(x)+'">'+signed(x)+'</b><small>'+v[i].n+' 天</small><div class="track"><div style="width:'+w+'%;margin-left:'+(x<0?50-w:50)+'%;background:'+(x<0?'#b2502e':'#007869')+'"></div></div></span>'
 }).join('')+'</div>').join('')
 $('attribution').innerHTML=table(r.ledger)
 $('takeaway').textContent='三所同时触发 '+r.ledger[3].signals+' 天，原账户只在其中 '+r.ledger[3].orders+' 天开仓。所有触发日中，共有 '+r.skipped.signals+' 天因持仓或当天退出而跳过。'
}
for(const b of document.querySelectorAll('button'))b.onclick=()=>{coin=b.dataset.coin;draw()}
$('mode').onchange=path
draw()
</script></html>
