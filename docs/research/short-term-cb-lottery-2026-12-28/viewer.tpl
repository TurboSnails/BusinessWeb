<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债打新，一户能中几签？ · L-354</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f6f2;color:#193446;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:890px;margin:auto;padding:25px 20px 48px}
nav,.head,.line{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
small,nav,label,p{font-size:14px;color:#526778}
a{color:#09685c;text-underline-offset:3px}
h1{font-size:clamp(24px,4vw,34px);line-height:1.35;margin:22px 0 8px;letter-spacing:-.03em;text-wrap:balance}
h2{font-size:18px;margin:0}p{margin:0 0 12px}
button,select{font:inherit;color:inherit;cursor:pointer;background:white;border:1px solid #bbc9cb;border-radius:5px;padding:7px}
button[aria-pressed=true]{background:#155e56;color:white;border-color:#155e56}
button:focus-visible,select:focus-visible{outline:3px solid #b95626;outline-offset:2px}
section{background:white;border-top:3px solid #183b4c;padding:17px 22px 21px;margin:15px 0}
#years{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:19px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:14px 0}
.stats strong{display:block;font-size:clamp(18px,3.8vw,31px);line-height:1.32}
#total,#amount{color:#14645c}
#chart{display:flex;align-items:end;gap:3px;height:153px;margin:12px 0 9px}
#chart button{background:none;padding:0;border:0;min-width:0;flex:1;font-size:12px;line-height:22px;color:#546a75}
#chart i{display:block;background:#82aaa8;min-height:2px;border-bottom:1px solid #528987}
#chart button[aria-pressed=true] i,#chart button:hover i{background:#115d55}
#chart button[aria-pressed=true]{font-weight:bold;color:#164f4a}
#detail{padding:9px 12px;background:#eaf4f0;color:#23574f;margin:8px 0}
#risk{margin:14px 0 0}
#issue,#sort{max-width:100%;font-size:14px}
#issue{display:block;width:100%;margin:10px 0}
#period{margin:12px 0;color:#1c4c5b}
#links{margin-top:10px;display:flex;flex-wrap:wrap;gap:5px 18px;font-size:14px}
#costs{margin:7px 0 5px}
@media(max-width:620px){main{padding:16px 11px 30px}section{padding:12px}
#years{grid-template-columns:repeat(3,1fr)}button{font-size:14px}
#chart{gap:2px}#chart button{font-size:10px}h2{font-size:16px}
.stats strong{font-size:clamp(16px,4.8vw,23px)}.stats small,nav,small{font-size:12px}
.stats{gap:3px}.head{gap:4px}#links{gap:5px 13px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-354　/　可转债</span></nav>
<h1>转债打新，一户能中几签？</h1>
<p>单一合资格账户，每只连续申购 1,000 个单位，中签后足额缴款，上市首日开盘卖出。名义申购额 100 万元，每中一签缴 1,000 元。各期额度与资产条件须另行满足。</p>
<div id="years" aria-label="申购年份" role="group"></div>
<section>
<div class="head"><h2>把没中签的次数也算进来</h2><small id="count"></small></div>
<div class="stats" aria-live="polite">
<div><small>期望合计 / 元</small><strong id="total"></strong></div>
<div><small>每次期望 / 元</small><strong id="mean"></strong></div>
<div><small>全期未中概率</small><strong id="zero"></strong></div>
</div>
<h2>个人累计中签数</h2>
<small>点击柱子看概率。按历史尾号计算，假设各期配号位置独立。</small>
<div id="chart" role="group" aria-label="累计中签数分布"></div>
<p id="detail" aria-live="polite"></p>
<p id="risk"></p>
</section>
<section>
<div class="head"><h2>单券账单</h2><label>排序 <select id="sort"><option value="recent">申购日倒序</option><option value="high">期望最高</option><option value="loss">期望最低</option><option value="multi">多签概率最高</option></select></label></div>
<select id="issue" aria-label="选择转债"></select>
<div id="period" class="line"></div>
<div class="stats">
<div><small>至少一签概率</small><strong id="hit"></strong></div>
<div><small>一签净额 / 元</small><strong id="gain"></strong></div>
<div><small>申购期望 / 元</small><strong id="amount"></strong></div>
</div>
<p id="costs"></p>
<div id="links"></div>
</section>
<p>开盘成交按日线模拟，卖出扣 0.15%，按缴款至卖出自然日扣年化 2% 占款。个人结果按连续配号的起号均匀分布模拟。期望按公告中签数与总配号数计算，无法预测个人下一次中签。</p>
<p>按申购年分组。2022 年从 8 月开始，2026 年截至 11 月。复用历史，仅供观察。</p>
</main>
<script>
const data=__DATA__
const $=id=>document.getElementById(id)
const money=x=>x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).replace('-','−')
const prob=x=>x===0?'0%':x<.0001?'<0.01%':money(100*x)+'%'
let active='all',items=[]
function bill(){
 const r=items.find(x=>x.code===$('issue').value)
 $('hit').textContent=prob(1-r.zero)
 $('gain').textContent=money(r.gain)
 $('amount').textContent=money(r.expected)
 $('period').innerHTML='<span>缴款 '+r.pay+'</span><span>卖出 '+r.listing+'</span><span>占款 '+r.days+' 天</span>'
 $('costs').textContent='开盘价 '+r.open.toFixed(3)+' 元。每签卖出费用 '+money(.015*r.open)+' 元，资金成本 '+money(20*r.days/365)+' 元。单期中两签及以上的概率为 '+prob(r.multi)+'，期望 '+r.rate.toFixed(4)+' 签。'
 $('links').replaceChildren()
 for(const [key,title] of [['offer','发行公告'],['path','配号区间'],['draw','中签号码']]){
  if(!r[key])continue
  const a=document.createElement('a')
  a.textContent=title;a.href='https://static.cninfo.com.cn/'+r[key];a.target='_blank';a.rel='noopener';$('links').append(a)
 }
}
function sort(){
 const key=$('sort').value
 items.sort((a,b)=>key==='recent'?b.sub.localeCompare(a.sub):key==='high'?b.expected-a.expected:key==='loss'?a.expected-b.expected:b.multi-a.multi)
 $('issue').replaceChildren(...items.map(x=>new Option(x.sub+'　'+x.name+'　'+x.code,x.code)))
 bill()
}
function draw(k){
 active=k
 for(const b of $('years').children)b.setAttribute('aria-pressed',String(k===b.id))
 const s=data.periods[k],p=data.hits[k]
 $('total').textContent=money(s.net);$('mean').textContent=money(s.mean);$('zero').textContent=prob(s.noHit)
 $('count').textContent=s.n+' 次申购 · 期望 '+s.hands.toFixed(2)+' 签'
 $('risk').textContent='十万次模拟中，净额中位数为 '+money(s.quantiles[1])+' 元，第 5 至 95 百分位为 '+money(s.quantiles[0])+' 至 '+money(s.quantiles[2])+' 元。峰值占款的第 95 百分位为 '+s.peak[2].toLocaleString('en-US')+' 元。'
 const end=k==='all'?20:8
 const bars=p.slice(0,end).concat(p.slice(end).reduce((a,b)=>a+b,0)),max=Math.max(...bars)
 $('chart').replaceChildren(...bars.map((v,i)=>{
  const b=document.createElement('button'),label=i===end?i+'+':String(i)
  b.innerHTML='<i style="height:'+(120*v/max)+'px"></i>'+(k==='all'&&i%2?'&nbsp;':label)
  b.setAttribute('aria-label',label+' 签，概率 '+prob(v))
  b.onclick=()=>{
   for(const a of $('chart').children)a.setAttribute('aria-pressed',String(a===b))
   $('detail').textContent='累计中 '+i+' 签'+(i===end?'及以上':'')+'的概率为 '+prob(v)+'。'
  }
  return b
 }))
 $('chart').children[bars.indexOf(max)].click()
 items=data.rows.filter(r=>k==='all'||r.sub.startsWith(k))
 sort()
}
for(const k of ['all','2022','2023','2024','2025','2026']){
 const b=document.createElement('button');b.id=k;b.textContent=k==='all'?'全样本':k;b.onclick=()=>draw(k);$('years').append(b)
}
$('sort').onchange=sort;$('issue').onchange=bill;draw('all')
</script>
</html>
