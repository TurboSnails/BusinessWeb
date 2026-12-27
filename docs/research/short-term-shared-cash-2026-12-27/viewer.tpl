<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>同一笔钱能赚几次？ · L-287</title>
<style>
*{box-sizing:border-box}body{background:#f4f3ed;color:#192f39;margin:0;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}main{max-width:1000px;padding:4vw;margin:auto}a{color:#12665c}h1{font-size:clamp(24px,4vw,40px);margin:.6em 0 .15em}p{margin:.45em 0 1em}select,button{background:white;color:inherit;padding:8px;border:1px solid #a1b3b3;border-radius:5px;font:inherit;max-width:100%}section{background:#fff;padding:3%;margin:1rem 0;border:1px solid #daddd9;border-radius:8px}.key{display:flex;flex-wrap:wrap;gap:0 18px}.key b:before{content:'━ ';font-weight:900}svg,input{width:100%;display:block}input{accent-color:#165d6b}#nums{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}strong{font-size:clamp(17px,2.5vw,26px);display:block}small{color:#4c6266}button{cursor:pointer;font-size:14px}#date{font-weight:700}#risk{border-left:4px solid #ba5226;padding:0 12px}#dates{display:flex;justify-content:space-between}@media(max-width:620px){#nums{grid-template-columns:repeat(2,1fr)}}
</style>
<main><a href="RESULTS.md">← 资金复核报告</a>
<h1>同一笔钱能赚几次？</h1>
<p>总额 300 万元。证券端分 100 万元，春节期指端分 200 万元。每端闲钱做一天逆回购。切换成交假设，查看相对纯回购多赚或少赚多少。</p>
<label>成交情景 <select id="book"></select></label>
<section><div class="key"><b style="color:#136d75">转债增量</b><b style="color:#bc5725">期指增量</b><b style="color:#212d46">合计增量</b></div>
<small>累计净盈亏差 · 万元　浅色标记春节开平仓区间</small>
<svg id="plot" viewBox="0 0 760 290" role="img" aria-label="扣除少赚的逆回购利息后，两端和合计的累计盈亏"></svg>
<input type="range" id="pos" min="0" aria-label="选择交易日">
<div id="dates"><small id="start"></small><span id="date"></span><small>2026-11-27</small></div>
<p><button id="prev">上一春节</button> <button id="next">下一春节</button> <button id="end">到期末</button></p>
<div id="nums"></div></section>
<p id="risk"></p>
<small>元数按未取整值先合计后显示。增量已扣各端少赚的逆回购利息。近期均价和不利价均受每段参与率和早盘现金限制。全期采用开盘价代理，时间和成交假设均不同。仅用于历史核查。</small>
</main>
<script>
const data=__DATA__,el=id=>document.getElementById(id),sel=el('book'),slider=el('pos'),colors=['#136d75','#bc5725','#212d46']
let rows,events,x,art
for(const k of Object.keys(data))sel.add(new Option(k,k))
function load(){
 rows=data[sel.value];slider.max=rows.length-1;slider.value=slider.max;el('start').textContent=rows[0][0]
 events=[];rows.forEach((r,i)=>{if(r[4]&&(!i||!rows[i-1][4]))events.push(i)})
 const vals=rows.flatMap(r=>[r[1],r[2],r[1]+r[2]]),min=Math.floor(Math.min(0,...vals)/100000)*10,max=Math.ceil(Math.max(0,...vals)/100000)*10
 x=i=>66+684*i/(rows.length-1);let y=v=>263-240*(v-min)/(max-min)
 art=events.map(i=>'<rect fill="#ede8d9" x="'+x(i)+'" width="'+(x(i+7)-x(i))+'" y="16" height="252"/>').join('')
 for(let j=min;j<=max;j+=max-min>80?20:10)art+='<path d="M66 '+y(j)+'H750" stroke="'+(j?'#d7e0e2':'#849597')+'"/><text x="55" y="'+(y(j)+6)+'" text-anchor="end" font-size="20" fill="#456">'+j+'</text>'
 colors.forEach((c,k)=>{art+='<polyline fill="none" stroke="'+c+'" stroke-width="'+(k===2?3:2)+'" points="'+rows.map((r,i)=>x(i).toFixed(2)+','+y((k===2?r[1]+r[2]:r[1+k])/10000).toFixed(2)).join(' ')+'"/>'})
 el('risk').textContent=sel.value.includes('不利')?'低估卖价、高估买价后，次日能分配的名额也会减少。这里按新余额重排。':'春节持仓日与转债敞口全部重合。全年包含大量期指空仓日，全年低相关不能保证春节分散风险。'
 draw()
}
function draw(){
 const i=+slider.value,r=rows[i]
 el('plot').innerHTML=art+'<path d="M'+x(i)+' 10V275" stroke="#536272" stroke-dasharray="5 4" stroke-width="2"/>'
 el('date').textContent=r[0]
 el('nums').innerHTML=['转债增量','期指增量','合计增量','含回购总盈亏'].map((s,k)=>'<div><small>'+s+' · 元</small><strong style="color:'+(colors[k]||'#213941')+'">'+Math.round([r[1],r[2],r[1]+r[2],r[3]][k]).toLocaleString('zh-CN')+'</strong></div>').join('')
}
sel.onchange=load;slider.oninput=draw
function go(i){slider.value=i;draw()}
el('prev').onclick=()=>go(events.filter(i=>i<+slider.value).at(-1)??0)
el('next').onclick=()=>go(events.find(i=>i>+slider.value)??slider.max)
el('end').onclick=()=>go(slider.max)
load()
</script></html>
