<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>中签新债的卖出时点 · L-314</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f5ef;color:#1e3435;font:15px/1.55 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:996px;margin:auto;padding:24px clamp(12px,3vw,28px)}
nav,.row,.line,.controls{display:flex;align-items:center;justify-content:space-between;gap:8px}
nav{padding-bottom:12px;border-bottom:1px solid #bec9c1}
a{color:#065c57;text-underline-offset:4px}
h1,h2,p{margin:0}
h1{font-size:clamp(23px,4vw,35px);line-height:1.3;letter-spacing:-.035em;margin:22px 0 6px}
h2{font-size:18px}
nav,p,footer,small{font-size:14px;color:#4d615d}
select,button{font:inherit;color:inherit;background:white;border:1px solid #9eb3ac;border-radius:6px;cursor:pointer;padding:7px 10px;min-width:0}
button:hover{border-color:#085856}
select:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #d3832d;outline-offset:2px}
.controls{margin:17px 0 12px;flex-wrap:wrap}
label{display:flex;gap:8px;align-items:center}
.panel{display:grid;grid-template-columns:55% 45%;background:#fff;border:1px solid #cbd6cd;border-radius:10px;overflow:hidden}
section,aside{padding:20px}
aside{border-left:1px solid #dde3da;background:#fdfefc}
header{display:grid;grid-template-columns:1fr 1fr;background:#163f40;color:white;border-radius:10px;margin-bottom:12px;padding:18px}
header div{padding:0 15px}
header div+div{border-left:1px solid #65918d}
header b{display:block;font-size:clamp(24px,4vw,36px);line-height:1.4;color:#9cf1d3}
header small{color:#d4e7e4}
#years{display:grid;gap:4px;margin-top:12px}
#years button{display:grid;grid-template-columns:46px 1fr 82px;align-items:center;gap:8px;min-height:40px;border:1px solid transparent;font-size:14px}
#years [aria-pressed=true],#years button:hover{background:#e9f5ef;border-color:#8fbdb3}
#years b{text-align:right}
.bar{position:relative;height:11px;background:#eef2ef;border-radius:2px}
.bar:before{content:"";position:absolute;height:150%;left:20%;top:-25%;width:1px;background:#93a8a0}
.bar i{position:absolute;height:100%;top:0;background:#087867;border-radius:2px}
.bar .neg{background:#a9582e}
.row{border-bottom:1px solid #dde5df;min-height:36px;font-size:14px}
.row b{text-align:right}
#bonds{width:100%;margin:12px 0}
#prices{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}
#prices div{background:#eaf1ed;border-radius:6px;text-align:center;padding:9px 0}
#prices b{display:block;font-size:16px}
.info{margin-top:14px;font-size:14px}
#case{background:#edf3ef;padding:12px;margin-top:14px;border-radius:6px}
#summary{margin-top:14px}
footer{margin:14px 0}
@media(max-width:750px){
.panel{grid-template-columns:1fr}
aside{border:0;border-top:1px solid #cbd6cd}
header{padding:13px 3px}
header div{padding:0 9px}
header small{font-size:12px;display:block}
section,aside{padding:14px}
label{width:100%;justify-content:space-between;font-size:14px}
.controls select{width:68%}
#years button{grid-template-columns:37px 1fr 69px;padding:6px}
#prices b{font-size:14px}
.line{flex-wrap:wrap}
}
</style>
<main>
<nav><span>L-314　/　可转债</span><a href="RESULTS.md">阅读报告 ↗</a></nav>
<h1>中签后，晚卖能多拿多少钱？</h1>
<p>同一签十张，只比较两种卖法到手的钱。已扣卖出费用和多占用资金的利息。金额单位为元。</p>
<div class="controls">
<label>比较卖法<select id="rule"><option value="NO">次日开盘 − 首日开盘</option><option value="CO">首日收盘 − 首日开盘</option><option value="NC">次日开盘 − 首日收盘</option><option value="cap">开盘 130 才推迟 − 首日收盘</option></select></label>
<label>申购单位<select id="size"><option value="1000">1,000 个</option><option value="500">500 个</option><option value="100">100 个</option><option value="10">10 个</option><option value="1">1 个</option></select></label>
</div>
<header aria-live="polite">
<div>每签增量<b id="ticket"></b><small>每个上市日权重相同</small></div>
<div>每次申购<b id="application"></b><small>按各券中签率计期望</small></div>
</header>
<div class="panel">
<section>
<div class="line"><h2>按上市年份比较</h2><select id="metric" aria-label="图表金额口径"><option value="ticket">已中一签</option><option value="application">每次申购</option></select></div>
<div id="years"></div>
<div id="summary"></div>
<p id="note" class="info"></p>
</section>
<aside>
<h2>查看单只转债</h2>
<select id="bonds" aria-label="转债名称及代码"></select>
<p id="dates"></p>
<div id="prices"></div>
<div id="detail"></div>
<p id="case"></p>
</aside>
</div>
<footer>基于 2022 年 8 月至 2026 年 12 月的 371 只转债。每个申购单位面值 1,000 元，申购情景须符合各期额度和个人资产条件。未中签者实际差额为零。历史价格无法保证成交，四项均未达到观察门槛。</footer>
</main>
<script>
const data=__DATA__
const $=id=>document.getElementById(id)
const amount=x=>(x>0?'+':x<0?'−':'')+Math.abs(x).toFixed(2)
const expectation=x=>x!==0&&Math.abs(x)<.005?x.toFixed(5):amount(x)
const row=(name,value)=>'<div class="row"><span>'+name+'</span><b>'+value+'</b></div>'
const sum=(a,f)=>a.reduce((s,r)=>s+f(r),0)
const avg=(a,f)=>sum(a,f)/a.length
const diff=r=>r.diff[$('rule').value]
const lots=r=>r.weight*Number($('size').value)/1000
let year='',active=[]
function analyze(y){
 const a=data.filter(r=>r.day.startsWith(y))
 const days=new Map()
 for(const r of a){if(!days.has(r.day))days.set(r.day,[]);days.get(r.day).push(r)}
 return {a,y,n:days.size,ticket:avg([...days.values()],rs=>avg(rs,diff)),application:avg(a,r=>diff(r)*lots(r))}
}
function detail(){
 const r=active[$('bonds').selectedIndex]
 $('dates').textContent=r.day+' 上市 · '+r.end+' 为次交易日'
 $('prices').innerHTML=['O','C','N'].map((k,i)=>'<div><small>'+['首开','首收','次开'][i]+'</small><b>'+r.px[k].toFixed(3)+'</b></div>').join('')
 $('detail').innerHTML=row('每签增量',amount(diff(r)))+row('网上中签率',r.rate+'%')+row('期望中签手数',lots(r).toFixed(6))+row('本次申购期望增量',expectation(lots(r)*diff(r)))
 $('case').textContent=$('rule').value==='NO'?(r.low==null?'没有两端均可核对的首小时数据，保留日线模拟。':'若次日只卖到首小时最低价，相对首日开盘卖，每签差额为 '+amount(r.low)+' 元。首小时价格区间无法证明委托成交。'):'日线收盘价用作比较参照，沪市收盘加权价尤其难以复制。'
}
function render(){
 const list=['','2022','2023','2024','2025','2026'].map(analyze)
 const current=list.find(o=>o.y===year),key=$('metric').value
 const scale=Math.max(...list.map(o=>Math.abs(o[key])))
 const f=key==='ticket'?amount:expectation
 const prev=$('bonds').value
 active=current.a
 $('ticket').textContent=amount(current.ticket)
 $('application').textContent=expectation(current.application)
 list.forEach((o,i)=>{
  const n=o[key],b=$('years').children[i]
  b.setAttribute('aria-pressed',o.y===year)
  b.innerHTML='<span>'+(o.y||'全期')+'</span><span class="bar" aria-hidden="true"><i class="'+(n<0?'neg':'')+'" style="width:'+Math.abs(n/scale)*80+'%;'+(n<0?'right:80':'left:20')+'%"></i></span><b>'+f(n)+'</b>'
 })
 $('summary').innerHTML=row('上市日 / 转债',current.n+' 日 · '+active.length+' 只')+row('晚卖多收 / 少收',active.filter(r=>diff(r)>0).length+' / '+active.filter(r=>diff(r)<0).length+' 只')+row('每只都申购的期望中签手数',sum(active,lots).toFixed(3))+row('按中签率加权的每签增量',amount(sum(active,r=>lots(r)*diff(r))/sum(active,lots)))
 $('note').textContent=$('rule').value==='cap'?'开盘 130 元则改在次日开盘卖，其他券仍按首日收盘卖。未改变卖法的券计零。':'中签率随债券变化。按预期中签手数加权后，每签增量可能与上市日等权的结果相差很大。'
 $('bonds').replaceChildren(...active.map(r=>new Option(r.code+'　'+r.name,r.code)))
 const pick=active.find(r=>r.code===prev)||active.find(r=>r.code==='113065')||active[0]
 $('bonds').value=pick.code
 detail()
}
for(const y of ['','2022','2023','2024','2025','2026']){
 const b=document.createElement('button')
 b.dataset.year=y;b.onclick=()=>{year=y;render()}
 $('years').append(b)
}
for(const id of ['size','rule','metric'])$(id).onchange=render
$('bonds').onchange=detail
render()
</script>
</html>
