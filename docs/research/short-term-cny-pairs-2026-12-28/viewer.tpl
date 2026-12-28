<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>春节中盘与同行配对｜L-351</title>
<style>
*{box-sizing:border-box}
:root{--ink:#162f33;--muted:#506467;--red:#ae361c;--green:#00685d;--line:#dcded5}
body{margin:0;background:#fafaf5;color:var(--ink);font:15px/1.65 "PingFang SC","Microsoft Yahei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1040px;padding:26px clamp(14px,4vw,48px) 48px;margin:auto}
header,nav,.options{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{border-top:4px solid var(--ink);padding-top:10px;justify-content:space-between;color:var(--muted);font-size:13px}
a{color:var(--green);text-underline-offset:4px}
h1{font:700 clamp(27px,4.3vw,45px)/1.25 "Songti SC","STSong",serif;margin:26px 0 8px;letter-spacing:-.02em}
p{margin:6px 0 16px;color:var(--muted)}
button,select{color:inherit;background:none;font:inherit;border:0;cursor:pointer}
nav{gap:26px;border-bottom:1px solid var(--line)}
button{padding:10px 0;border-bottom:3px solid transparent}
button[aria-pressed=true]{color:var(--red);font-weight:700;border-color:currentColor}
.options{justify-content:space-between;padding:17px 0 12px}
select{border:1px solid #9caea7;padding:7px 10px;border-radius:5px;max-width:100%}
#stat{font-size:16px;font-weight:650}
#guide,footer,.body{font-size:14px;color:var(--muted)}
.grid{display:grid;grid-template-columns:68px 1fr 102px 102px 100px;align-items:center;gap:12px;text-align:right}
.heading{font-size:13px;background:var(--ink);color:white;padding:8px 12px}
.grid>:first-child,.grid>:nth-child(2){text-align:left}
summary{cursor:pointer;list-style:none;padding:8px 12px;min-height:44px;font-size:15px}
summary::-webkit-details-marker{display:none}
details{border-bottom:1px solid var(--line)}
summary:hover,details[open]{background:#eef1ea}
summary b:before{content:'＋';color:var(--muted);margin-right:5px}
details[open] summary b:before{content:'−'}
.pos{color:var(--red)}.neg{color:var(--green)}
.track{height:18px;position:relative;background:linear-gradient(to right,transparent calc(50% - .5px),#91a19f calc(50% - .5px),#91a19f calc(50% + .5px),transparent calc(50% + .5px))}
i{position:absolute;top:4px;height:10px;background:currentColor;border-radius:1px}
.body{padding:4px 16px 16px;line-height:1.9}
.muted{color:var(--muted);font-size:13px}
footer{padding-top:18px}
@media(max-width:650px){
.grid{grid-template-columns:52px minmax(0,1fr) 62px 62px 58px;gap:3px;font-size:12px;padding:8px 3px}
summary b:before{margin-right:2px}
.muted{font-size:12px}
.options{gap:8px}
#stat{font-size:14px}
.body{font-size:13px;padding:3px 10px 14px}
}
@media(max-width:365px){.grid{grid-template-columns:46px minmax(0,1fr) 54px 54px 51px;gap:2px;font-size:11px}}
h1{text-wrap:balance}.totals{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0 18px;padding:14px 12px;border-block:1px solid #c9d1ca;background:#edf1e9}
.totals strong{display:block;font-size:clamp(18px,4.7vw,29px);line-height:1.5}
.totals small{color:var(--muted)}.options label{display:flex;align-items:center;gap:8px}
nav{gap:22px}button:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid #ae5c1b;outline-offset:2px}
@media(max-width:520px){.options label{width:100%}select{flex:1}.totals{font-size:13px;padding:10px 6px}.totals small{font-size:12px}nav{gap:16px}}
</style>
<main>
<header><span>L-351　/　春节中盘复核</span><a href="RESULTS.md">← 回测报告</a></header>
<h1>找到相似的大盘股后，中盘还领先吗？</h1>
<p>把同行业、节前涨跌、波动和成交活跃度接近的股票两两配对。每对各一只中盘和大盘股，比较六个交易日的毛收益。</p>
<nav aria-label="比较假期"><button id="cny">春节</button><button id="oct">国庆</button><button id="contrast">春节减国庆</button></nav>
<div class="options">
<label>年份<select id="period"><option value="2006">2006 至 2023 年</option><option value="2014">2014 至 2023 年</option><option value="2016">2016 至 2023 年</option></select></label>
<label>指标<select id="metric"><option value="six">六日毛收益差</option><option value="before">节前三日收益差</option><option value="gap">休市跳空差</option><option value="post">复市开盘至第三日</option><option value="postRatio">复市量比差</option><option value="rho">复市量价秩相关</option></select></label>
</div>
<div class="totals" aria-live="polite"><span><small id="label"></small><strong id="mean"></strong></span><span><small>正值年份</small><strong id="wins"></strong></span><span><small>六日配对前</small><strong id="base"></strong></span></div>
<p id="guide"></p>
<div class="grid heading"><span>年份</span><span id="title"></span><span>春节</span><span>国庆</span><span>两者差</span></div>
<section id="rows" aria-label="逐年配对结果"></section>
<footer>每窗按股票对等权，再逐年等权。展开年份可核对配对数量和量价表现。成交量在复市后才能看到。规模分组没有复制指数权重，结果不能当作期指交易收益。</footer>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const fmt=(x,n=3)=>(x>=0?'+':'−')+Math.abs(x).toFixed(n)
const cls=x=>x>=0?'pos':'neg'
let active='cny'
function line(tag,r){
 return tag+' · '+r.pairs+' 对，六日差从 '+fmt(100*r.unpaired_six)+' 到 '+fmt(100*r.six)+' 个百分点。复市量比中盘 '+r.mid_postRatio.toFixed(3)+' 倍，大盘 '+r.large_postRatio.toFixed(3)+' 倍，量价秩相关 '+fmt(r.rho)+'。'
}
function draw(){
 const key=el('metric').value
 const rows=data.filter(r=>r.year>=Number(el('period').value))
 const rate=key!=='postRatio'&&key!=='rho',scale=rate?100:1
 const value=(r,k)=>active==='contrast'?r.cny[k]-r.oct[k]:r[active][k]
 const avg=k=>rows.reduce((acc,r)=>acc+value(r,k),0)/rows.length
 const max=Math.max(...rows.map(r=>Math.abs(value(r,key))),1e-10)
 for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(b.id===active))
 el('title').textContent=el(active).textContent
 el('mean').textContent=fmt(avg(key)*scale)
 el('mean').className=cls(avg(key))
 el('label').textContent=rate?'均差 / 百分点':key==='rho'?'平均秩相关'+(active==='contrast'?'差':''):'均差 / 倍'
 el('wins').textContent=rows.filter(r=>value(r,key)>0).length+' / '+rows.length
 el('base').textContent=fmt(avg('unpaired_six')*100)
 el('guide').textContent=(rate?'收益按中盘减大盘，单位为百分点。':key==='rho'?'每对股票的复市量比差与复市收益差在当年的秩相关。':'复市三天成交股数均值除以节前二十日中位数，再用中盘减大盘。')+'六日配对前一栏固定使用相同行业权重和历史完整股票，单位为百分点。'
 el('rows').innerHTML=rows.map(r=>{
  const v=value(r,key), w=Math.abs(v)*50/max, a=r.cny[key], b=r.oct[key]
  const cells=[a,b,a-b].map(x=>'<span class="'+cls(x)+'">'+fmt(x*scale)+'</span>').join('')
  return '<details><summary class="grid"><b>'+r.year+'</b><span class="track"><i class="'+cls(v)+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></span>'+cells+'</summary><div class="body">'+line('春节',r.cny)+'<br>'+line('国庆',r.oct)+'</div></details>'
 }).join('')
}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>{active=b.id;draw()}
el('metric').onchange=el('period').onchange=draw
draw()
</script>
</html>
