<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>十二地的跨月六天 · L-280</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:880px;padding:24px 16px 52px;background:#faf9f6;color:#162d3d;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}a{color:#065e68}header,nav,.row,.step{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}header{font-size:14px;letter-spacing:.04em}h1{font-size:clamp(24px,4vw,34px);margin:20px 0 6px;line-height:1.25}h2{font-size:19px;margin:5px 0}p{margin:7px 0 15px;color:#41596a}section{padding:17px;background:white;border:1px solid #d7dfde;border-radius:14px;margin-top:16px}nav{justify-content:start}select,button{background:white;color:inherit;border:1px solid #9eb1b6;border-radius:7px;padding:7px 9px;font:inherit;cursor:pointer}button:disabled{opacity:.5}input{width:100%;accent-color:#00695e}#bars{margin:4px auto 14px}#bars button{width:100%;display:grid;gap:6px;align-items:center;grid-template-columns:58px 1fr 66px;text-align:left;padding:6px;border:1px solid transparent;font-size:15px}#bars button:hover,#bars button[aria-pressed=true]{background:#eef5f3;border-color:#77a89b}#bars i{position:relative;height:15px;background:linear-gradient(to right,transparent 49.8%,#9caab3 49.8% 50.2%,transparent 50.2%)}#bars b{position:absolute;height:100%;border-radius:2px}strong{text-align:right}small{color:#4e6370}#stamp{font-weight:bold}#legs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.leg{padding:12px;background:#eff3f5;border-radius:8px}.leg:last-child{background:#e0f0eb}.leg span{display:block;font-size:21px;font-weight:650}#delta{font-size:18px;font-weight:bold}#ticker{color:#146c62}summary{cursor:pointer} @media(max-width:540px){#legs{grid-template-columns:1fr}.leg{display:grid;grid-template-columns:1fr auto;align-items:center;padding:8px}.leg small{grid-column:1/-1}.leg span{font-size:17px}section{padding:12px}select,button{font-size:15px}body{padding:18px 12px}nav{gap:7px}}
</style>
<header><a href="RESULTS.md">← 研究报告</a><span>L-280　2014.01 — 2026.10</span></header>
<h1>跨月六天，比月中多赚多少？</h1>
<p>同一只基金，每月各取三段六个交易日。选择时点和费用，比较 154 个月的平均收益。单位为基点，100 基点等于 1%。</p>
<nav><select id="when" aria-label="交易时间"><option value="2">两端收盘</option><option value="3">两端次开</option></select>
<select id="cost" aria-label="对照费用"><option value="3">对照不扣费</option><option value="4">对照也扣费</option></select>
<select id="score" aria-label="比较指标"><option value="1">跨月减前两段均值</option><option value="2">跨月减最早一段</option><option value="0">跨月净收益</option></select></nav>
<section><div class="row"><h2>十二地均值</h2><strong id="pooled"></strong></div><small>左侧为负，右侧为正。点选市场查看逐月明细。</small><div id="bars"></div><small>本币收益等权，空仓无息。跨月始终每端扣 8 基点。均值未计汇率变动，不能当作跨境账户回报。</small></section>
<section><div class="row"><h2 id="ticker"></h2><span id="stamp"></span></div>
<input id="pos" type="range" min="0" max="153" value="153" aria-label="交易月份">
<div class="step"><button id="prev">前一月</button><div id="delta"></div><button id="next">后一月</button></div>
<div id="legs"></div><p id="hint"></p>
<details><summary>怎样读这三段？</summary><p>以当地月末交易日为 T。早段从 T−16 到 T−10，中段到 T−4，跨月到下月第二个交易日。次开把每个端点移到下一交易日开盘。买不到留现金，卖出受阻则顺延。日线不能还原实际成交。历史探索，十二项都未进入观察。</p></details></section>
<script>
const data=__DATA__, months=__MONTHS__,el=id=>document.getElementById(id)
let key='IN'
const signed=x=>(x>0?'+':'')+x.toFixed(2)
function value(group){const [c,p,r]=group,j=+el('cost').value,n=r[4];return [n,n-(c[j]+p[j])/2,n-c[j]][+el('score').value]}
function draw(){
const rankings=Object.entries(data).map(([k,v])=>[k,v[el('when').value].reduce((s,g)=>s+value(g),0)/months.length]).sort((a,b)=>b[1]-a[1])
el('pooled').textContent=signed(rankings.reduce((s,t)=>s+t[1],0)/12)+' 基点'
let mx=Math.max(...rankings.map(x=>Math.abs(x[1]))),box=el('bars')
box.replaceChildren()
for(const [k,v] of rankings){
const b=document.createElement('button'),w=Math.abs(v)*50/mx
b.setAttribute('aria-pressed',key===k)
b.dataset.key=k
b.innerHTML=data[k][0]+'<i><b style="width:'+w+'%;left:'+(v>=0?50:50-w)+'%;background:'+(v>=0?'#127769':'#b85532')+'"></b></i><strong>'+signed(v)+'</strong>'
b.onclick=()=>{key=k;box.querySelectorAll('button').forEach(e=>e.setAttribute('aria-pressed',e.dataset.key===key));show()}
box.append(b)}
show()}
function show(){
let i=+el('pos').value,t=data[key],g=t[el('when').value]
el('stamp').textContent=months[i]
el('ticker').textContent=t[0]+' · '+t[1]
el('prev').disabled=i===0;el('next').disabled=i===153
el('delta').textContent=signed(value(g[i]))+' 基点'
el('legs').innerHTML=g[i].map(([a,b,d,g,n],j)=>'<div class="leg">'+['早段','中段','跨月'][j]+(j===2||el('cost').value==='4'?'净收益':'毛收益')+'<span>'+signed(j===2||el('cost').value==='4'?n:g)+'</span><small>'+a+' → '+b+(d===null?' · 未买入':d?' · 顺延 '+d+' 日':'')+'</small></div>').join('')
el('hint').textContent='所选指标在 '+g.filter(q=>value(q)>0).length+' 个月为正。全期每月均值 '+signed(g.reduce((s,q)=>s+value(q),0)/154)+' 基点。'}
for(const id of ['when','cost','score'])el(id).onchange=draw
el('pos').oninput=show
el('prev').onclick=()=>{el('pos').stepDown();show()};el('next').onclick=()=>{el('pos').stepUp();show()}
draw()
</script></html>
