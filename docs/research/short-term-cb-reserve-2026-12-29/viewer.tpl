<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债申购备用金 · L-401</title>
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
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-401　可转债</span></nav>
<h1>中签卖款留在账户，能避免补款吗？</h1>
<p>按每只获准申购 1,000 个单位、同日先缴款再收卖款，模拟 50 万条中签路径。每个区间从空仓开始。</p>
<div class="options">
<label>申购区间<select id="period">
<option value="full">2022.08 至 2026.11</option><option value="2022">2022 年 8 月起</option><option value="2023">2023 年</option><option value="2024">2024 年</option><option value="2025">2025 年</option><option value="2026">2026 年至 11 月</option>
</select></label>
<label>初始现金<select id="reserve">
<option value="0">1,000 元</option><option value="1">2,000 元</option><option value="2" selected>3,000 元</option><option value="3">4,000 元</option><option value="4">5,000 元</option>
</select></label></div>
<section aria-live="polite">
<h2 id="when"></h2>
<small>按上市首日开盘价卖出，期间至少补一次款的模拟比例</small>
<div id="risk"></div>
<span id="miss"></span>
<div class="facts">
<div><small>出现短缺时，平均最大缺口</small><b id="peak"></b></div>
<div><small>比只回本金少了缺口的路径</small><b id="avoided"></b></div>
<div><small>比只回本金新增缺口的路径</small><b id="new"></b></div>
</div>
</section>
<section>
<h2>不同回款方式的缺口概率</h2>
<div id="chart"></div>
<small>条形长度按 0 至 100% 统一绘制。只回本金假设盈亏另结。压力情景采用首日和次日最低价中较差的净额，实际无法预先选定。</small>
</section>
<p class="note">短缺时仅记录需额外投入的金额。未出现缺口也无法保证未来安全。模型假设各券独立起号，没有实际账户流水，未验证申购资格、竞价成交和到账时间。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const percent=v=>(v*100).toFixed(4)+'%'
function show(){
 const period=data[el('period').value], idx=Number(el('reserve').value)
 const r=period.open[idx]
 el('when').textContent=period.issues+' 只转债，'+period.payDays+' 个缴款日'
 el('risk').textContent=percent(r.risk)
 el('miss').textContent='50 万条路径中有 '+r.breaches.toLocaleString('zh-CN')+' 条出现缺口'
 el('peak').textContent=r.meanPeakGapIfShort==null?'本次未出现':r.meanPeakGapIfShort.toFixed(2)+' 元'
 for(const k of ['avoided','new'])el(k).textContent=percent(r[k])
 el('chart').innerHTML=[['只回本金','principal'],['开盘卖出并留存卖款','open'],['两日较差低价卖出','stress']].map(([title,k])=>{
 const p=period[k][idx].risk
 return '<div class="item"><div class="line"><span>'+title+'</span><b>'+percent(p)+'</b></div><div class="track"><div class="bar" style="width:'+p*100+'%"></div></div></div>'
 }).join('')
}
el('period').onchange=el('reserve').onchange=show
show()
</script>
</html>
