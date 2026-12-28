<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>收到强赎预警后，暂卖还是持有？ · L-353</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f5f1;color:#183543;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:890px;margin:auto;padding:24px 20px 50px}
nav,.head,.pager{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
small,nav,label,p,.pager{color:#536975;font-size:14px}
a{color:#08695e;text-underline-offset:3px}h1{font-size:clamp(23px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:26px 0 8px;text-wrap:balance}
p{margin:0 0 12px}h2{font-size:18px;margin:0}
button,select{font:inherit;color:inherit;cursor:pointer;background:white;border:1px solid #bdcacc;border-radius:5px;padding:7px 11px}
button[aria-pressed=true]{background:#0a6259;color:white;border-color:#0a6259}
button:disabled{opacity:.44;cursor:default}button:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid #ba581e;outline-offset:1px}
#choices{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:20px 0 12px}
section{margin-top:15px;padding:17px 22px 19px;background:white;border-top:3px solid #1c424c}
.stats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:16px 0 13px}
strong{display:block;font-size:clamp(18px,3.6vw,30px);line-height:1.25}
#net{color:#0a6259}
#dist{display:grid;grid-template-columns:repeat(6,1fr);gap:5px;margin:12px 0}
#dist button{font-size:13px;border:0;background:#f4f6f6;padding:8px 1px 5px;white-space:nowrap}
#dist button[aria-pressed=true]{color:#183543;box-shadow:inset 0 0 0 2px #183543}
#dist b,#dist span{display:block}#dist span{height:94px;display:flex;align-items:end;justify-content:center;margin:6px 0}
i{width:66%;background:#996031}#dist button:nth-child(n+4) i{background:#137568}
#story{padding:12px;background:#edf4f1;color:#244944;margin:8px 0 0}
#list{margin-top:10px;border-bottom:1px solid #dae1df}
summary{cursor:pointer;font-weight:600;display:grid;grid-template-columns:1.2fr 1fr 1fr;align-items:center;gap:5px;padding:11px 0;border-top:1px solid #dae1df}
summary small{font-weight:400}summary b{text-align:right}summary b:after{content:' ▾';color:#57777a}details[open] summary b:after{content:' ▴'}
details[open]{background:#f7f9f8}details p{padding:0 8px 12px;margin:0;line-height:1.9}
.pager{margin:12px 0 0}#filter{margin-top:7px}footer{margin:15px 0}
@media(max-width:610px){main{padding:14px 10px 30px}section{padding:12px 10px}
button,select,summary{font-size:13px;padding:8px 4px}small,nav,label,.pager{font-size:12px}
#dist{gap:2px}#dist button{font-size:11px}#dist span{height:70px}
h2{font-size:16px}summary{grid-template-columns:1fr 1fr 1fr;gap:2px}summary b:after{content:' ▾'}
strong{font-size:clamp(15px,4.75vw,22px)}.stats{gap:2px}#list small{font-size:11px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-353　/　可转债</span></nav>
<h1>收到强赎预警后，暂卖还是持有？</h1>
<p>假设原本持有 100 张，公告日之后首个交易日开盘卖出，五个交易日后开盘买回。正值表示暂卖占优，负值表示持有占优。</p>
<div id="choices" role="group" aria-label="前收盘转股溢价率">
<button id="W">全部预警</button><button id="H">溢价 ≥ 5%</button><button id="L">溢价 &lt; 5%</button>
</div>
<section>
<div class="head"><label>卖出年份 <select id="year"><option value="">全部</option><option>2022</option><option>2023</option><option>2024</option><option>2025</option><option>2026</option></select></label><small id="count"></small></div>
<div class="stats" aria-live="polite">
<div><small>净增量 · 百分点</small><strong id="net"></strong></div>
<div><small>暂卖占优日</small><strong id="win"></strong></div>
<div><small>每笔 100 张合计 / 元</small><strong id="profit"></strong></div>
</div>
<h2>每天多赚或少赚多少？</h2>
<small>按信号日分组，点柱子查看当天的交易。横轴为百分点。</small>
<div id="dist" role="group" aria-label="信号日净增量分布"></div>
<p id="story"></p>
</section>
<section>
<div class="head"><h2>逐笔查看</h2><label>排序 <select id="sort"><option value="low">少赚最多</option><option value="high">多赚最多</option><option value="recent">最近卖出</option><option value="wait">延迟买回优先</option></select></label></div>
<p id="filter"></p>
<small>点击展开卖出价、买回价和公告原文。右侧为每百张差额。</small>
<div id="list"></div>
<div class="pager"><button id="back">上一页</button><span id="page"></span><button id="next">下一页</button></div>
</section>
<footer><p>各笔按卖出前一日收盘市值折算，先日内等权再跨日等权。金额为逐笔加总，不代表投资组合收益。每端费用 0.15%，漏领票息按税前估计。2022 年从 8 月起，2026 年公告截至 10 月。历史模拟未验证实际成交。</p></footer>
</main>
<script>
const records=__DATA__
const $=id=>document.getElementById(id)
const sum=a=>a.reduce((s,v)=>s+v,0)
const avg=a=>sum(a)/a.length
const fmt=(v,n=3)=>(v<0?'−':'+')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
const edges=[-10,-5,0,5,10,Infinity], labels=['<−10','−10~−5','−5~0','0~5','5~10','≥10']
let group='W',index=-1,page=0,entries=[]
function list(){
 const dir=$('sort').value
 entries.sort((a,b)=>dir==='recent'?b.entry.localeCompare(a.entry):dir==='wait'?b.lateDays-a.lateDays||a.pnl-b.pnl:dir==='high'?b.pnl-a.pnl:a.pnl-b.pnl)
 const n=Math.ceil(entries.length/8)
 $('page').textContent=(page+1)+' / '+n+' 页'
 $('back').disabled=page===0
 $('next').disabled=page>=n-1
 $('list').innerHTML=entries.slice(8*page,8*page+8).map(x=>'<details><summary><span>'+x.name+'</span><small>'+x.entry+'</small><b>'+fmt(x.pnl,0)+'</b></summary><p>'+x.code+'　前收溢价 '+fmt(x.premium*100,2)+'%　<a href="https://static.cninfo.com.cn/'+x.path+'" target="_blank" rel="noopener">'+x.day+' 公告</a><br>'+x.entry+' 卖出 '+x.sell.toFixed(3)+' 元　'+x.buyDay+' 买回 '+x.buy.toFixed(3)+' 元'+(x.lateDays?'，晚 '+x.lateDays+' 个交易日':'')+'<br>两端费用 '+(x.fee*x.base*100).toFixed(2)+' 元，漏领票息 '+(x.coupon*x.base*100).toFixed(2)+' 元。净增量 '+fmt(x.net*100)+' 个百分点。</p></details>').join('')
}
function render(){
 const rows=records.filter(x=>(group==='W'||x.H===(group==='H'))&&x.entry.startsWith($('year').value))
 for(const b of $('choices').children)b.setAttribute('aria-pressed',String(b.id===group))
 const days=new Map()
 for(const x of rows){
  if(!days.has(x.entry))days.set(x.entry,[])
  days.get(x.entry).push(x)
 }
 const data=Array.from(days.values(),v=>({rows:v,net:avg(v.map(x=>x.net))*100}))
 const gains=data.filter(d=>d.net>0),losses=data.filter(d=>d.net<=0)
 $('count').textContent=data.length+' 个信号日 · '+rows.length+' 次预警'
 $('win').textContent=(100*gains.length/data.length).toFixed(1)+'%'
 $('net').textContent=fmt(avg(data.map(x=>x.net)))
 $('profit').textContent=fmt(sum(rows.map(x=>x.pnl)),0)
 $('story').textContent='暂卖占优的 '+gains.length+' 天，平均多赚 '+fmt(avg(gains.map(x=>x.net)))+' 个百分点。其余 '+losses.length+' 天，平均差额 '+fmt(avg(losses.map(x=>x.net)))+' 个百分点。'
 const bins=edges.map(()=>[])
 for(const d of data)bins[edges.findIndex(t=>d.net<t)].push(d)
 const cap=Math.max(...bins.map(b=>b.length))
 $('dist').replaceChildren(...bins.map((bin,i)=>{
  const b=document.createElement('button')
  b.innerHTML='<b>'+bin.length+' 天</b><span><i style="height:'+(100*bin.length/cap)+'%"></i></span>'+labels[i]
  b.disabled=!bin.length
  b.setAttribute('aria-pressed',String(i===index))
  b.onclick=()=>{index=index===i?-1:i;render();$('dist').children[i].focus({preventScroll:true})}
  return b
 }))
 entries=index<0?rows:bins[index].flatMap(d=>d.rows)
 $('filter').textContent=(index<0?'全部信号日':'日均 '+labels[index]+' 个百分点，再点一次清除')+' · '+entries.length+' 笔'
 page=0;list()
}
for(const b of $('choices').children)b.onclick=()=>{group=b.id;index=-1;render()}
$('year').onchange=()=>{index=-1;render()}
$('sort').onchange=()=>{page=0;list()}
$('next').onclick=()=>{page++;list()}
$('back').onclick=()=>{page--;list()}
render()
</script>
</html>
