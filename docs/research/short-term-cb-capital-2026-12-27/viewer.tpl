<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>一百万转债底仓，多少资金能动用？ · L-297</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#183953;font:16px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(860px,92%);margin:clamp(16px,4vw,44px) auto}
h1{font-size:clamp(23px,4vw,36px);margin:16px 0 10px;line-height:1.28}
p{margin:8px 0 18px;max-width:46em}
a{color:#00665d;text-underline-offset:4px}
select,button,input{font:inherit;color:inherit;cursor:pointer;min-height:44px}
select{background:white;max-width:100%;padding:6px 8px;border:1px solid #648299;border-radius:5px}
label{font-weight:600}
button{background:#edf4fa;border:none;padding:5px 12px;border-radius:4px}
button:hover{background:#d9e9f6}
:focus-visible{outline:3px solid #9c4705;outline-offset:3px}
.flex{display:flex;align-items:center;justify-content:space-between;gap:7px;flex-wrap:wrap}
#note{font-size:15px;color:#49657a;min-height:3em}
#inspect{border-top:1px solid #c4d3de;padding:10px 0}
output{font-size:19px;font-weight:650}
h2{font-size:17px;margin:0}
.track{display:flex;background:#f2f6f9;margin:6px 0 15px;height:26px}
.part{display:block;flex:none}
.cash{background:#007568}
.bonds{background:#37639d}
.blocked{background:repeating-linear-gradient(125deg,#ae4c18 0 4px,#ffdabc 4px 7px)}
.coupon{background:#7c50a2}
#day{width:100%;margin:0;accent-color:#007568}
table{width:100%;border-collapse:collapse}
td,th{padding:6px 0;text-align:right}
th{font-weight:550}
th:first-child{text-align:left}
tbody tr{border-top:1px solid #dce7ef}
i{display:inline-block;height:12px;width:12px;margin-right:6px}
#answer{background:#edf4fa;padding:14px 16px;margin-top:16px}
#answer p{margin:4px 0 0}
#answer strong{font-size:19px;color:#143653}
small{display:block;color:#49657a;margin-top:12px;font-size:14px}
@media(max-width:550px){select{width:100%;font-size:15px}button{font-size:14px;padding:4px 8px}td,th{font-size:14px}output{font-size:16px}.track{height:20px}i{width:9px;margin-right:4px}#note{min-height:0}#answer{padding:12px}}
</style>
<main>
<a href="RESULTS.md">查看 L-297 审计报告</a>
<h1>账面上的钱，多少能拿来换仓？</h1>
<p>两个账户各从 100 万元开始，按同一规则持有低溢价转债。其中一个在正股封板后次日卖出转债，收盘尝试买回。</p>
<div class="flex"><label for="mode">退出与成交假设</label>
<select id="mode">
<option value="checked">补核三份公告</option>
<option value="slip">补核公告，每端再损失 0.5%</option>
<option value="notice">按本地公告日期</option>
<option value="stress">本地公告，每端再损失 0.5%</option>
<option value="scheduled">等到换仓日卖出</option>
<option value="bridge">换仓时允许垫款</option>
</select></div>
<p id="note"></p>
<section id="inspect" aria-label="逐日收盘资金">
<div class="flex"><output for="day"></output><div><button id="peak">待卖最多</button> <button id="end">期末</button></div></div>
<input type="range" id="day" aria-label="选择交易日" min="0">
<div id="bars" aria-hidden="true"></div>
<table><thead><tr><th>金额（元）</th><th>持有</th><th>暂卖</th></tr></thead><tbody></tbody></table>
</section>
<div id="answer" aria-live="polite"></div>
<small>斜纹为已到卖出日、仍按最近报价估值的仓位，不计入可用现金。应收票息单列。金额四舍五入到元，横条始终以两个账户全期最高权益为满格。</small>
<small>以日线模拟，未验证竞价成交。公告补核属于事后检查，不能推断已穷尽更早的公告。数据止于 2023 年 10 月 9 日。</small>
</main>
<script>
const {days,series,changes,stats}=__DATA__
const el=s=>document.querySelector(s),mode=el('#mode'),day=el('#day')
const fields=['cash','bonds','blocked','coupon'],labels=['可用现金','持仓','待卖','应收票息']
const total=v=>v.reduce((a,b)=>a+b,0)
const fmt=v=>Math.round(v).toLocaleString('zh-CN')
const diff=v=>(v<0?'少':'多')+fmt(Math.abs(v))+' 元'
const notes={
 checked:'用三份发行人公告补齐到期提示，按下一交易日收盘退出。',
 slip:'补齐三份公告后，暂卖价再低 0.5%，买回价再高 0.5%，逐笔重算现金。',
 notice:'本地赎回日期加正邦停牌公告。三只到期券的日期晚于最后交易，仍按旧价估值。',
 stress:'沿用本地公告日期和正邦停牌公告，暂卖及买回每端再损失 0.5%。',
 scheduled:'只在换仓时清仓。停牌且未恢复交易的券按最近价冻结，实际兑付未入账。',
 bridge:'仅作理想对照。等到换仓日卖出，允许用同一收盘卖款为买单垫款。'
}
day.max=days.length-1;day.value=day.max
let hold,exit,scale
function draw(){
 const i=+day.value,vals=[hold[i],exit[i]]
 el('output').textContent=days[i];day.setAttribute('aria-valuetext',days[i])
 el('#bars').innerHTML=vals.map((v,j)=>'<div class="flex"><h2>'+(j?'暂卖':'持有')+'</h2><b>'+fmt(total(v))+' 元</b></div><div class="track">'+v.map((n,h)=>'<span class="part '+fields[h]+'" style="width:'+100*n/scale+'%"></span>').join('')+'</div>').join('')
 el('tbody').innerHTML=labels.map((label,j)=>'<tr><th scope="row"><i class="'+fields[j]+'"></i>'+label+'</th><td>'+fmt(vals[0][j])+'</td><td>'+fmt(vals[1][j])+'</td></tr>').join('')
}
function update(){
 const m=mode.value,chg=changes[m],[n,skips,frozen,loan]=stats[m+'_exit']
 hold=series[m+'_hold'];exit=series[m+'_exit']
 scale=Math.max(...hold.map(total),...exit.map(total))
 el('#note').textContent=notes[m]
 el('#answer').innerHTML='<strong>期末暂卖账户比持有'+diff(chg.total)+'</strong><p>仅看 2022 年 8 月起的增量，暂卖比持有'+diff(chg.recent)+'。全期暂卖 '+n+' 笔，'+(loan?'最高需垫款 '+fmt(loan)+' 元':'换仓时现金不足跳过 '+skips+' 笔买单')+'，期末仍有 '+frozen+' 只未清。</p>'
 el('#peak').onclick=()=>{const f=exit.map(v=>v[2]);day.value=f.indexOf(Math.max(...f));draw()}
 draw()
}
el('#end').onclick=()=>{day.value=day.max;draw()}
mode.onchange=update;day.oninput=draw;update()
</script>
</html>
