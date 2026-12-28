<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债申购的两段历史 · L-356</title>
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
#period{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:12px 0}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}
strong{display:block;font-size:clamp(18px,3.4vw,29px);line-height:1.45}
#rate{font-size:clamp(15px,4.4vw,26px)}
#net,#amount{color:#115f57}
select{font-size:14px;max-width:100%}
#issue{display:block;width:100%;margin:11px 0}
#bars{display:grid;grid-template-columns:5em 1fr 1fr;gap:9px;align-items:center;font-size:14px;margin:13px 0 18px}
#bars b{font-weight:500;color:#415c70}
.bar{display:flex;align-items:center;gap:6px;font-weight:600}
.bar span{position:relative;flex:1;background:#e6edee;height:12px}
.bar i{position:absolute;height:100%;background:#1f766c;left:0}
.bar:last-child i,.bar:nth-child(3n) i{background:#497089}
#diff{background:#e8f3ef;padding:10px 12px;color:#20564c}
.links{display:flex;gap:22px;flex-wrap:wrap;font-size:14px}
@media(max-width:600px){main{padding:16px 10px 32px}section{padding:12px}
#bars{grid-template-columns:4.6em 1fr 1fr;gap:7px;font-size:13px}
.bar{display:block}.bar span{display:block;margin-bottom:2px}
button{font-size:14px;padding:7px 3px}.stats{gap:5px}.stats small{font-size:12px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-356　/　可转债</span></nav>
<h1>转债打新，早期为何赚得更多？</h1>
<p>每只名义申购 100 万元，按网上中签率计算。没中签也计入次数。每签实缴 1,000 元。各项均为历史模型期望。</p>
<section>
<h2>首日开盘卖出，拆开看每次净额</h2>
<p>每次期望签数 × 获配加权每签净额。每行内共用刻度。</p>
<div id="bars"></div>
<p id="diff"></p>
<small>早期为 2019 年 1 月至 2022 年 5 月。后期为 2022 年 8 月至 2026 年 11 月，见 <a href="../short-term-cb-lottery-2026-12-28/RESULTS.md">L-354</a>。两段制度环境不同。</small>
</section>
<section>
<div class="head"><h2>早期申购账单</h2><select id="scenario" aria-label="成本与卖出假设">
<option value="expected">首开卖出 · 基准</option><option value="fee">卖出费用 0.65%</option><option value="carry">资金成本 4%</option><option value="time">每次另计 1 元</option><option value="end">首日收盘卖出</option></select></div>
<div id="period" role="group" aria-label="早期分组">
<button data-k="all">全段</button><button data-k="2019">2019</button><button data-k="2020">2020</button><button data-k="2021">2021</button>
<button data-k="2022">2022</button><button data-k="later">去 2019</button><button data-k="SH">沪市</button><button data-k="SZ">深市</button>
</div>
<div aria-live="polite">
<div class="stats"><div><small>申购次数</small><strong id="n"></strong></div><div><small>期望签数</small><strong id="hands"></strong></div><div><small>每次净额 / 元</small><strong id="net"></strong></div></div>
<p id="total"></p><p id="trim"></p>
</div>
<small>2022 年只到 5 月。去掉最高贡献的结果用于核查集中度，事前无法知道哪些券贡献最高。</small>
</section>
<section>
<div class="head"><h2>逐券核对</h2><select id="sort" aria-label="逐券排序"><option value="high">期望净额最高</option><option value="low">期望净额最低</option><option value="hands">期望签数最多</option><option value="recent">申购日最近</option></select></div>
<select id="issue" aria-label="选择转债"></select>
<p id="info"></p>
<div class="stats"><div><small>网上中签率</small><strong id="rate"></strong></div><div><small>期望签数</small><strong id="qty"></strong></div><div><small>申购净额 / 元</small><strong id="amount"></strong></div></div>
<p id="dates"></p>
<div class="links"><a id="offer" href="#">发行公告</a><a id="notice" href="#">中签率公告</a></div>
</section>
<p>基准扣卖出费用 0.15%，从 T+2 到上市按实缴年化 2% 计息。单户足额申购并缴款。只覆盖成功上市样本。无法由期望签数推出个人盈亏、中签概率或峰值备款。</p>
</main>
<script>
const {audit,rows}=__DATA__
const by=id=>document.getElementById(id)
const fmt=(v,n=2)=>v.toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n}).replace('-','−')
let key='all',selected=[]
const value=r=>by('scenario').value==='time'?r.expected-1:r[by('scenario').value]
function explain(){
 const b=by('bars')
 for(const text of ['基准','早期 · 482 次','后期 · 359 次']){
  const el=document.createElement('b');el.textContent=text;b.append(el)
 }
 for(const [k,title,n] of [['hands','签 / 次',4],['lot','元 / 签',2],['mean','元 / 次',2]]){
  const label=document.createElement('b');label.textContent=title;b.append(label)
  const top=Math.max(audit.early[k],audit.recent[k])
  for(const part of [audit.early,audit.recent]){
   const el=document.createElement('div')
   el.className='bar'
   el.innerHTML='<span><i style="width:'+100*part[k]/top+'%"></i></span>'+fmt(part[k],n)
   b.append(el)
  }
 }
 by('diff').textContent='后期每签净额提高了 '+fmt(audit.recent.lot-audit.early.lot)+' 元，但每次期望签数减少了 '+fmt(100*(1-audit.recent.hands/audit.early.hands),1)+'%，两项合计使每次净额少了 '+fmt(audit.early.mean-audit.recent.mean)+' 元。'
}
function show(){
 const r=selected[Number(by('issue').value)]
 by('info').textContent=r.sub+' 申购，'+r.listing+' 上市，首开 '+r.opening.toFixed(3)+' 元，收盘 '+r.close.toFixed(3)+' 元。'
 by('rate').textContent=fmt(r.rate,5)+'%'
 by('qty').textContent=fmt(r.hands,4)
 by('amount').textContent=fmt(value(r))
 by('dates').textContent='模型从 '+r.pay+' 计息，共 '+r.days+' 天。'+(r.code==='110056'?'本券实际缴款延期到 3 月 22 日，公告链接为调整版。':'')
 for(const k of ['offer','notice'])by(k).href='https://static.cninfo.com.cn/'+r[k]
}
function sort(){
 const mode=by('sort').value
 selected.sort((a,b)=>mode==='recent'?b.sub.localeCompare(a.sub):mode==='hands'?b.hands-a.hands:mode==='low'?value(a)-value(b):value(b)-value(a))
 by('issue').replaceChildren(...selected.map((r,i)=>new Option(r.name+'　'+r.code+'　'+r.sub,i)))
 show()
}
function draw(){
 document.querySelectorAll('[data-k]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.k===key)))
 selected=rows.filter(r=>key==='all'||r.market===key||r.sub.startsWith(key)||(key==='later'&&r.sub>'2019-12-31'))
 const total=selected.reduce((a,r)=>a+value(r),0)
 const trim=selected.map(value).sort((a,b)=>a-b).slice(0,-10)
 by('n').textContent=selected.length
 by('hands').textContent=fmt(selected.reduce((a,r)=>a+r.hands,0))
 by('net').textContent=fmt(total/selected.length)
 by('total').textContent='期望合计 '+fmt(total)+' 元，其中 '+selected.filter(r=>r.opening<100).length+' 只首开低于面值。'
 by('trim').textContent='在本组去掉贡献最高的十只，每次期望剩 '+fmt(trim.reduce((a,v)=>a+v,0)/trim.length)+' 元。'
 sort()
}
document.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{key=b.dataset.k;draw()})
by('scenario').onchange=draw
by('sort').onchange=sort
by('issue').onchange=show
explain()
draw()
</script>
</html>
