<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>配债后正股 · L-408</title>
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
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-408 · 沪深正股</span></nav>
<h1>配债登记结束再买股票，能等来反弹吗？</h1>
<p>两种规则都在配债资格确定后进场，只持有股票。按买入日等权，比较交易净收益与持有现金、买入五只相似股票的差额。</p>
<div class="options">
<div class="buttons" role="group" aria-label="买入规则"><button data-rule="E1" aria-pressed="true">申购日买，持一晚</button><button data-rule="E2" aria-pressed="false">放量收跌后买，持五日</button></div>
<label>比较对象<select id="base"><option value="cash">现金</option><option value="peer">相似股票</option></select></label>
</div>
<section aria-live="polite">
<h2 id="when"></h2>
<div id="bars"></div>
<strong id="comparison"></strong>
<p id="detail"></p>
</section>
<p id="method">单位为百分点，中央为零，左右各 1 个百分点。分别按各自的收益差删掉最好的十个买入日。分段按申购年份划分。</p>
<p class="note">扣除交易成本和占款，未成交记零。少数对照股票缺失卖价，按零回收处理，会抬高相对表现。两条均未通过观察线。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const fmt=n=>(n<0?'−':'+')+Math.abs(n*100).toFixed(3)
let rule='E1'
const buttons=document.querySelectorAll('[data-rule]')
function render(){
 const d=data[rule],b=d[el('base').value]
 el('when').textContent=d.signals+' 个信号 · '+d.filled+' 笔成交 · '+b.n+' 个买入日'
 el('bars').innerHTML=[['mean','全期'],['early','2021 年前'],['late','2021 年起'],['trimmed','去掉最佳十日'],['stress','滑点翻倍']].map(([key,label])=>{
  const v=b[key],w=Math.abs(v)*5000
  return '<div class="item"><div class="line"><span>'+label+'</span><b id="'+key+'">'+fmt(v)+'</b></div><div class="track"><i class="bar '+(v<0?'neg':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div></div>'
 }).join('')
 el('comparison').textContent='每次交易净均 '+fmt(d.cash.mean)+'%'
 el('detail').textContent='与相似股票相比，平均相差 '+fmt(d.peer.mean)+' 个百分点。50 万元账户累计收益 '+fmt(d.account.total)+'%。'
}
buttons.forEach(b=>b.onclick=()=>{
 rule=b.dataset.rule
 buttons.forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
 render()
})
el('base').onchange=render
render()
</script>
</html>
