<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>质押公告后的十日交易 · L-310</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#112e42;background:#f1f5f6;font:16px/1.58 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:860px;padding:28px 24px;margin:auto}a{color:#07685f;text-underline-offset:4px}
h1{margin:6px 0;font-size:clamp(22px,4vw,34px);letter-spacing:-.03em}
h2{font-size:18px;margin:0}p{margin:6px 0 16px}nav,label,.legend{display:flex;justify-content:space-between;align-items:center;gap:6px}
nav,footer,.legend{font-size:14px;color:#415b6b}
section{background:white;padding:20px;border-radius:14px 14px 0 0}
label{font-weight:bold}button,select{font:inherit;color:inherit;background:white;border:1px solid #c4d4db;border-radius:7px;cursor:pointer}
button:focus-visible,select:focus-visible{outline:3px solid #ae531e;outline-offset:2px}
select{max-width:63%;font-weight:400;padding:7px;font-size:15px}
.matrix{display:grid;grid-template-columns:22% 1fr 1fr;gap:6px 10px;align-items:center;margin:14px 0 10px}
.matrix span{color:#456171}.matrix b{text-align:center}
button{position:relative;display:grid;gap:3px;padding:5px 8px;font-weight:600;line-height:1.4}
button:hover{background:#f2f8f7}
button[aria-pressed=true]{border-color:#006d61;box-shadow:inset 0 0 0 1px #006d61;background:#dcf5ec}
.track{position:relative;height:13px;background:linear-gradient(90deg,transparent calc(50% - .5px),#7e99a9 0 calc(50% + .5px),transparent 0)}
i{position:absolute;height:8px;top:2px;border-radius:1px;background:#02796a}i.neg{background:#b65428}
.legend{flex-wrap:wrap}
article{background:#10354f;color:white;padding:20px 24px}
#count{font-size:14px;color:#c8e3ef;margin:4px 0 16px}
#metrics{display:grid;grid-template-columns:1fr 1fr 1fr;border-top:1px solid #4b6a7f;padding:12px 0 6px;color:#d6e6ef;font-size:14px}
strong{display:block;font-size:clamp(18px,3vw,27px);color:white}
#metrics div:nth-child(2) strong{color:#95eed2}
article p{font-size:14px;margin:6px 0 0}
section:last-of-type{border-radius:0 0 14px 14px}
#match{border-left:3px solid #08756d;padding:4px 12px;margin:6px 0 16px;color:#25495a;background:#eff8f6}
table{border-collapse:collapse;width:100%;text-align:right;font-size:14px}th,td{border-bottom:1px solid #d6e1e5;padding:6px 4px}
th:first-child,td:first-child{text-align:left}tr.focal{background:#edf4f7}
td:nth-child(3){width:40%}td .track{display:block}td:last-child{color:#00665a}td:last-child.loss{color:#a04a23}
caption{font-size:17px;text-align:left;font-weight:bold;padding:4px 0}
footer{padding:12px 0}
@media(max-width:550px){body{font-size:14px}main{padding:14px 10px}article,section{padding:14px 10px}.matrix{grid-template-columns:24% 1fr 1fr;gap:7px 5px}.matrix span{font-size:13px}select,article p,#count,footer{font-size:13px}.legend,#metrics{font-size:12px}button{padding:6px 4px}h2{font-size:16px}td:nth-child(3){width:25%}td,th{font-size:13px}strong{font-size:17px}}
</style>
<main>
<nav><span>沪深 A 股　/　L-310</span><a href="RESULTS.md">回测报告</a></nav>
<h1>补充质押后，阴缩阳放有用吗？</h1>
<p>2011 年至 2023 年 7 月，确认公告后次日开盘买入，十个交易日后开盘卖出。点选数字，查看该组的对照与年度表现。</p>
<section>
<label>比较八组<select aria-label="比较指标">
<option value="net">十日净均</option><option value="gross">十日毛均</option>
<option value="style">净均减风格组毛均</option><option value="industry">净均减同行毛均</option><option value="tape">净均减量价组毛均</option>
<option value="ex2018">去掉 2018 年净均</option><option value="early">2021 年前净均</option><option value="recent">2021 年起净均</option>
<option value="drop5">去最佳五天净均</option><option value="late">晚一天净均</option><option value="stress">双倍滑点净均</option>
<option value="gain">账户累计收益</option><option value="dd">账户最大回撤</option>
</select></label>
<div class="matrix" id="cells"><span>筛选条件</span><b>补充质押</b><b>再质押</b></div>
<div class="legend"><span>中线为零，向左为负</span><span id="unit"></span></div>
</section>
<article aria-live="polite">
<h2 id="rule"></h2>
<div id="count"></div>
<div id="metrics"><div>十日毛均<strong id="gross"></strong></div><div>十日净均<strong id="net"></strong></div><div>剔除 2018 年<strong id="ex2018"></strong></div></div>
<p id="account"></p>
<p id="follow"></p>
</article>
<section>
<h2 id="question">阴缩阳放的额外信息</h2>
<p id="match"></p>
<table><caption id="caption"></caption><thead><tr><th>年份</th><th>匹配天数</th><th aria-label="收益条"></th><th>十日净均</th></tr></thead><tbody id="years"></tbody></table>
</section>
<footer>
<p>“重复”指过去 60 天内出现同公司同类公告。“此前大跌”指截至信号日的二十日跌幅至少 10%。阴缩阳放要求十日内至少三阴三阳，阴线缩量和阳线放量各占至少三分之二，阳线均量至少为阴线的 1.3 倍。</p>
<p>匹配事件先同日等权，再按日期等权。买不到计零。模拟账户每笔最多 2%，每日最多五只。被动减持统计限后续 60 天有完整公告覆盖的样本，不能确认是同一股东。各行有重叠，仅为历史探索。</p>
</footer>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const groups={B:'补充质押',R:'解押后再质押'}
const names={'':'全部',R:'重复',D:'此前大跌',V:'阴缩阳放'}
const pct=(n,unit='%')=>n==null?'—':(n<0?'−':n>0?'+':'')+Math.abs(n*100).toFixed(3)+unit
const select=document.querySelector('select')
const full=k=>groups[k[0]]+' · '+names[k.slice(1)]
let active='BV'
for(const [suffix,label] of Object.entries(names)){
 const title=document.createElement('span')
 title.textContent=label
 el('cells').append(title)
 for(const group of Object.keys(groups)){
  const button=document.createElement('button')
  const k=group+suffix
  button.dataset.rule=k
  button.onclick=()=>{active=k;draw()}
  el('cells').append(button)
 }
}
function bar(x,max){
 const width=50*Math.abs(x)/max
 return '<span aria-hidden="true" class="track"><i class="'+(x<0?'neg':'')+'" style="left:'+(x<0?50-width:50)+'%;width:'+width+'%"></i></span>'
}
function draw(){
 const key=select.value
 const point=['style','industry','tape'].includes(key)
 const size=Math.max(1,Math.ceil(100*Math.max(...Object.values(data).map(d=>Math.abs(d[key])))))
 el('unit').textContent='两端为 ±'+size+(point?' 个百分点':'%')
 for(const btn of document.querySelectorAll('button')){
  const k=btn.dataset.rule
  const n=data[k][key]
  const unit=pct(n,point?'':'%')
  btn.innerHTML=unit+bar(n,size/100)
  btn.setAttribute('aria-label',full(k)+' '+unit+(point?' 个百分点':''))
  btn.setAttribute('aria-pressed',String(k===active))
 }
 const x=data[active]
 el('rule').textContent=full(active)
 el('count').textContent=x.n+' 条信号，匹配 '+x.matched+' 条 · '+x.dates+' 天，其中 '+x.days2018+' 天在 2018 年'
 for(const key of ['gross','net','ex2018'])el(key).textContent=pct(x[key])
 el('account').textContent='模拟账户买入 '+x.buys+' 笔，累计收益 '+pct(x.gain)+'，最大回撤 '+pct(x.dd)+'。'
 el('follow').textContent='可追踪的 '+x.follow+' 条信号中，'+x.active+' 条在之后 60 天出现同股被动减持或进展公告。'
 const v=data[active[0]+'V']
 el('match').textContent=groups[active[0]]+'叠加阴缩阳放后，在 '+v.twins+' 个有同形态对照的日期，净均 '+pct(v.twinOwn)+'，同日同形态且规模、动量相近的非事件股净均 '+pct(v.twinNet)+'。在 '+v.overlap+' 个可同时比较的日期，同类公告中命中组减未命中组的净均差为 '+pct(v.delta,' 个百分点')+'。'
 el('question').textContent='阴缩阳放的额外信息'
 if(x.sameDrop){
  const y=x.sameDrop
  el('question').textContent='与同样跌了至少 10% 的股票相比'
  el('match').textContent='在 '+y.days+' 个仍能配对的日期，公告组十日净均 '+pct(y.net)+'，同样超跌的近邻净均 '+pct(y.peerNet)+'。双方扣费后相差 '+pct(y.diff,' 个百分点')+'，t 值为 '+y.t.toFixed(2)+'。这是事后核查，差异的统计证据较弱。'
 }
 el('caption').textContent=full(active)+' · 逐年净收益'
 const max=Math.max(.0001,...Object.values(x.annual).map(z=>Math.abs(z.mean)))
 el('years').innerHTML=Object.entries(x.annual).map(([year,a])=>'<tr class="'+(year==='2018'?'focal':'')+'"><td>'+year+'</td><td>'+a.size+'</td><td>'+bar(a.mean,max)+'</td><td class="'+(a.mean<0?'loss':'')+'">'+pct(a.mean)+'</td></tr>').join('')
}
select.onchange=draw
draw()
</script>
</html>
