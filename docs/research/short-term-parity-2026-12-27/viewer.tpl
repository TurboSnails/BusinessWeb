<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>股指期货与合成期货的三腿价差 · L-308</title>
<style>
*{box-sizing:border-box}
body{margin:auto;padding:30px 24px;max-width:970px;background:#eff4f5;color:#14354d;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
h1,h2,p{margin:0}
h1{font-size:clamp(23px,4vw,35px);letter-spacing:-.02em}
h2{font-size:19px}p{margin:6px 0 14px}
a{color:#07645c;text-underline-offset:4px}
main{background:white;border-radius:14px;padding-bottom:10px}
header{padding:22px 24px;background:#14354d;border-radius:14px 14px 0 0;color:white}
nav{display:flex;gap:10px;align-items:center}
select,button{font:inherit;color:inherit;cursor:pointer;border-radius:6px;padding:7px 10px;border:1px solid #b2c3cb;background:white}
select{color:#14354d;min-width:0;flex:1}
button{background:transparent;font-size:14px}
:focus-visible{outline:3px solid #dc8b39;outline-offset:2px}
#headline{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 18px;justify-content:space-between;margin-top:16px}
#net{font-size:clamp(24px,4vw,34px);line-height:1.3}
#headnote{font-size:14px;color:#daebef;margin:6px 0 0}
#legs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
article{padding:18px 22px;border-bottom:1px solid #dae5e9}
article+article{border-left:1px solid #dae5e9}
.title{display:flex;align-items:center;justify-content:space-between}
.title b{color:#087064;font-size:14px}
.title b.fail{color:#a34a23}
code{font-size:14px;color:#4a6679}
dl{margin:10px 0 0;font-size:15px}
dl div{display:flex;justify-content:space-between}
dd{margin:0;font-weight:600}
section{padding:14px 24px}
#detail{font-size:15px}
#detail p{margin:0}
#detail strong{color:#9b421e}
#compare{border-top:6px solid #eff4f5}
table{border-collapse:collapse;width:100%;text-align:right;font-size:15px}
th,td{padding:8px 4px;border-bottom:1px solid #dfe7ea}
th{font-weight:500;font-size:14px;color:#476276}
th:first-child,td:first-child{text-align:left}
tr.active{background:#e1f5ef}
td button{font-size:inherit;padding:4px;color:#08645c;text-decoration:underline;text-underline-offset:3px;border:0}
#compare p,footer{font-size:14px;color:#476276}
footer{padding:12px 8px}
@media(max-width:670px){
 body{padding:16px 10px;font-size:14px}
 nav{gap:6px;flex-wrap:wrap}
 nav select{flex-basis:100%;order:-1;width:100%}
 nav button{flex:1}
 header,section{padding:14px 11px}
 h2{font-size:17px}
 #legs{grid-template-columns:100%}
 article{padding:10px 12px}
 article+article{border-left:0}
 code{font-size:13px}
 dl{margin:4px 0 0;font-size:13px;display:grid;grid-template-columns:1fr 1fr;gap:2px 14px}
 #detail,#headnote,#compare p,footer{font-size:13px}
 th,td{font-size:13px;padding:6px 2px}
 td button{padding:5px 0}
}
@media(max-width:375px){th,td{font-size:12px}#compare{padding:12px 5px}dl{gap:2px 6px}}
</style>
<h1>三腿价差，能同时成交吗？</h1>
<p>60 次限价模拟中，只有 1 次三腿齐全。按净盈亏从低到高查看每笔委托，价格以指数点计。</p>
<main>
<header>
<nav aria-label="逐笔查看">
<button id="prev">上一笔</button>
<select id="trade" aria-label="选择入场日期和组别"></select>
<button id="next">下一笔</button>
</nav>
<div id="headline" aria-live="polite"><h2 id="summary"></h2><strong id="net"></strong></div>
<p id="headnote"></p>
</header>
<div id="legs"></div>
<section id="detail"><p id="why"></p><p id="alternative"></p></section>
<section id="compare">
<h2>固定开盘与限价委托</h2>
<p>净均按所有交割月计算，单位为元，含空月。点组别查看该组最差的限价记录。</p>
<table><thead><tr><th>品种与窗口</th><th>开盘净均</th><th>限价净均</th><th>齐成 / 下单</th></tr></thead><tbody id="groups"></tbody></table>
</section>
</main>
<footer>
<p>五日指交割日前第四个交易日开盘入场，当天指交割日开盘入场。期权手数按期货乘数匹配。限价用昨收向不利方向放宽 0.4 点，开盘未成交即模拟撤单，已成交部分持有至交割。损益包含模拟滑点、费用及占款。</p>
<p>开盘价可能来自不同时间。全天触价也不能证明三条腿同步成交。缺腿会留下方向风险，十二项均未通过观察标准。</p>
<a href="RESULTS.md">查看 L-308 回测报告</a>
</footer>
<script>
const {groups,orders}=__DATA__
const el=id=>document.getElementById(id)
const sel=el('trade')
const money=x=>(x<0?'−':'+')+Math.abs(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const name=k=>({IO:'沪深 300',HO:'上证 50',MO:'中证 1000'}[k.slice(0,2)]+(k[2]==='W'?' 五日':' 当天'))
orders.forEach((o,i)=>sel.add(new Option(o.day+' · '+name(o.key)+' · '+o.n+'/3 腿',i)))
for(const [k,z] of Object.entries(groups)){
 const row=el('groups').insertRow()
 row.dataset.key=k
 row.innerHTML='<td><button>'+name(k)+'</button></td><td>'+money(z.A.mean)+'</td><td>'+money(z.B.mean)+'</td><td>'+z.B.full+' / '+z.B.sent+'</td>'
 row.querySelector('button').onclick=()=>{show(orders.findIndex(o=>o.key===k));sel.focus()}
}
function show(i){
 sel.selectedIndex=(i+orders.length)%orders.length
 const o=orders[sel.selectedIndex]
 el('summary').textContent=name(o.key)+' · '+o.n+' 腿成交'
 el('net').textContent=money(o.net/100)+' 元'
 el('headnote').textContent='昨收价差 '+(o.spread/100).toFixed(1)+' 点。'+o.expiry+' 交割，结算价 '+o.settle.toFixed(2)+' 点。'
 el('legs').innerHTML=o.legs.map((l,j)=>{
  const side=(l.side===1?'买':'卖')+l.qty+' 手'
  const status=l.fill!==null?'开盘成交':l.blocked?'全天未触价':'开盘未成交'
  const detail=[['限价',l.limit.toFixed(1)],['开盘',l.open.toFixed(1)],['最低',l.low.toFixed(1)],['最高',l.high.toFixed(1)]]
  return '<article><div class="title"><strong>'+['期货','看涨','看跌'][j]+' · '+side+'</strong><b class="'+(l.fill===null?'fail':'')+'">'+status+'</b></div><code>'+l.code+'</code><dl>'+detail.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')+'</dl></article>'
 }).join('')
 const blocked=o.legs.filter(l=>l.blocked).length
 el('why').textContent=(o.n===3?'三腿齐全，交割方向风险抵消。':blocked?blocked+' 条腿全天都达不到限价。':'各腿全天分别触价，开盘时未能凑齐。')+'扣除滑点后、费用和占款前盈亏 '+money(o.gross/100)+' 元。'
 el('alternative').innerHTML='若三腿均按各自开盘价加滑点模拟，净盈亏为 <strong>'+money(o.opened/100)+' 元</strong>。'
 for(const row of el('groups').rows)row.classList.toggle('active',row.dataset.key===o.key)
}
sel.onchange=()=>show(sel.selectedIndex)
el('prev').onclick=()=>show(sel.selectedIndex-1)
el('next').onclick=()=>show(sel.selectedIndex+1)
show(0)
</script>
</html>
