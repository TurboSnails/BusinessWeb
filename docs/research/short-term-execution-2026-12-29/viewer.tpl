<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债暂卖回撤 · L-412</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f7f3;color:#182e37;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:auto;padding:26px 18px 45px}
nav,.options,.buttons,.line{display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
nav,small,.note,label{font-size:.88rem;color:#465e67}
nav{border-bottom:1px solid #c3cdcc;padding-bottom:14px}
a{color:#0a6563;text-underline-offset:4px}
h1{font-size:clamp(1.38rem,5.5vw,2rem);line-height:1.32;margin:26px 0 10px}
h2{font-size:1.04rem;margin:0 0 16px}
p{margin:8px 0 20px}
button,select{font:inherit;font-size:.95rem;padding:9px 15px;border:1px solid #bccbce;color:inherit;background:white;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#1c4d57;color:white;border-color:#1c4d57}
select{color:#182e37;max-width:100%}
label{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
section{background:white;border:1px solid #d5dedd;border-radius:12px;padding:clamp(15px,3vw,26px);margin:16px 0}
.line{margin-bottom:5px}
.track{background:#eef2f1;height:12px;position:relative}
.track:after{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid #56727a}
.bar{position:absolute;top:0;bottom:0;background:#007665}
.bar.neg{background:#b44724}
.item{margin-bottom:16px}
#comparison{display:block;font-size:1.25rem;padding:12px 0 4px;border-top:1px solid #d5dedd}
#detail{margin-bottom:0}
#method{border-left:3px solid #1c4d57;padding:0 0 0 12px;margin:22px 0}
@media(max-width:500px){main{padding:18px 12px}.buttons,label{width:100%}.buttons button,select{flex:auto;padding:9px 5px}.item .line{font-size:.9rem}}
</style>
<style>
.track:after{display:none}
.bar{background:#b44724}
#risk{font-size:clamp(2.1rem,6vw,2.8rem);font-weight:700;color:#953c1d}
#miss{display:block;color:#465e67}
#when{margin-bottom:8px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:12px 24px;padding:16px 0;border-top:1px solid #d5dedd;margin:16px 0 0}
.facts b{display:block;font-size:1.18rem}
</style>
<style>
.counts{display:flex;height:18px;border-radius:4px;overflow:hidden}
.counts span:first-child{background:#007665}
.counts span:nth-child(2){background:#afbfbd}
.counts span:last-child{background:#b44724}
#saving{font-size:clamp(1.7rem,6vw,2.35rem);color:#006353}
#effect{font-size:1.4rem}
#episode{width:100%}
.down{color:#a23817}
.up{color:#006353}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-412 · 低溢价转债</span></nav>
<h1>正股封板后暂卖转债，回撤中能少亏多少？</h1>
<p>比较同一段行情中，继续持有和次日开盘卖、收盘买回的账户损失。按原持有账户从前高到谷底的日期划段，逐段对齐金额。</p>
<div class="options">
<label>范围<select id="part"><option value="all">全部回撤</option><option value="deep">回撤至少 3%</option></select></label>
<label>成交<select id="price"><option value="original">原成交假设</option><option value="stress">两端各多损失 0.5%</option></select></label>
</div>
<section aria-live="polite">
<h2 id="n"></h2>
<strong id="saving"></strong>
<p id="ratio"></p>
<div class="counts" aria-hidden="true"><span></span><span></span><span></span></div>
<div class="line"><span class="up" id="better"></span><span id="equal"></span><span class="down" id="worse"></span></div>
</section>
<section>
<h2>逐段核对</h2>
<label>按原回撤深度排列<select id="episode"></select></label>
<div aria-live="polite">
<div class="facts"><div><small>原账户损失</small><b id="loss"></b></div><div><small>原账户收复前高</small><b id="recovery"></b></div></div>
<strong id="effect"></strong>
<p id="detail"></p>
</div>
</section>
<p class="note">初始 100 万元。各段损失可以反复发生，合计少亏额只计下跌阶段，不能当作期末收益。回撤起止日事后才能知道。最后一段在 2022 年初见顶，样本截至 2023 年 10 月，此后尚无新的独立回撤段验证。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const yuan=n=>Math.abs(n).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' 元'
const pct=n=>(Math.abs(n)*100).toFixed(2)+'%'
const choice=el('episode')
function detail(){
 const r=data.rows[choice.value]
 const saved=el('price').value==='stress'?r.stress_saved_cents:r.saved_cents
 el('loss').textContent=yuan(r.loss_cents/100)
 el('recovery').textContent=r.recovered||'截至样本末未收复'
 el('effect').textContent=saved===0?'两者损失相同':(saved>0?'暂卖少亏 ':'暂卖多亏 ')+yuan(saved/100)
 el('effect').className=saved>0?'up':saved<0?'down':''
 el('detail').textContent=saved===0?'这一段损失没有改变。':'差额相当于原损失的 '+pct(saved/r.loss_cents)+'。'
}
function show(){
 const key=el('part').value,d=data[key],a=d[el('price').value]
 el('n').textContent=d.count+' 段合计少亏'
 el('saving').textContent=yuan(a.saved)
 el('ratio').textContent='原账户在这些区间合计损失 '+yuan(d.holdLoss)+'，暂卖抵消了 '+pct(a.fraction)+'。'
 const counts=[a.reduced,a.unchanged,a.worse]
 document.querySelectorAll('.counts span').forEach((s,i)=>s.style.width=counts[i]*100/d.count+'%')
 for(const [i,id] of ['better','equal','worse'].entries())el(id).textContent=['少亏 ','持平 ','多亏 '][i]+counts[i]+' 段'
 const old=choice.value
 choice.replaceChildren()
 data.rows.forEach((r,i)=>{
  if(key==='deep'&&r.loss_cents*100<r.peak_cents*3)return
  choice.add(new Option(pct(r.loss_cents/r.peak_cents)+' · '+r.entry_date+' → '+r.exit_date,i))
 })
 if([...choice.options].some(o=>o.value===old))choice.value=old
 detail()
}
el('part').onchange=el('price').onchange=show
choice.onchange=detail
show()
</script>
</html>
