<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>阴缩阳放与基金持仓 · L-359</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f7f7;color:#17374b;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:880px;margin:auto;padding:25px 22px 45px}
nav,header,.split{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
nav,small,p,label{font-size:14px;color:#456174}
a{color:#096653;text-underline-offset:4px}
h1{font-size:clamp(23px,4vw,34px);margin:24px 0 6px;line-height:1.4;text-wrap:balance}
h2{font-size:18px;margin:0}
p{margin:5px 0 13px}
section{background:white;border-top:3px solid #17374b;padding:17px 21px;margin:20px 0 14px}
button,select{font:inherit;color:inherit;background:white;border:1px solid #97abb6;min-height:44px;cursor:pointer}
select{max-width:100%;border-radius:4px;padding:6px 8px;font-size:15px}
:focus-visible{outline:3px solid #945221;outline-offset:2px}
.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.tabs button{border-radius:4px;font-size:15px}
button[aria-pressed=true]{background:#135c55;color:white;border-color:#135c55;font-weight:600}
#note{margin:12px 0}
.split{border-top:1px solid #d4dfe3;border-bottom:1px solid #d4dfe3;padding:12px 0;margin:12px 0;display:grid;grid-template-columns:repeat(3,1fr)}
.split strong{display:block;font-size:clamp(17px,3vw,22px)}
#summary{font-weight:600}
#bands{margin-top:16px;display:grid;grid-template-columns:repeat(2,1fr);column-gap:22px}
.one{display:grid;grid-template-columns:62px 1fr 68px;align-items:center;gap:4px;width:100%;text-align:left;padding:0 3px;border:0;border-bottom:1px solid #dce5e8;font-size:14px}
.one b{text-align:right}
.one[aria-pressed=true]{background:#e6f2ef;color:#17374b;box-shadow:inset 0 -2px #135c55}
.one:hover{background:#edf4f6}
.track{background:linear-gradient(to right,transparent calc(50% - .5px),#869aa3 calc(50% - .5px),#869aa3 calc(50% + .5px),transparent calc(50% + .5px));height:24px;position:relative}
.track i{height:10px;position:absolute;top:7px;min-width:1px}
#details{margin-top:18px;padding:14px 16px;background:#edf3f5}
#details p{margin-bottom:0}
#controls{margin:10px 0 8px}
#compare{font-weight:600}
#choose{width:100%;margin-top:8px}
@media(max-width:660px){main{padding:13px 10px 32px}section{padding:13px 11px}.split{gap:4px}small{font-size:12px}.tabs button{font-size:14px;padding:4px}#bands{grid-template-columns:1fr}header select{width:100%}.one{grid-template-columns:66px 1fr 65px}.split strong{font-size:16px}#details{padding:10px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L–359　/　A 股</span></nav>
<h1>阴缩阳放时，<span style="white-space:nowrap">基金更常增持吗？</span></h1>
<p>2011 年 6 月至 2023 年 6 月。每隔半年，在最后一个交易日比较满足十日形态和未满足形态的股票。按期等权。</p>
<section>
<div class="tabs" role="group" aria-label="核对对象">
<button data-k="current">同期持仓</button><button data-k="next">随后半年</button><button data-k="trade">五日收益</button>
</div>
<p id="note"></p>
<div aria-live="polite">
<h2 id="heading"></h2>
<div class="split">
<div><small>命中组</small><strong id="yes"></strong></div>
<div><small>未命中组</small><strong id="no"></strong></div>
<div><small>相差 / 百分点</small><strong id="raw"></strong></div>
</div>
<div id="summary"></div>
<p id="range"></p>
</div>
<header id="controls"><h2>逐期比较</h2>
<select aria-label="同期持仓样本" id="mode">
<option value="current">有前后两期持仓</option><option value="stable">剔除股本变动超过 1%</option><option value="zero">缺席按零持仓估算</option>
</select></header>
<small id="caption"></small>
<div id="details" aria-live="polite">
<label>选择信号期末
<select id="choose" aria-label="信号期末"></select></label>
<p id="compare"></p><p id="detail"></p>
</div>
<div id="bands" role="group" aria-label="逐期差值"></div>
</section>
<p>增持按基金合计持股占总股本的比例上升计。持仓数据事后披露，无法识别十日内的实际交易者。五日收益未用持仓筛选。行业资料缺失使区间内退市的股票全部落选，结果可能有幸存者偏差。</p>
</main>
<script>
const {rows,totals}=__DATA__
const el=k=>document.getElementById(k)
const n=x=>x.toLocaleString('en-US')
const fmt=(v,d=3)=>(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(d)
let kind='current',series=[],key,field
const pct=v=>(kind==='trade'?fmt(v):v.toFixed(2))+'%'
function detail(){
 const i=Number(el('choose').value), r=series[i], d=r[key]
 el('compare').textContent='命中 '+pct(d.yes)+'，未命中 '+pct(d.no)+'。'+(kind==='trade'?'净均差 ':'调整后差 ')+fmt(d[field])+' 个百分点。'
 el('detail').textContent=r.day+' 收盘，'+n(d.n)+' 只中有 '+n(d.hits)+' 只符合形态。'+(kind==='trade'?'命中组未买入 '+d.missed+' 只，双倍滑点后净均 '+pct(d.double)+'。':'持有基金家数增加的比例，调整后相差 '+fmt(d.breadth)+' 个百分点。')
 document.querySelectorAll('.one').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
}
function draw(){
 const previous=el('choose').value
 const trade=kind==='trade'
 key=kind==='current'?el('mode').value:kind
 series=rows.filter(r=>r[key])
 field=trade?'raw':'increase'
 const d=totals[key]
 el('mode').hidden=kind!=='current'
 document.querySelectorAll('[data-k]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===kind)))
 el('heading').textContent=trade?'扣费后五日净均':'基金持股比例上升的股票占比'
 el('note').textContent=({current:'看形态出现前的半年，含最后十个交易日。',next:'从信号期末到下一个半年末。最后一次信号截至 2022 年 12 月。',trade:'不按持仓筛选。下一交易日开盘买入，持有五日后开盘卖出。'})[kind]+' 共 '+d.periods+' 期，'+n(d.hits)+' 次命中。'
 el('yes').textContent=pct(d.yes)
 el('no').textContent=pct(d.no)
 el('raw').textContent=fmt(d.raw)
 el('summary').textContent=(trade?'净均差 ':'控制行业、市值、涨幅、期初持仓和阴阳线根数后，相差 ')+fmt(d[field])+' 个百分点。'
 el('range').textContent='分块重抽的 95% 区间为 '+fmt(d.low)+' 至 '+fmt(d.high)+' 个百分点。'+d.positive+' 期为正。'
 el('caption').textContent=(trade?'净均差':'调整后差')+'，单位为百分点。中线为零，右侧代表命中组更高。'
 const max=Math.max(...series.map(r=>Math.abs(r[key][field])))||1
 el('choose').replaceChildren(...series.map((r,i)=>new Option(r.period,i)))
 if(previous && Number(previous)<series.length)el('choose').value=previous
 el('bands').replaceChildren(...series.map((r,i)=>{
 const b=document.createElement('button'),v=r[key][field]
 b.className='one'
 b.innerHTML='<span>'+r.period.slice(0,7)+'</span><span class="track"><i style="'+(v>=0?'left:50%;background:#146858':'right:50%;background:#ad502b')+';width:'+Math.abs(v)*50/max+'%"></i></span><b>'+fmt(v)+'</b>'
 b.onclick=()=>{el('choose').value=i;detail()}
 return b
 }))
 detail()
}
document.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{kind=b.dataset.k;draw()})
el('mode').onchange=draw
el('choose').onchange=detail
draw()
</script>
</html>
