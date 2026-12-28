<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>同指数 ETF · 分歧日选择与账户</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
article{background:#fff;border-top:3px solid var(--ink);margin-top:14px;padding:20px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
label,.grid div{min-width:0}
strong,b,output{font-variant-numeric:tabular-nums}
strong{display:block;font-size:clamp(19px,3vw,29px)}
.up{color:var(--pine)}.down{color:var(--rust)}
#plot{display:block;width:100%;height:240px;margin-top:6px}
#plot{position:relative;background:white}
#plot svg{display:block;width:100%;height:100%}
#plot span{position:absolute;font:12px/1 system-ui;color:#344f62;background:white;transform:translate(-100%,-50%)}
#legend{display:flex;gap:16px;flex-wrap:wrap;font-size:14px}
#legend span:before{display:inline-block;content:"";width:23px;border-top:3px solid currentColor;vertical-align:middle;margin-right:6px}
#legend .down:before{border-top-style:dashed}
section{margin-top:20px;padding-top:14px;border-top:1px solid var(--rule)}
h2{margin-bottom:7px}
.row{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;margin:7px 0;font-size:15px}
#ticket{padding:14px;margin-top:16px;background:var(--soft)}
#ticket p{margin:3px 0;color:var(--ink)}
@media(max-width:610px){
main{padding:14px 12px 32px}article{padding:14px}.grid{gap:7px}
.fields{grid-template-columns:1fr}
#plot{height:212px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-366　/　同指数选基</span></nav>
<h1>只有一只提示溢价，<span>另一只表现更好吗？</span></h1>
<p>从 10 万元出发，比较两种选择。按公告选未提示的一只，或直接选过去二十日成交额中位数更高的一只。</p>
<label>跟踪指数与基金代码<select id="pair"></select></label>
<article>
<div class="grid" aria-live="polite">
<div><small>公告选基（元）</small><strong id="picked"></strong></div>
<div><small>活跃基金（元）</small><strong id="liquid"></strong></div>
</div>
<p id="summary"></p>
<div id="legend"><span class="up">按公告选</span><span class="down">选活跃者</span></div>
<div id="plot" role="img" aria-label="两种选择每次平仓后的账户余额，单位为万元"></div>
<p>金额单位为万元。横轴按计划编号排列，圆点对应下方选中的已接单日期。空仓期不计息，图中不显示持仓期间的浮动盈亏。</p>
<section>
<h2>持仓期间错过了什么？</h2>
<p>逐日净差为公告选基减活跃基金，单位为百分点。按可分份额平均，不能逐笔相加。</p>
<div id="groups"></div>
</section>
<section>
<h2>逐日检查</h2>
<div class="grid fields">
<label>计划状态<select id="filter"><option value="all">所有分歧日</option><option value="taken">账户接单</option><option value="missed">持仓跳过</option><option value="change">账户实际换选</option></select></label>
<label>信号日<select id="event"></select></label>
</div>
<div id="ticket" aria-live="polite"><p id="decision"></p><p id="benchmark"></p><p id="compare"></p><p id="status"></p></div>
</section>
</article>
<p>2022 年 6 月至 2026 年 11 月。次日收盘买、第六日收盘卖，买卖各 10 基点，较不活跃者每边多付 0.001 元。三组均未过观察线。</p>
</main>
<script>
const data=__DATA__
const el=k=>document.getElementById(k)
const set=(k,s)=>el(k).textContent=s
const sign=(x,k=3)=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(k)
const yuan=x=>x.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const current=()=>data[el('pair').value]
let filtered=[]
function plot(plan){
 const v=el('plot'),w=v.clientWidth,h=v.clientHeight
 const pts=[[10,10],...current().paths.map(r=>r.map(x=>x/10000))]
 const n=pts.length-1,lo=Math.floor(Math.min(...pts.flat())*2)/2,hi=Math.ceil(Math.max(...pts.flat())*2)/2
 const x=i=>42+i*(w-57)/n,y=p=>14+(hi-p)/(hi-lo)*(h-44)
 let labels=''
 function label(a,b,s,center=false){
  labels+='<span style="left:'+a+'px;top:'+b+'px;'+(center?'transform:translate(-50%,-50%)':'')+'">'+s+'</span>'
 }
 let svg=''
 for(let i=0;i<=4;i++){
  const k=lo+(hi-lo)*i/4
  svg+='<path d="M42 '+y(k)+'H'+(w-15)+'" stroke="#becdc9"/>'
  label(37,y(k),k.toFixed(2))
 }
 for(let i=0;i<=4;i++){
  const k=Math.round(n*i/4)
  label(x(k),h-7,k,true)
 }
 ;['#075c50','#963620'].forEach((color,j)=>{
  svg+='<polyline points="'+pts.map((p,i)=>x(i)+','+y(p[j])).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.4" stroke-linejoin="round" '+(j?'stroke-dasharray="6 4"':'')+'/>'
 })
 if(plan){
  svg+='<path d="M'+x(plan)+' 12V'+(h-29)+'" stroke="#466175" stroke-dasharray="2 3"/>'
  pts[plan].forEach((p,j)=>svg+='<circle cx="'+x(plan)+'" cy="'+y(p)+'" r="4" stroke="white" fill="'+(j?'#963620':'#075c50')+'"/>')
 }
 v.innerHTML='<svg aria-hidden="true">'+svg+'</svg>'+labels
}
function ticket(){
 const r=filtered[Number(el('event').value)]
 plot(r.plan)
 set('decision',r.warn+' 提示溢价，按公告选 '+r.pick+'。')
 set('benchmark','活跃基金为 '+r.default+'，'+(r.pick===r.default?'两种选择一致。':'两种选择不同。'))
 set('compare','公告选基净收益 '+sign(r.choice)+'%，活跃基金 '+sign(r.liquid)+'%，相差 '+sign(r.diff)+' 个百分点。')
 set('status',r.held?'当时已有持仓，本次未接单。':'账户第 '+r.plan+' 笔，结算后相差 '+sign(r.cash,2)+' 元。')
}
function list(){
 const f=el('filter').value
 filtered=current().events.filter(r=>f==='all'||(f==='taken'&&!r.held)||(f==='missed'&&r.held)||(f==='change'&&!r.held&&r.default!==r.pick))
 el('event').replaceChildren(...filtered.map((r,i)=>new Option(r.date+' · '+(r.held?'跳过':'接单'),i)))
 ticket()
}
function draw(){
 const d=current(),[a,b]=d.paths.at(-1)
 set('picked',yuan(a));set('liquid',yuan(b))
 set('summary',d.paths.length+' 笔计划中，'+d.switches+' 笔改变选择。按公告选的账户期末'+(a>b?'多':'少')+'了 '+yuan(Math.abs(a-b))+' 元。')
 el('groups').innerHTML=d.groups.map(([label,n,x])=>'<div class="row"><span>'+label+' · '+n+' 天</span><b class="'+(x<0?'down':'up')+'">'+sign(x)+'</b></div>').join('')
 list()
}
for(const [k,d] of Object.entries(data))el('pair').add(new Option(k+' · '+d.codes.join(' / '),k))
el('pair').onchange=draw
el('filter').onchange=list
el('event').onchange=ticket
window.addEventListener('resize',ticket)
draw()
</script>
</html>
