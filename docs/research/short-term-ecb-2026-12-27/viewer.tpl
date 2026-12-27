<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>欧洲央行公告后的 37 笔 SPY 交易 · L-302</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#edf3f6;color:#142f44;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:850px;margin:auto;padding:28px 20px}
h1{font-size:clamp(22px,4vw,34px);line-height:1.4;margin:0}
p{margin:9px 0 16px}
h2{font-size:18px;margin:0}
header{padding:16px 4%;border-radius:14px 14px 0 0;background:#153a54;color:white}
section{border-radius:0 0 14px 14px;background:white;overflow:hidden}
nav,.title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}
nav{margin-bottom:12px}
select{padding:6px 10px;border-radius:6px;background:white;border:1px solid #9eb5c1;color:inherit;font:inherit;min-height:42px}
:focus-visible{outline:3px solid #a75112;outline-offset:2px}
strong{font-size:21px}
#mean{color:#8bf4d8}
#mean.loss{color:#ffca9e}
#caption{margin:6px 0 0;font-size:14px}
#graph{display:flex;height:230px;gap:3px;flex:1;position:relative}
#graph:before{content:'';position:absolute;inset:0;background:linear-gradient(transparent calc(50% - .5px),#7996a6 0 calc(50% + .5px),transparent 0)}
.plot{display:flex;padding:22px 4% 4px;gap:8px}
.y{font-size:12px;color:#4f6978;display:flex;flex-direction:column;justify-content:space-between;text-align:right;margin:-9px 0}
.slot{flex:1;position:relative}
.slot i{position:absolute;left:0;right:0;background:#08756d;min-height:1px;border-radius:2px}
.slot i.data{background:#a55e23}
.annotation,.key{display:flex;justify-content:space-between;font-size:14px;color:#486374;margin:8px 4% 8px calc(4% + 42px)}
.key{justify-content:flex-start;margin:10px 4%;gap:14px;flex-wrap:wrap}
.key span:before{content:'';display:inline-block;width:12px;height:10px;background:#08756d;margin-right:5px}
.key span:last-of-type:before{background:#a55e23}
details{margin:10px 4% 16px;font-size:14px}
summary{cursor:pointer;padding:7px 0;color:#08645f}
table{width:100%;border-collapse:collapse;text-align:right}
tr:nth-child(even){background:#eff6f7}
th,td{padding:6px 4px}
th:first-child,td:first-child{text-align:left}
aside{font-size:15px}
a{color:#08645f;text-underline-offset:4px}
@media(max-width:580px){
main{padding:16px 10px}body,aside{font-size:14px}
select{padding:3px 5px;max-width:100%}
#graph{gap:1px;height:210px}#caption{font-size:13px}
h2{font-size:16px}strong{font-size:18px}
.key,details{font-size:13px}th,td{padding:4px 1px}
}
</style>
<main>
<h1>37 笔交易的收益集中在哪几天？</h1>
<p>欧洲央行公告和记者会期间，欧元一年期利率与欧股同涨。按当天美股收盘买入 SPY、次日收盘卖出回测。</p>
<nav>
<select aria-label="筛选交易">
<option value="all">全部交易</option>
<option value="drop">去掉收益最高五笔</option>
<option value="news">退出日有就业或 CPI</option>
<option value="none">退出日无这两项</option>
</select>
<select aria-label="排列方式">
<option value="time">按日期</option>
<option value="profit">按收益降序</option>
</select>
</nav>
<header aria-live="polite">
<div class="title"><h2 id="count"></h2><strong id="mean"></strong></div>
<p id="caption"></p>
</header>
<section>
<div class="plot"><div class="y"><span>+250</span><span>0</span><span>−250</span></div><div id="graph" aria-hidden="true"></div></div>
<div class="annotation"><span id="start"></span><span id="end"></span></div>
<div class="key"><span>普通退出日</span><span>就业或 CPI 发布日</span></div>
<details><summary>逐笔查看日期和收益</summary>
<table>
<thead><tr><th>买入日</th><th>退出日</th><th>公告</th><th>净基点</th></tr></thead>
<tbody id="log"></tbody></table>
</details>
</section>
<aside>
<p>每根柱代表一笔，单位为基点。每边计 5 基点成本，含持有期间分红。1 基点等于 0.01%。</p>
<p>这组在十二项中唯一录得正净均，但只有 37 次，未达到 50 次的样本门槛。按退出日消息分组属于事后核查，无法确定涨跌原因。</p>
<a href="RESULTS.md">查看 L-302 十二项回测</a>
</aside>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const [filter,order]=document.querySelectorAll('select')
const fmt=n=>(n<0?'−':'+')+Math.abs(n).toFixed(2)
function draw(){
 const rows=data.filter((r,i)=>filter.value==='drop'?i>=5:filter.value==='news'?r.exitNews.length:filter.value==='none'?!r.exitNews.length:true)
 const time=order.value==='time'
 if(time)rows.sort((a,b)=>a.date.localeCompare(b.date))
 const avg=key=>rows.reduce((s,r)=>s+r[key],0)/rows.length
 el('count').textContent=rows.length+' 笔交易'
 el('mean').textContent='净均 '+fmt(avg('net'))+' 基点'
 el('mean').classList.toggle('loss',avg('net')<0)
 el('caption').textContent='买入后隔夜毛均 '+fmt(avg('nextGap'))+'，次日日内毛均 '+fmt(avg('nextDay'))+'。'
 el('start').textContent=time?rows[0].date:'最高收益'
 el('end').textContent=time?rows.at(-1).date:'最低收益'
 el('graph').replaceChildren()
 el('log').replaceChildren()
 for(const r of rows){
  const box=document.createElement('div')
  box.className='slot'
  const bar=document.createElement('i')
  const label=r.exitNews.length?(r.exitNews[0]==='jobs'?'就业':'CPI'):'—'
  bar.style.height=Math.abs(r.net)/5+'%'
  bar.style.top=50-Math.max(0,r.net)/5+'%'
  if(r.exitNews.length)bar.className='data'
  box.title=r.date+' 至 '+r.exit+'  '+label+'  '+fmt(r.net)+' 基点'
  box.append(bar)
  el('graph').append(box)
  const tr=document.createElement('tr')
  for(const item of [r.date,r.exit,label,fmt(r.net)]){
   const cell=document.createElement('td')
   cell.textContent=item
   tr.append(cell)
  }
  el('log').append(tr)
 }
}
filter.onchange=order.onchange=draw
draw()
</script>
</html>
