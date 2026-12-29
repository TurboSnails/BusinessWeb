<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>午间利率挂单的成交假设 · L-394</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f2f5f4;color:#183139;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:auto;padding:28px 18px}
nav,header,.buttons,.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
nav,small,.note{font-size:.88rem;color:#48616a}
nav{border-bottom:1px solid #c9d7d7;padding-bottom:14px}
a{color:#12565c;text-underline-offset:4px}
h1{font-size:clamp(1.45rem,5vw,2rem);line-height:1.35;margin:24px 0 8px}
h2{font-size:1.03rem;margin:0}
p{margin:8px 0 20px}
button{font:inherit;font-size:.94rem;padding:9px 16px;border:1px solid #c5d6d8;color:inherit;background:white;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#154956;color:white;border-color:#154956}
section{background:white;border:1px solid #d7e1e0;border-radius:12px;padding:clamp(14px,3vw,24px);margin:20px 0}
input{width:100%;accent-color:#136d68;margin:12px 0 0;cursor:pointer}
output{font-size:1.3rem;font-weight:bold}
.row{margin:0 0 6px}
.track{background:#edf2f2;height:13px;position:relative}
.track:after{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid #45636a}
.bar{position:absolute;top:0;bottom:0;background:#0b786c}
.bar[data-neg=true]{background:#b14724}
#chart{margin:24px 0}
.item{margin-bottom:18px}
#difference{font-size:1.5rem;font-weight:bold;display:block}
#example{margin:8px 0 0}
@media(max-width:420px){main{padding:18px 12px}.buttons{width:100%}.buttons button{flex:auto;padding:9px 5px}.item .row{font-size:.9rem}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-394　现金管理</span></nav>
<h1>碰到挂单利率，能成交多少？</h1>
<p>10 万元一天期逆回购，按上午末笔利率挂单，14 点撤余单，15 点后补做。与同一市场午后直接出借比较。</p>
<header><h2>2022.11 — 2026.12　共 988 天</h2>
<div class="buttons"><button data-m="H" aria-pressed="true">沪市 204001</button><button data-m="S" aria-pressed="false">深市 131810</button></div></header>
<section>
<div class="row"><label for="fill">仅碰价日的假设成交率</label><output id="ratio" for="fill">0%</output></div>
<input type="range" id="fill" min="0" max="100" value="0" step="1">
<div class="row"><small>全部等到补做</small><small>碰价全部成交</small></div>
<p id="counts" class="note"></p>
<div id="chart"></div>
<div aria-live="polite"><strong id="difference"></strong><div id="annual"></div></div>
<p class="note" style="margin-bottom:0">柱长均按累计增减金额绘制，中心线为零。滑块只改变触及限价但未超过的日期，假设这些日期有相同的整单成交概率，按两种情景加权。无法由分时行情判断排队位置。</p>
</section>
<h2>主情景中少赚最多的一天</h2>
<p id="example"></p>
<p class="note">单笔手续费假设 1 元。实际利率、成交和撤单均有不确定性。这里只有固定本金的利息差，未计复投。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
let market='H'
function signed(value){return (value<0?'−':value>0?'+':'')+Math.abs(value).toFixed(2)}
function render(){
 const d=data[market], p=Number(el('fill').value)/100
 const hit=d.cross.cents/100
 const at=d.pairs.reduce((n,[a,b])=>n+a*(1-p)+b*p,0)/100
 const miss=(d.miss.cents-d.pairs.reduce((n,[a])=>n+a,0))/100
 // Interpolate in integer hundredths of a cent, then round once.
 const percent=Number(el('fill').value)
 const units=d.main.cents*(100-percent)+d.touch.cents*percent
 const total=Math.sign(units)*Math.round(Math.abs(units)/100)/100
 el('ratio').textContent=el('fill').value+'%'
 el('counts').textContent='严格穿价 '+d.cross.n+' 天计作成交，仅碰价 '+d.pairs.length+' 天按滑块估算。其余 '+(d.miss.n-d.pairs.length)+' 天按 15 点后首笔补做。'
 const items=[['超过挂单利率',hit],['只碰到挂单利率',at],['没碰到挂单利率',miss]]
 el('chart').innerHTML=items.map(([label,v])=>{
   const width=Math.abs(v)/120*50
   return '<div class="item"><div class="row"><span>'+label+'</span><b>'+signed(v)+' 元</b></div><div class="track"><div class="bar" data-neg="'+(v<0)+'" style="left:'+(v<0?50-width:50)+'%;width:'+width+'%"></div></div></div>'
 }).join('')
 el('difference').textContent='合计 '+signed(total)+' 元'
 el('annual').textContent='相对 13 点后直接出借，年化差 '+signed(units/10000*36.5/d.main.span)+' 基点'
 const w=d.worst
 el('example').textContent=w.day+'，计息 '+w.span+' 天。午间挂单利率 '+(w.limit/1000).toFixed(3)+'%，午后首笔 '+(w.immediate/1000).toFixed(3)+'%，第一小时最高 '+(w.high/1000).toFixed(3)+'%。若没排到成交，15 点后按 '+(w.late/1000).toFixed(3)+'% 补做，少得 '+(-w.diff/100).toFixed(2)+' 元。'
}
const buttons=document.querySelectorAll('[data-m]')
buttons.forEach(b=>b.onclick=()=>{market=b.dataset.m;buttons.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render()})
el('fill').oninput=render
render()
</script>
</html>
