<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>公告前买跨式 · L-286</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:900px;padding:20px 14px 42px;background:#f0f4f6;color:#193445;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}header,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between}section{padding:17px;margin-top:16px;background:white;border-radius:13px}h1{margin:12px 0 3px;font-size:clamp(24px,4vw,32px)}h2{margin:4px 0 6px;font-size:19px}p{margin:7px 0 12px}a{color:#0c6c65}small{color:#466373}select,button{font:inherit;padding:5px 8px;max-width:100%;border-radius:6px;color:inherit;background:white;border:1px solid #95aab6}input,svg{display:block;width:100%;accent-color:#087966}input{margin:13px 0}button:disabled{opacity:.45}table{border-collapse:collapse;margin:8px 0 15px;width:100%}td,th{text-align:right;border-bottom:1px solid #d8e4e8;padding:6px 0}td:first-child,th:first-child{text-align:left}.loss{color:#a84627}.win{color:#006b59}#sum{font-weight:650;font-size:18px;margin-top:10px}#focus{margin-top:16px}#flag{color:#9c4927}@media(max-width:460px){section{padding:12px}table{font-size:14px}}
</style>
<header><small>公告与期权 · L-286</small><a href="RESULTS.md">返回研究报告</a></header>
<h1>消息公布后，波动够付两份权利金吗？</h1><p>计划公布日前一交易日开盘，各买一张同到期、同执行价的看涨与看跌期权。公布日之后首个交易日开盘卖出。</p>
<section><nav><select id="kind" aria-label="指数"><option value="IO">沪深 300</option><option value="HO">上证 50</option><option value="MO">中证 1000</option></select><select id="news" aria-label="消息"><option value="CPI">居民消费价格指数 CPI</option><option value="PMI">采购经理指数 PMI</option></select></nav>
<div id="sum"></div><small>每根柱表示一次净额，绿色盈利，橙色亏损。横轴按计划日期排列，灰底为选中事件。</small>
<svg viewBox="0 0 620 208" id="plot" role="img" aria-label="每次交易的盈亏"></svg>
<input id="pos" type="range" min="0" max="64" aria-label="事件次序">
<nav><button id="prev">上一笔</button><button id="next">下一笔</button><button id="min">最差</button><button id="mid">中间</button><button id="max">最好</button></nav>
<div id="focus"></div><div id="table"></div>
<p id="fees"></p><div id="compare"></div><small id="flag"></small></section>
<p><small>报价单位为指数点。期权每点 100 元，每条腿每次扣 0.4 点及 30 元。收益基点的分母为选约时期货结算价乘 100。对照只用于历史比较，无法确认开盘时两腿能同时成交。</small></p>
<script>
const data=DATAHERE,el=id=>document.getElementById(id),fmt=x=>x.toLocaleString('zh-CN',{maximumFractionDigits:2}),ink=x=>'<strong class="'+(x<0?'loss':'win')+'">'+fmt(x)+' 元</strong>'
let rows
function choose(which){
 const sorted=rows.map((r,j)=>[r[8],j]).sort((a,b)=>a[0]-b[0]);el('pos').value=sorted[which==='min'?0:which==='max'?sorted.length-1:Math.floor(sorted.length/2)][1];draw()
}
function loadGroup(){
 rows=data[el('kind').value+'_'+el('news').value]
 el('sum').innerHTML=rows.length+' 笔中 '+rows.filter(r=>r[7]>0).length+' 笔盈利，累计 '+ink(rows.reduce((s,r)=>s+r[7],0))
 el('pos').max=rows.length-1;choose('mid')
}
function draw(){
 const i=+el('pos').value,[date,ym,B,E,K,a,b,p,bp,other,flag]=rows[i],w=600/rows.length,v=rows.map(r=>r[7]),high=Math.max(...v),low=Math.min(...v),y=x=>8+162*(high-x)/(high-low)
 el('plot').innerHTML='<rect fill="#e2e9eb" x="'+(9+i*w)+'" width="'+(w+1)+'" height="175"/><path stroke="#6c8796" d="M10 '+y(0)+'H610"/>'+v.map((r,j)=>'<rect x="'+(10+j*w)+'" width="'+(w-2)+'" y="'+Math.min(y(r),y(0))+'" height="'+Math.max(1,Math.abs(y(r)-y(0)))+'" fill="'+(r<0?'#b95330':'#147765')+'"><title>'+rows[j][0]+' · '+fmt(r)+' 元</title></rect>').join('')+'<g font-size="18" fill="#536878"><text x="10" y="199">'+rows[0][0].slice(0,7)+'</text><text x="526" y="199">'+rows.at(-1)[0].slice(0,7)+'</text></g>'
 el('prev').disabled=i===0;el('next').disabled=i===rows.length-1
 el('focus').innerHTML='<h2>'+date+' · '+el('news').value+'　'+ink(p)+'</h2><small>'+B+' 买入，'+E+' 卖出。'+el('kind').value+ym+'，执行价 '+K+' 点。</small>'
 el('table').innerHTML='<table><tr><th>合约</th><th>买入日开</th><th>卖出日开</th><th>净额</th></tr>'+['看涨','看跌','同期货'].map((label,j)=>'<tr><td>'+label+'</td><td>'+a[j]+'</td><td>'+b[j]+'</td><td>'+(j===2?'参照':ink(Math.round((b[j]-a[j])*100)-140))+'</td></tr>').join('')+'</table>'
 el('fees').textContent='两腿毛额 '+fmt(p+280)+' 元，滑点与费用合计 280 元。'
 el('compare').textContent='本笔净收益 '+bp+' 基点。'+(other.length?'五个普通窗口毛收益均值 '+fmt(other.reduce((x,y)=>x+y)/5)+' 基点。':'未找到五个合格对照。')
 el('flag').textContent=flag?'两腿推算的价格与期货开盘偏差超过 0.5%，两者成交时刻可能不同。':''
}
for(const k of ['kind','news'])el(k).oninput=loadGroup
el('pos').oninput=draw
for(const k of ['prev','next'])el(k).onclick=()=>{el('pos').value=+el('pos').value+(k==='next'?1:-1);draw()}
for(const k of ['min','mid','max'])el(k).onclick=()=>choose(k)
loadGroup()
</script></html>
