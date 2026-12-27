<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>经济预测发布前一夜｜美联储议息会议</title>
<style>
*{box-sizing:border-box}
body{max-width:850px;margin:auto;padding:clamp(14px,4vw,40px);background:#fbfaf5;color:#183244;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
nav,.tools,.stats,.legend,summary{display:flex;align-items:center;justify-content:space-between;gap:8px}
nav{border-bottom:1px solid #94a7af;padding-bottom:12px;color:#496774;font-size:14px}
a{color:#00695c;text-underline-offset:4px}
h1{font:700 clamp(22px,4vw,34px)/1.4 "Songti SC",serif;margin:26px 0 6px}
p{margin:0 0 18px;color:#395568}
.tools{flex-wrap:wrap}
#funds{display:flex}
select,button{font:inherit;background:none;border:1px solid #768b93;color:inherit;padding:7px 14px;cursor:pointer}
button+button{border-left:0}
button[aria-pressed=true]{color:white;background:#183244}
:focus-visible{outline:3px solid #b04200;outline-offset:2px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);margin:18px 0 10px;border-block:1px solid #98a9aa;padding:12px 0;font-size:14px}
b{display:block;font-size:clamp(21px,4vw,31px);line-height:1.4}
.legend,summary,small{font-size:14px;color:#395568}
.legend{flex-wrap:wrap;gap:6px;margin-bottom:12px}
.legend span:before{content:"";display:inline-block;width:10px;height:10px;background:#0e7968;margin-right:5px}
.legend span+span:before{background:#b55027}
details{border-bottom:1px solid #d6dedb}
summary{cursor:pointer;padding:5px 0;list-style:none}
summary::-webkit-details-marker{display:none}
summary:hover,details[open] summary{background:#eaf0ef}
summary:before{content:"+";font-size:16px;width:12px;text-align:center}
details[open] summary:before{content:"−"}
.plot{position:relative;flex:1;background:linear-gradient(90deg,transparent calc(50% - .5px),#657983 calc(50% - .5px) calc(50% + .5px),transparent calc(50% + .5px));height:21px}
i{position:absolute;top:5px;height:11px;background:#0e7968}
.neg{background:#b55027}
output{width:65px;text-align:right;font-weight:650;color:#123349}
#note{margin:18px 0 6px}
table{width:100%;font-size:14px;text-align:right;border-collapse:collapse}
th,td{padding:5px 3px}
th:first-child,td:first-child{text-align:left}
thead{background:#eef1e9}
@media(max-width:495px){.stats,.legend,table,summary{font-size:12px}button{padding:6px 12px}select{width:100%}output{width:51px}.stats{gap:2px}summary{gap:5px}}
</style>
<nav><a href="RESULTS.md">← 回测报告</a> L-321　美国 ETF</nav>
<h1>经济预测发布前一夜</h1>
<p>前一交易日收盘买入，公告日开盘卖出。可切换基金和样本，比较每年净收益。</p>
<div class="tools">
<div id="funds" role="group" aria-label="选择基金"><button aria-pressed="true">SPY</button><button aria-pressed="false">IEF</button><button aria-pressed="false">TLT</button></div>
<select id="mode" aria-label="样本与成本"><option value="all">全部预测会议夜</option><option value="pre">2013 至 2018 年</option><option value="post">2019 年起</option><option value="trim">去掉最赚的五晚</option><option value="clean">排除同日通胀或就业报告</option><option value="stress">双倍费用</option></select>
</div>
<div aria-live="polite">
<div class="stats"><div>每晚净均<b id="avg"></b></div><div>相对普通议息夜<b id="a"></b></div><div>相对同月对照<b id="b"></b></div></div>
<p id="label"></p>
</div>
<div class="legend"><span>盈利</span><span>亏损</span><small>中线为零 · 展开年份看逐笔数据</small></div>
<section id="years" aria-label="历年每晚净均"></section>
<p id="note"></p>
<small>两项差值均用策略净收益减对照毛收益。普通议息夜按同年取均值，同月对照只取同一星期几的非议息夜。* 表示开盘当天也发布 CPI 或就业报告。去掉高收益交易仅用于检验集中度。</small>
<script>
const data=__EVENTS__
const el=id=>document.getElementById(id)
let fund='SPY'
const fmt=x=>(x>0?'+':'')+x.toFixed(2).replace('-','−')
const mean=(rows,key)=>rows.reduce((s,r)=>s+r[key],0)/rows.length
const names={SPY:'标普 500',IEF:'7 至 10 年期美债',TLT:'20 年以上美债'}
function render(){
 const mode=el('mode').value
 const key=mode==='stress'?'stress':'net'
 let rows=data[fund]
 if(mode==='trim')rows=[...rows].sort((a,b)=>b.net-a.net).slice(5).sort((a,b)=>a.date.localeCompare(b.date))
 if(mode==='pre')rows=rows.filter(r=>r.date<'2019')
 if(mode==='post')rows=rows.filter(r=>r.date>='2019')
 if(mode==='clean')rows=rows.filter(r=>!r.bls)
 const avg=mean(rows,key)
 el('avg').textContent=fmt(avg)
 el('a').textContent=fmt(avg-mean(rows,'A'))
 el('b').textContent=fmt(avg-mean(rows,'B'))
 el('label').textContent=names[fund]+' · '+rows.length+' 晚 · 每边 '+(key==='stress'?10:5)+' 基点 · 单位为基点'
 const byYear=[...new Set(rows.map(r=>r.date.slice(0,4)))].map(y=>{
  const list=rows.filter(r=>r.date.startsWith(y))
  return {y,list,v:mean(list,key)}
 })
 const scale=Math.max(...byYear.map(r=>Math.abs(r.v)),1)
 el('years').innerHTML=byYear.map(({y,list,v})=>{
  const width=Math.abs(v)/scale*49
  return '<details><summary>'+y+' 年　'+list.length+' 晚<div class="plot"><i class="'+(v<0?'neg':'')+'" style="width:'+width+'%;left:'+(v<0?50-width:50)+'%"></i></div><output>'+fmt(v)+'</output></summary><table><thead><tr><th>卖出日</th><th>净收益</th><th>普通议息</th><th>同月对照</th></tr></thead><tbody>'+list.map(r=>'<tr><td>'+r.date+(r.bls?' *':'')+'</td><td>'+fmt(r[key])+'</td><td>'+fmt(r.A)+'</td><td>'+fmt(r.B)+'</td></tr>').join('')+'</tbody></table></details>'
 }).join('')
 el('note').textContent='每晚毛均 '+fmt(mean(rows,'gross'))+' 基点，扣费后 '+rows.filter(r=>r[key]>0).length+' 晚盈利。样本截至 2026 年 11 月 27 日。'
}
document.querySelectorAll('button').forEach(button=>button.onclick=()=>{
 fund=button.textContent
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)))
 render()
})
el('mode').onchange=render
render()
</script>
</html>
