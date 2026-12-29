<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>零股价差与整手交易 · L-406</title>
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
<nav><a href="RESULTS.md">← 回测报告</a><span>L-406 · 巴西 B3 / 2016.01 – 2023.10</span></nav>
<h1>零股价差收窄，次日买整手能赚到吗？</h1>
<p>零股与整手是同一只股票。各自用当日成交金额除以股数，算出零股相对整手的溢价，再减去前 20 日溢价中位数。</p>
<div class="options">
<div class="buttons" role="group" aria-label="零股异常价差">
<button data-rule="E1" aria-pressed="true">高出至少 50 基点</button>
<button data-rule="E2" aria-pressed="false">低于基线至少 50 基点</button>
</div>
<label>样本 <select id="part"><option value="main">全样本</option><option value="pre">截至 2019 年</option><option value="post">2020 年起</option><option value="recent">2022 年起</option><option value="exclude">剔除信号最多的股票</option></select></label>
</div>
<section aria-live="polite">
<h2><span id="count"></span> 对 · <span id="days"></span> 个信号日</h2>
<div id="bars"></div>
<strong id="comparison"></strong>
<p id="detail"></p>
</section>
<p id="method">以基点计，中央为零，左右各 100 基点。前两行比较同一股票两市场的均价差，只看次日两边都有价格的记录。均价差收窄也可能来自零股价格变化，无法按均价同时成交。</p>
<p class="note">交易只在整手市场。次日开盘进，末笔出，单边 15 基点。按日等权，主差为信号净收益减同日相似股票的毛收益。对照股票的零股价差接近自身历史水平。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const signed=n=>(n<0?'−':'+')+Math.abs(n*10000).toFixed(2)
let rule='E1'
function render(){
 const r=data[rule][el('part').value]
 el('count').textContent=r.n.toLocaleString('zh-CN')
 el('days').textContent=r.days.toLocaleString('zh-CN')
 el('bars').innerHTML=[['pairedShock','信号日异常价差'],['residual','次日相对原基线价差'],['gross','整手盘中毛收益'],['net','整手盘中净收益'],['bench','对照股盘中毛收益'],['diff','主差'],['double','双倍成本主差']].map(([key,label],i)=>{
  const v=r[key],w=Math.abs(v)*10000/2
  const heading=i===0?'<h2>价差的变化</h2>':i===2?'<h2>买入整手的结果</h2>':''
  return heading+'<div class="item"><div class="line"><span>'+label+'</span><b id="'+key+'">'+signed(v)+'</b></div><div class="track"><i class="bar '+(v<0?'neg':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div></div>'
 }).join('')
 el('comparison').textContent='主差 '+signed(r.diff)+' 基点'
 el('detail').textContent='盘中两股都不扣费，信号减对照为 '+signed(r.raw)+' 基点。价差变化覆盖 '+r.gapN.toLocaleString('zh-CN')+' 对。'
}
const buttons=document.querySelectorAll('[data-rule]')
buttons.forEach(b=>b.onclick=()=>{
 rule=b.dataset.rule
 buttons.forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
 render()
})
el('part').onchange=render
render()
</script>
</html>
