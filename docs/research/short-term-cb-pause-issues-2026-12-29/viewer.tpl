<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>申购暂停的代价 · L-383</title>
<style>
*{box-sizing:border-box}body{margin:auto;background:#f8f8f4;color:#162e37;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums;max-width:960px;padding:28px clamp(14px,4vw,42px) 70px}header,.row{display:flex;align-items:center;justify-content:space-between;gap:10px}header{padding-bottom:18px;border-bottom:1px solid #c6cfce}a{color:#00637a;text-underline-offset:4px}h1{font-size:clamp(24px,4vw,34px);margin:24px 0 4px;line-height:1.35}h2{font-size:20px;margin:0}p{margin:8px 0 15px}small,footer,.note{font-size:14px;color:#4a6066}button,select{font:inherit;color:inherit;background:#fff;border:1px solid #a5b7b7;border-radius:5px;min-height:46px;cursor:pointer;padding:6px 10px}button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #ba5710;outline-offset:2px}button[aria-pressed=true]{color:white;background:#124e51;border-color:#124e51}button:hover{border-color:#124e51}nav{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:18px 0 10px}section{border-top:3px solid #16595a;background:white;padding:20px;margin-top:22px;box-shadow:0 2px 6px #123b4010}.metric{display:grid;grid-template-columns:repeat(3,1fr);margin:14px 0;border-block:1px solid #d7dfdd;padding:12px 0;gap:10px}.metric b{display:block;font-size:clamp(17px,2.7vw,25px)}.metric small{display:block}#chart{display:grid;gap:3px}#chart button{background:transparent;border:1px solid transparent;display:grid;grid-template-columns:3em 1fr 7em;align-items:center;text-align:right;font-size:15px;min-height:36px;padding:3px 5px;gap:8px;color:#163941}#chart button:hover,#chart button[aria-pressed=true]{background:#edf6f4;border-color:#7fa8a5}i{height:22px;display:block;position:relative;background:#f3f5f3}i:after{content:"";position:absolute;left:50%;width:1px;top:0;bottom:0;background:#819590}i.double em{height:9px;top:12px}i.double em.full{top:1px;background:#677991}em{position:absolute;top:1px;height:14px;background:#187569}em.neg{background:#b15530}#issue{width:100%;margin-top:6px;max-width:100%}#signal{background:#f0f4f2;padding:13px;margin:12px 0}details{margin-top:14px}summary{cursor:pointer}ol{padding-left:24px;font-size:14px}footer{margin-top:26px}.row label{display:flex;align-items:center;gap:8px}#net{color:#116558}
@media(max-width:570px){section{padding:13px}.metric{grid-template-columns:1fr 1fr}.metric div:last-child{grid-column:1/-1}.row{align-items:flex-start;flex-direction:column}#chart button{font-size:14px;grid-template-columns:2.6em 1fr 5.7em;padding:6px 4px}nav button{font-size:14px;padding:7px 2px}#issue{font-size:14px}select{min-width:0}header{font-size:14px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-383 · 可转债</small></header>
<h1>新债破发，该暂停申购吗？</h1>
<p>2018 年每只各中一签，平均赚 10.21 元。按实际中签率加权，每签反而亏 7.74 元。看看两种暂停规则躲过了哪些亏损，又错过了哪些盈利。</p>
<nav aria-label="暂停依据"><button id="A">看每签赚亏</button><button id="B">把中签率算进去</button></nav>
<p class="note" id="basis"></p>
<section>
<div class="row"><h2>暂停比全申购多赚多少？</h2><label>申购年<select id="year"></select></label></div>
<div id="totals" class="metric" aria-live="polite"></div>
<p id="tradeoff"></p>
<label>图表 <select id="mode"><option value="diff">暂停带来的差额</option><option value="both">两种方案的期望净额</option></select></label>
<p class="note" id="legend"></p>
<div id="chart" aria-label="各年期望差额，点击年份查看明细"></div>
<p class="note">按申购年计，单位为元。向右为正，向左为负。2020 年起没有触发暂停，两条规则都未过观察线。</p>
</section>
<section><h2>回到申购当天</h2><p class="note" id="count"></p>
<label>按假设全申购的期望净额从低到高排列<select id="issue"></select></label>
<div id="signal" aria-live="polite"></div>
<div class="metric" id="stats"></div>
<p id="dates"></p><a id="source" target="_blank" rel="noopener noreferrer">查阅中签率公告 ↗</a>
<details><summary>当时已上市的最近十只</summary><p class="note">按上市日期、代码升序。下方列出当时用于决策的金额。</p><ol id="prior"></ol></details>
</section>
<footer>申购期从 2017 年 9 月至 2026 年 11 月。一户每期名义额度 100 万元，中签每签实缴 1,000 元，首日开盘卖，扣 15 基点和年化 2% 占款。金额是给定历史的期望值，个人实际盈亏会不同。不含弃购、资格限制和成交失败的风险。两条规则在已用历史上探索，未经独立验证。</footer>
<script>
const {groups,rows}=__DATA__, $=id=>document.getElementById(id)
const fmt=v=>(v>0?'+':v<0?'−':'')+Math.abs(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const metric=(a,b)=>'<div><small>'+a+'</small><b>'+b+'</b></div>'
let year='2018',rule='B'
const years=Object.keys(groups).filter(k=>/^\d{4}$/.test(k))
const tape=[...rows].sort((a,b)=>(a.listing+a.code).localeCompare(b.listing+b.code))
$('year').replaceChildren(...['all',...years].map(y=>new Option(y==='all'?'全期':y+' 年',y)))
$('mode').onchange=()=>draw(true)
$('year').onchange=()=>{year=$('year').value;draw()}
for(const k of ['A','B'])$(k).onclick=()=>{rule=k;draw(true)}
function draw(retain=false){
 const g=groups[year],r=g[rule]
 $('year').value=year
 for(const k of ['A','B'])$(k).setAttribute('aria-pressed',String(k===rule))
 $('basis').textContent='只用申购日前最后十只已上市的转债。'+(rule==='A'?'假定每只中一签，按每签扣费收益取平均。':'每只用每签扣费收益乘以预期中签数，再取平均。')+'平均值不大于零就暂停，不足十只照常申购。'
 $('totals').innerHTML=metric('全申购期望（元）',fmt(g.F))+metric('暂停后期望（元）',fmt(r.net))+metric('差额（元）',fmt(r.saved))
 $('tradeoff').textContent=g.n+' 次机会，跳过 '+r.paused+' 次。'+(r.paused?'少亏 '+fmt(r.lossAvoided).replace('+','')+' 元，同时错过 '+fmt(r.missed).replace('+','')+' 元盈利。':'与全申购相同。')
 const both=$('mode').value==='both'
 $('legend').textContent=both?'上条灰色为全申购，下条和数字为暂停后的期望净额。':'正数表示暂停申购后改善，负数表示少赚。'
 const scale=Math.max(...years.flatMap(y=>both?[Math.abs(groups[y].F),Math.abs(groups[y][rule].net)]:[Math.abs(groups[y][rule].saved)]))
 function bar(v,full=false){
  const w=Math.abs(v)*50/scale
  return '<em class="'+(full?'full':v<0?'neg':'')+'" style="width:'+w+'%;left:'+(v<0?50-w:50)+'%"></em>'
 }
 for(const y of years){
  let btn=$('y'+y)
  if(!btn){btn=document.createElement('button');btn.id='y'+y;btn.onclick=()=>{year=y;draw()};$('chart').append(btn)}
  const v=both?groups[y][rule].net:groups[y][rule].saved
  btn.innerHTML='<span>'+y+'</span><i class="'+(both?'double':'')+'">'+(both?bar(groups[y].F,true):'')+bar(v)+'</i><span>'+fmt(v)+'</span>'
  btn.setAttribute('aria-label',y+' 年'+(both?'全申购 '+fmt(groups[y].F)+' 元，暂停后 ':'差额 ')+fmt(v)+' 元')
  btn.setAttribute('aria-pressed',String(y===year))
 }
 const list=rows.filter(x=>year==='all'||x.sub.startsWith(year)).sort((a,b)=>a.expected-b.expected)
 const prev=$('issue').value
 $('issue').replaceChildren(...list.map(x=>new Option(x.code+' '+x.name+' · '+(x[rule]?'申购':'暂停'),x.code)))
 if(retain)$('issue').value=prev
 $('count').textContent=(year==='all'?'全期':year+' 年')+' · '+list.length+' 只转债'
 detail()
}
function detail(){
 const x=rows.find(r=>r.code===$('issue').value)
 const past=tape.filter(r=>r.listing<x.sub).slice(-10)
 $('signal').textContent=x.sub+'　'+(x[rule]?'申购':'暂停')+'。'+(past.length<10?'此前仅有 '+past.length+' 只已上市。':'此前十只平均 '+fmt(x['avg'+rule])+' 元。')+' 此时还不知道本券的中签率和开盘价。'
 $('stats').innerHTML=metric('预期签数',x.hands.toFixed(4))+metric('每签净额（元）',fmt(x.gain))+metric('若申购期望（元）',fmt(x.expected))
 $('dates').textContent=x.pay+' 缴款，'+x.listing+' 上市，开盘 '+x.opening+' 元。'
 $('source').href='https://static.cninfo.com.cn/'+x.notice
 $('prior').replaceChildren(...past.map(r=>{const li=document.createElement('li');li.textContent=r.listing+'　'+r.name+'　'+fmt(r[rule==='A'?'gain':'expected'])+' 元';return li}))
}
$('issue').onchange=detail
draw()
</script></html>
