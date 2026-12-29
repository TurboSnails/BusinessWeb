<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>申购前的转股价值 · L-384</title>
<style>
*{box-sizing:border-box}body{background:#f6f7f3;color:#183238;margin:auto;max-width:970px;padding:24px clamp(14px,4vw,44px) 70px;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}header,.pair,.head{display:flex;align-items:center;justify-content:space-between;gap:10px}header{border-bottom:1px solid #cdd6d3;padding-bottom:16px}a{color:#00657a;text-underline-offset:4px}h1{font-size:clamp(23px,4vw,34px);line-height:1.4;margin:22px 0 5px;text-wrap:balance}h2{font-size:20px;margin:0}h3{font-size:16px;margin:0}p{margin:8px 0 14px}small,footer,.note{font-size:14px;color:#4b5f63}button,select{font:inherit;color:inherit;cursor:pointer;border-radius:6px;background:white;border:1px solid #93aba8;min-height:44px;padding:7px 12px;min-width:0}button:hover{border-color:#185d58}button[aria-pressed=true]{background:#144c4c;color:white;border-color:#144c4c}button:focus-visible,a:focus-visible,select:focus-visible{outline:3px solid #a94612;outline-offset:3px}nav{display:grid;grid-template-columns:1fr 1fr;gap:7px}section{background:white;border-top:3px solid #17584f;padding:20px;margin:20px 0}#values{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0 10px}#values div{border-top:1px solid #d8e2dc;padding-top:10px}#values b{display:block;font-size:clamp(19px,3.2vw,26px);line-height:1.5}#bars button{font-size:15px;background:#fff;color:inherit;display:grid;padding:4px 8px;min-height:35px;text-align:right;grid-template-columns:3em 1fr 6em;gap:8px;align-items:center;border:1px solid transparent;width:100%}#bars button:hover,#bars button[aria-pressed=true]{background:#edf6f2;border-color:#70a098}i{position:relative;background:#f6f7f3;height:16px}i:after{content:'';position:absolute;left:50%;width:1px;height:100%;background:#879896}em{position:absolute;background:#147366;top:1px;height:14px}em.neg{background:#b45432}.negative{color:#a34120}.positive{color:#116355}#dates{width:100%;margin:6px 0 4px}article{padding:14px 0;border-top:1px solid #c2d0c8}article:last-child{padding-bottom:0}article b{font-weight:660}article p{font-size:15px}article .pair a{font-size:14px}#cost{background:#eff4f0;padding:12px}#cost:empty{display:none}#explain{margin:13px 0}.pick{color:#115e52;background:#e2f1e9;border-radius:5px;padding:2px 10px;font-size:14px}.skip{color:#5b605a;background:#f0f1ee}footer{margin-top:16px}
@media(max-width:560px){nav button{font-size:14px;padding:8px 3px}section{padding:13px}#values{grid-template-columns:1fr 1fr}#values div:last-child{grid-column:1/-1}.head{align-items:flex-start;flex-direction:column}#bars button{grid-template-columns:2.5em 1fr 5.7em;gap:7px;padding:5px;font-size:14px}#dates{font-size:14px}.pair{flex-wrap:wrap}header{font-size:14px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-384 · 信用申购</small></header>
<h1>转股价值高，<span style="display:inline-block">申购更划算吗？</span></h1>
<p>只申购转股价值不低于面值的新债，开盘破发比例从 7.71% 降到 4.95%，累计期望却少了 3,049 元。换个选法，结果如何？</p>
<nav aria-label="申购规则"><button id="A">达到面值才申购</button><button id="B">同日只选最高</button></nav>
<p id="rule" class="note"></p>
<section>
<div class="head"><h2>申购期望净额</h2><label>申购年 <select id="year"></select></label></div>
<div id="values" aria-live="polite"></div>
<p id="explain"></p>
<p id="cost" class="note"></p>
<h3>各年比对照多赚或少赚多少元</h3>
<div id="bars"></div>
<small>点击年份查明细。向右为多赚，向左为少赚。首年从 9 月开始，末年截至 7 月。</small>
</section>
<section>
<h2>申购前能看到什么？</h2>
<p class="note">每百元面值的转股价值等于前收盘价除以初始转股价再乘 100。筛选用未取整的值。上市开盘价和中签率仅用于事后结算。</p>
<label>申购日 · 期望差额，从低到高<select id="dates"></select></label>
<p id="headline"></p><div id="issues" aria-live="polite"></div>
</section>
<footer>一户每只名义申购 100 万元，每签实缴 1,000 元，缴款至上市按年化 2% 计息，首日开盘卖出扣 15 基点。期望金额包含未中签，实际签数与盈亏因人而异。两项均未过观察线。未验证独立样本、资金资格和实际竞价成交。</footer>
<script>
const {tests,rows,funds}=__DATA__, $=id=>document.getElementById(id)
const fmt=v=>(v>.00499?'+':v<-.00499?'−':'')+Math.abs(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const yuan=v=>v.toLocaleString('zh-CN',{maximumFractionDigits:0})
const metric=(title,n,styled)=>'<div><small>'+title+'</small><b class="'+(styled?(n<0?'negative':'positive'):'')+'">'+fmt(n)+'</b></div>'
const years=Object.keys(tests.A.annual), groups=new Map()
for(const r of rows){if(!groups.has(r.sub)) groups.set(r.sub,[]);groups.get(r.sub).push(r)}
let k='A',year='all'
$('year').replaceChildren(...['all',...years].map(y=>new Option(y==='all'?'全期':y+' 年',y)))
$('year').onchange=()=>{year=$('year').value;paint()}
for(const key of ['A','B'])$(key).onclick=()=>{k=key;paint()}
function totals(list){
 const sum=rr=>rr.reduce((s,r)=>s+r.expected,0)
 const net=sum(list.filter(x=>x[k])),base=sum(list)/(k==='A'?1:list.length)
 return {net,base,diff:net-base}
}
function paint(){
 const a=k==='A',annual=tests[k].annual,g=year==='all'?tests[k]:annual[year]
 const label=a?'全部申购':'同日随机一只'
 for(const key of ['A','B'])$(key).setAttribute('aria-pressed',String(key===k))
 $('year').value=year
 $('rule').textContent=a?'逐只判断，转股价值达到 100 元就申购。与每只都申购比较。':'只看有多只同日申购的日期。选转股价值最高的一只，与同日等概率选一只的期望比较。'
 $('values').innerHTML=metric('策略（元）',g.net)+metric(label+'（元）',g.base)+metric('差额（元）',g.delta,true)
 $('explain').textContent=g.days+' 个申购日，共 '+g.issues+' 只。提交 '+g.sent+' 次，选中券中 '+g.below+' 只开盘破发。平均每'+(a?'次机会':'个申购日')+'比对照'+(g.delta>=0?'多赚':'少赚')+Math.abs(g.delta/g.n).toFixed(2)+' 元。'
 $('cost').textContent=year==='all'?'按预期签数估算，策略占用本金最高 '+yuan(funds[k].peak)+' 元，'+label+'为 '+yuan(funds[a?'full':'uniform'].peak)+' 元。个人实际缴款可能更多。':''
 const max=Math.max(...years.map(y=>Math.abs(annual[y].delta)))
 for(const y of years){
  let btn=$('bar'+y)
  if(!btn){btn=document.createElement('button');btn.id='bar'+y;btn.onclick=()=>{year=y;paint()};$('bars').append(btn)}
  const v=annual[y].delta,w=50*Math.abs(v)/max
  btn.innerHTML='<span>'+y+'</span><i><em class="'+(v<0?'neg':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></em></i><span>'+fmt(v)+'</span>'
  btn.setAttribute('aria-pressed',String(y===year))
 }
 const days=[...groups.entries()].filter(([day,list])=>(year==='all'||day.startsWith(year))&&(a||list.length>1)).map(([day,list])=>[day,totals(list).diff]).sort((x,y)=>x[1]-y[1])
 $('dates').replaceChildren(...days.map(([day,value])=>new Option(day+'　'+fmt(value)+' 元',day)))
 detail()
}
function detail(){
 const list=groups.get($('dates').value),d=totals(list)
 $('headline').textContent='当天策略 '+fmt(d.net)+' 元，对照 '+fmt(d.base)+' 元。'
 $('issues').replaceChildren()
 for(const r of [...list].sort((a,b)=>b.parity-a.parity)){
  const article=document.createElement('article')
  const line=document.createElement('div'),title=document.createElement('b'),status=document.createElement('span')
  line.className='pair';title.textContent=r.code+'　'+r.name
  status.textContent=r[k]?'申购':'跳过';status.className='pick'+(r[k]?'':' skip')
  line.append(title,status)
  const before=document.createElement('p'),after=document.createElement('p')
  before.textContent=r.prev+' 正股收盘 '+r.close.toFixed(2)+' 元，初始转股价 '+r.strike.toFixed(2)+' 元，转股价值 '+r.parity.toFixed(2)+' 元。'
  after.textContent=r.listing+' 上市，开盘 '+r.opening+' 元。每签净额 '+fmt(r.gain)+' 元，预计中 '+r.hands.toFixed(4)+' 签。若申购，期望净额 '+fmt(r.expected)+' 元。'
  const links=document.createElement('div');links.className='pair'
  for(const [label,url] of [['发行条款 ↗',r.url],['中签率公告 ↗','https://static.cninfo.com.cn/'+r.notice]]){
   const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=label;links.append(link)
  }
  article.append(line,before,after,links);$('issues').append(article)
 }
}
$('dates').onchange=detail
paint()
</script></html>
