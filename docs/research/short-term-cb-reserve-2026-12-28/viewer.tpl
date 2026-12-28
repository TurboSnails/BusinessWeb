<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债申购缴款日历 · L-357</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f8fa;color:#193446;font:16px/1.6 "PingFang SC","Microsoft Yahei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:820px;margin:auto;padding:24px 20px 42px}
nav,header,.pair{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
nav,p,label,small,.row{font-size:14px;color:#465f71}
a{color:#086857;text-underline-offset:4px}
h1{font-size:clamp(22px,4vw,32px);margin:24px 0 4px;line-height:1.35;text-wrap:balance}
h2{font-size:18px;margin:0}
p{margin:6px 0 12px}
section{background:white;border-top:3px solid #193446;margin:20px 0 12px;padding:18px 22px}
button,select{color:#193446;font:inherit;background:white;cursor:pointer;max-width:100%;min-height:44px}
select{font-size:15px;border:1px solid #8ca3b2;border-radius:4px;padding:5px 8px}
:focus-visible{outline:3px solid #995228;outline-offset:2px}
.row,button{display:grid;grid-template-columns:82px 1fr 95px;align-items:center;gap:10px;padding:7px 9px;width:100%;text-align:left;border:0;border-bottom:1px solid #d8e3eb}
.row{margin-top:8px}
.row span:last-child,button strong{text-align:right}
button{font:15px/1.55 Menlo,Consolas,monospace}
button[aria-pressed=true]{background:#dff1ed;color:#064f43;font-weight:700;box-shadow:inset 4px 0 #086857}
button:hover{background:#eef6f5}
.track{background:#e7eef1;height:10px}
.track i{display:block;height:100%;background:#086857;min-width:1px}
.output{margin:14px 0 0;font-weight:600}
#help{margin-bottom:0}
#pay{width:100%;margin-top:12px}
.pair{margin:12px 0;border-bottom:1px solid #d8e3eb;padding-bottom:9px;font-size:14px}
.pair strong{font:600 17px Menlo,Consolas,monospace}
#flow{display:flex;height:24px;position:relative;margin:18px 0 7px}
#flow:after{content:'';position:absolute;top:-5px;bottom:-5px;left:var(--limit);width:2px;background:#193446;box-shadow:0 0 0 1px white}
#old,.old:before{background:#416781}
#new,.new:before{background:#ad4a20}
.legend{display:flex;gap:6px 18px;flex-wrap:wrap;font-size:14px}
.legend span:before{content:'';display:inline-block;width:10px;height:10px;margin-right:6px}
#detail{margin-top:14px}
@media(max-width:540px){main{padding:14px 10px 30px}section{padding:14px 10px}.row,button{grid-template-columns:66px 1fr 80px;gap:5px;padding:7px;font-size:14px}header select{width:100%}header{align-items:stretch}.row{font-size:13px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L–357　/　可转债</span></nav>
<h1>哪天要为转债打新补钱？</h1>
<p>2022 年 8 月至 2026 年 11 月申购，359 只，264 个缴款日。一户每只名义申购 100 万元，每签实缴 1,000 元。按历史配号和上市日历计算。</p>
<section>
<header><h2>全期至少一次超出预留</h2>
<select id="mode" aria-label="配号与释放假设">
<option value="base">各券独立起号</option><option value="aligned">起号按千号对齐</option><option value="delay">卖款再晚三天释放</option><option value="joint">同日中签集中</option>
</select></header>
<div class="row"><span>预留 / 元</span><span>0 至 100%</span><span>补款概率</span></div>
<div id="options" role="group" aria-label="预留本金"></div>
<div aria-live="polite"><div class="output" id="result"></div><p id="help"></p></div>
</section>
<section>
<header><h2>逐日查缴款</h2><select id="order" aria-label="缴款日排序">
<option value="first">首次超额概率从高到低</option><option value="point">当天超额概率从高到低</option><option value="date">按日期从早到晚</option>
</select></header>
<select id="pay" aria-label="缴款日期及券数"></select>
<div id="daily" aria-live="polite">
<p id="bonds"></p>
<div class="pair"><span>全期首次在这天超额</span><strong id="first"></strong></div>
<div class="pair"><span>这天超额，含此前已超额</span><strong id="point"></strong></div>
<div id="detail">
<h2>首次超额时的平均本金</h2>
<div id="flow" aria-hidden="true"><span id="old"></span><span id="new"></span></div>
<div class="legend"><span class="old" id="before"></span><span class="new" id="added"></span></div>
<p id="gap"></p></div>
<p id="empty" hidden>此档预留金额下，当天没有首次超额的情形。</p>
</div>
<small>按全体路径算概率。一天可能有多只券缴款，每笔资金也可能连续多日占用。全期风险只统计第一次超额。</small>
</section>
<p>假设每次都能足额缴款，上市首开卖出，当天先缴后释放，盈亏另计。未核实个人资产、额度、真实成交与资金到账。历史概率无法保证未来够用。</p>
</main>
<script>
const {data,names,audit}=__DATA__
const el=id=>document.getElementById(id)
const amount=n=>Math.round(n).toLocaleString('en-US')+' 元'
const pct=v=>v>0 && v<.000001?'<0.0001%':(100*v).toFixed(4)+'%'
const descriptions={
 base:'每券可容纳连续一千号的起点等可能。',
 aligned:'从首个配号起按一千号整块抽取，去掉末尾残块。',
 delay:'各券独立起号，所有本金比基准多占用三个自然日。',
 joint:'同日各券的中签数取同一分位，刻意让结果集中。实际排队位置相近未必一起中签。'
}
let j=2
const buttons=Array.from({length:5},(_,i)=>{
 const b=document.createElement('button')
 b.innerHTML='<span></span><span class="track"><i></i></span><strong></strong>'
 b.onclick=()=>{j=i;update()}
 el('options').appendChild(b)
 return b
})
function showDay(){
 const d=data[el('mode').value].series[Number(el('pay').value)]
 el('bonds').textContent=names[d.date].join('、')
 el('first').textContent=pct(d.first[j])
 el('point').textContent=pct(d.point[j])
 el('detail').hidden=!d.first[j]
 el('empty').hidden=!!d.first[j]
 if(!d.first[j])return
 const prior=d.old[j],add=d.new[j],total=prior+add
 el('flow').style.setProperty('--limit',100*(j+1)/total+'%')
 el('old').style.width=100*prior/total+'%'
 el('new').style.width=100*add/total+'%'
 el('before').textContent='尚未释放 '+amount(1000*prior)
 el('added').textContent='新缴 '+amount(1000*add)
 el('gap').textContent='竖线标出预留的 '+amount(1000*(j+1))+'。合计约 '+amount(1000*total)+'，超出约 '+amount(1000*(total-j-1))+'。'
}
function listDays(){
 const rows=data[el('mode').value].series
 const ids=rows.map((_,i)=>i), key=el('order').value
 if(key!=='date')ids.sort((a,b)=>rows[b][key][j]-rows[a][key][j])
 el('pay').replaceChildren(...ids.map(i=>new Option(rows[i].date+'　'+names[rows[i].date].length+' 只缴款',i)))
 showDay()
}
function update(){
 const mode=el('mode').value
 const rows=data[mode].summary
 buttons.forEach((b,i)=>{
 b.setAttribute('aria-pressed',String(i===j))
 b.firstChild.textContent=rows[i].limit.toLocaleString('en-US')
 b.querySelector('i').style.width=100*rows[i].risk+'%'
 b.lastChild.textContent=pct(rows[i].risk)
 })
 const r=rows[j]
 el('result').textContent='预留 '+amount(r.limit)+'，每万户约 '+Math.round(r.risk*10000).toLocaleString('en-US')+' 户需要补款。'
 el('help').textContent=descriptions[mode]+' 同日排在相同百分位的另一次模拟中，此档补款概率为 '+pct(audit.queue.risk[j])+'，卖款按基准释放。'
 listDays()
}
el('mode').onchange=update
el('order').onchange=listDays
el('pay').onchange=showDay
update()
</script>
</html>
