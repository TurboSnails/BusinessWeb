<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>持仓遇异动公告 · L-343</title>
<style>
*{box-sizing:border-box}
body{--ink:#123641;--muted:#4d6570;--pos:#076854;--neg:#a24025;margin:0 auto;max-width:1040px;color:var(--ink);background:#f4f7f8;padding:26px 4% 52px;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,.row,.line,.legend{display:flex;align-items:center;justify-content:space-between;gap:10px}
small,header,footer,.help{font-size:14px;color:var(--muted)}
a{color:#0c607c;text-underline-offset:3px}
h1{font-size:clamp(22px,4.5vw,34px);line-height:1.35;margin:26px 0 6px}
h2{font-size:19px;margin:0}
p{margin:6px 0 16px}
main{background:white;border-top:4px solid #0b5c65;padding:22px;margin:18px 0}
select,button{font:inherit;color:inherit;cursor:pointer;border-radius:5px}
select{padding:9px 5px;background:white;border:1px solid #93a9ad;font-size:15px}
button{padding:8px 4px;border:1px solid transparent;font-weight:650;text-align:center;min-height:43px}
button:hover{border-color:#507887}
button[aria-pressed=true]{background:#104b57;color:white}
:focus-visible{outline:3px solid #d27623;outline-offset:2px}
#matrix{display:grid;grid-template-columns:minmax(0,1.3fr) 1fr 1fr;align-items:center;gap:5px;font-size:15px;margin:16px 0 10px}
#matrix strong:not(:first-child){text-align:center}
#matrix>span{line-height:1.35}
.plus{color:var(--pos);background:#e4f3ee}
.minus{color:var(--neg);background:#f9ebe5}
#summary{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;background:#eaf2f4;padding:14px 18px;margin:12px 0}
#summary small{display:block}
#summary b{font-size:clamp(18px,3vw,25px);display:block;line-height:1.35;white-space:nowrap}
#summary .plus,#summary .minus{background:transparent}
#details{border-top:1px solid #c1d2d5;margin-top:25px;padding-top:20px}
.line{border-bottom:1px solid #dde7e9;padding:8px 0;flex-wrap:wrap}
.line b{text-align:right}
figure{margin:24px 0 16px}
.legend{justify-content:flex-start;gap:18px;flex-wrap:wrap;font-size:14px}
.legend span:before{display:inline-block;width:21px;height:3px;background:#00775e;vertical-align:middle;content:'';margin-right:5px}
.legend span+span:before{background:#788799}
svg{display:block;width:100%;cursor:crosshair;margin:7px 0}
input{margin:0;width:100%;height:25px;accent-color:#147365;cursor:ew-resize}
output{display:block;text-align:center;color:var(--ink);font-size:14px}
#inference{margin:20px 0;padding:12px;background:#f1f5f7;border-left:3px solid #758da0;font-size:15px}
#orders{display:grid;grid-template-columns:1fr 1fr;gap:26px}
article{padding-top:14px}
article .row{border-bottom:2px solid #658586;padding-bottom:8px}
article small{display:block}
@media(min-width:1350px){body{padding-inline:18px}}
@media(max-width:645px){
 body{padding:16px 3% 38px;font-size:15px}main{padding:14px 10px}.row{flex-wrap:wrap}#matrix{font-size:13px;gap:4px}
 #summary{gap:8px;padding:11px 9px;grid-template-columns:1fr 1fr}#summary div:last-child{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;border-top:1px solid #ccdadd;padding-top:7px}
 #orders{grid-template-columns:1fr;gap:12px}#matrix>span{padding-right:3px}
 small,.help,header,footer,output{font-size:13px}h2{font-size:17px}
}
</style>
<header><a href="RESULTS.md">← 回测报告</a><span>L-343 · A 股持仓</span></header>
<h1>异动公告后提前卖，能少亏多少？</h1>
<p>七户各从 100 万元开始。保留每笔原买单，持仓遇到异动公告，最早在下次开盘退出。两列各自模拟，增量不能相加。</p>
<main>
<div class="row"><h2>比原计划多得或少得（元）</h2>
<select id="mode" aria-label="成交与披露口径">
<option value="base">按公告对应交易日</option><option value="marked">排除买入前已标注</option><option value="after">仅买入日后披露</option><option value="late">提前卖单再等一天</option><option value="stress">双倍滑点</option>
</select></div>
<div id="matrix" role="group" aria-label="按账户和公告方向选择"></div>
<p class="help">急涨与急跌按公告前三个交易日的累计涨跌划分，门槛为 10%。后四户均为龙虎榜账户，先看总榜，再看机构。</p>
<section id="details">
<h2 id="name"></h2>
<div id="summary" aria-live="polite"></div>
<p id="explain"></p>
<figure>
<div class="row"><h2>月末账户余额</h2><div class="legend"><span>提前卖出</span><span>按原计划</span></div></div>
<svg id="trend" role="img" aria-label="按月比较提前卖出和原计划账户总资产"></svg>
<input type="range" min="0" step="1" id="month" aria-label="查看月末账户余额">
<output id="amount" for="month"></output>
</figure>
<div id="flow"></div>
<p id="inference"></p>
<h2>哪些订单影响最大？</h2>
<div id="orders"></div>
</section>
</main>
<footer>原定买入十个交易日后卖出，提前退出遇跌停或停牌则顺延。仅计算历史模拟，未验证实际开盘成交。披露日期两项为事后核查，统计判断按预登记交易日口径，14 项均未达到观察门槛。</footer>
<script>
const {series,months}=__ROWS__
const $=id=>document.getElementById(id)
const books={G:'财报高开',E:'高开且利润改善',U:'首发股解禁',PP:'总榜买 · 机构买',PN:'总榜买 · 机构卖',NP:'总榜卖 · 机构买',NN:'总榜卖 · 机构卖'}
const fmt=n=>Math.abs(Math.round(n)).toLocaleString('zh-CN')
const sign=n=>(n>0?'+':n<0?'−':'')+fmt(n)
const pct=n=>(100*n).toFixed(2)+'%'
const title=k=>books[k.slice(0,-1)]+' · '+(k.endsWith('P')?'急涨':'急跌')
const line=(a,b)=>'<div class="line"><span>'+a+'</span><b>'+b+'</b></div>'
const mode=$('mode'),month=$('month'),svg=$('trend')
let choice='GP'
$('matrix').innerHTML='<strong>原账户</strong><strong>急涨后卖</strong><strong>急跌后卖</strong>'+Object.entries(books).map(([k,label])=>'<span>'+label+'</span><button id="'+k+'P"></button><button id="'+k+'M"></button>').join('')
for(const k of Object.keys(series)) $(k).onclick=()=>{choice=k;render()}
month.max=months.length-1
month.value=month.max
function plot(r){
 const width=Math.max(255,svg.clientWidth),height=190,left=42,right=width-9,top=15
 const upper=Math.ceil(Math.max(...r.oldCurve,...r.newCurve)/200000)*20
 const bottom=Math.max(0,Math.floor(Math.min(...r.oldCurve,...r.newCurve)/200000)*20)
 const x=i=>left+(right-left)*i/(months.length-1)
 const y=v=>top+(height-top-25)*(upper-v)/(upper-bottom)
 const curve=(arr,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="2" points="'+arr.map((v,i)=>x(i)+','+y(v/10000)).join(' ')+'"/>'
 svg.setAttribute('viewBox','0 0 '+width+' '+height)
 svg.innerHTML=[upper,(upper+bottom)/2,bottom].map(v=>'<path stroke="#d1dfe1" d="M'+left+' '+y(v)+' H'+right+'"/><text x="0" y="'+(y(v)+4)+'" font-size="12" fill="#526673">'+v+'万</text>').join('')+
 [0,Math.floor(months.length/2),months.length-1].map((i,j)=>'<text x="'+x(i)+'" y="185" text-anchor="'+['start','middle','end'][j]+'" font-size="12" fill="#526673">'+months[i]+'</text>').join('')+
 curve(r.oldCurve,'#788799')+curve(r.newCurve,'#00775e')+'<path id="marker" stroke="#134e5a" stroke-dasharray="3 3"/><circle id="spot" r="4" fill="#00775e"/>'
 function read(){
  const i=+month.value,v=r.newCurve[i]
  $('marker').setAttribute('d','M'+x(i)+' 6 V167')
  $('spot').setAttribute('cx',x(i))
  $('spot').setAttribute('cy',y(v/10000))
  $('amount').textContent=months[i]+'　提前卖出 '+fmt(v)+' 元，原计划 '+fmt(r.oldCurve[i])+' 元'
  month.setAttribute('aria-valuetext',$('amount').textContent)
 }
 svg.onclick=e=>{month.value=Math.round((e.clientX-svg.getBoundingClientRect().left-left)/(right-left)*(months.length-1));read()}
 month.oninput=read
 read()
}
function render(){
 for(const [k,item] of Object.entries(series)){
  const v=item.cases[mode.value].gain,button=$(k)
  button.textContent=sign(v)
  button.className=v>=0?'plus':'minus'
  button.setAttribute('aria-label',title(k)+'后卖 '+sign(v)+' 元')
  button.setAttribute('aria-pressed',String(choice===k))
 }
 const a=series[choice],r=a.cases[mode.value]
 $('name').textContent=title(choice)+'后卖'
 $('summary').innerHTML=[['原计划余额',fmt(r.old)],['新余额',fmt(r.end)],['累计增量',sign(r.gain)]].map(([name,v],i)=>'<div><small>'+name+'（元）</small><b class="'+(i===2?(r.gain>=0?'plus':'minus'):'')+'">'+v+'</b></div>').join('')
 $('explain').textContent='共触发 '+r.hits+' 笔，首次卖出受阻 '+r.blocked+' 笔，最终提前卖出 '+r.advanced+' 笔。期末比初始资金'+(r.end>=1e6?'多 ':'少 ')+fmt(r.end-1e6)+' 元。'
 plot(r)
 $('flow').innerHTML=line('避开的损失',sign(r.avoided)+' 元')+line('错过的盈利',sign(-r.missed)+' 元')+line('最大回撤 · 原计划 → 提前卖出',pct(r.dd0)+' → '+pct(r.dd))
 $('inference').textContent='原检验触发的公告中，'+a.before+' 份标在买入日前，'+a.same+' 份标在买入当天。按预登记口径，相对同期其他持仓提前退出的增量为 '+sign(a.peer)+' 元。直接增量 t 为 '+a.t.toFixed(2)+'，两项合并后 Holm 校正 p 为 '+a.p.toFixed(4)+'。'
 $('orders').innerHTML=r.examples.map(([code,buy,day,early,sold,gain,path],i)=>'<article><div class="row"><b>'+(i?'最小增量':'最大增量')+' '+code+'</b><b>'+sign(gain)+' 元</b></div>'+line('买入',buy)+line('<a href="https://static.cninfo.com.cn/'+path+'">公告标注日</a>',path.split('/')[1])+line('公告对应交易日',day)+line('模拟卖出',early)+line('原卖出日',sold)+'</article>').join('')
}
mode.onchange=render
window.addEventListener('resize',()=>plot(series[choice].cases[mode.value]))
render()
</script></html>
