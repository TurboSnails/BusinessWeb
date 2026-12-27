<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>卖沽的权利金与赔付 · L-285</title>
<style>
*{box-sizing:border-box}body{max-width:890px;margin:auto;padding:20px 14px 45px;background:#f1f4f6;color:#233449;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}header,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between}section{background:white;border-radius:14px;padding:16px;margin-top:16px}h1{font-size:clamp(24px,4vw,34px);margin:14px 0 0}h2{font-size:19px;margin:0 0 6px}small{color:#506377}p{margin:6px 0 10px}select,button{border:1px solid #a1b0be;border-radius:7px;background:white;color:inherit;padding:5px 8px;font:inherit;max-width:100%}a{color:#056559}svg,input{display:block;width:100%;accent-color:#007466}input{margin:14px 0}strong{color:#007466}.bad{color:#ae4828}#total{font-size:22px;font-weight:650;margin-top:12px}#detail{border-top:1px solid #dedede;margin-top:12px;padding-top:10px}#detail b{overflow-wrap:anywhere}button:disabled{opacity:.5}
</style>
<header><small>中金所 · L-285</small><a href="RESULTS.md">研究报告</a></header>
<h1>赢了多少次，够赔一次大跌吗？</h1>
<p>每月固定卖出一张，用现金覆盖执行价乘 100 元。图中按到期月显示净损益，已扣模拟费用，资金不计利息。</p>
<section><nav><select id="kind" aria-label="标的"><option value="MO">中证 1000</option><option value="HO">上证 50</option><option value="IO">沪深 300</option></select><select id="span" aria-label="窗口"><option value="W">最后五个交易日</option><option value="Z">到期日</option></select></nav>
<div id="total"></div><div id="stats"></div>
<svg id="plot" viewBox="0 0 640 230" role="img" aria-label="各月卖沽净额，绿色为正，橙色为负"></svg>
<input id="pos" type="range" min="0" max="51" aria-label="到期月">
<nav><button id="prev">上月</button><b id="ym"></b><button id="next">下月</button><button id="worst">最大亏损</button></nav>
<div id="detail"></div></section>
<section><h2>如果再遇到一次下跌</h2><p>沿用各组平均执行价和平均实收权利金，假设多卖一张并持有至交割。拖动下方滑块改变交割价比执行价低多少。</p>
<input id="move" type="range" min="0" max="15" value="10" step="0.5" aria-label="交割价低于执行价的百分比"><p id="stress"></p><small>压力测试只看一次额外赔付。实际价格和交易条件会变化。历史胜率不能预测下一笔。</small></section>
<script>
const data=DATAHERE, el=id=>document.getElementById(id),money=x=>Math.round(x).toLocaleString('zh-CN'),ink=v=>'<strong class="'+(v<0?'bad':'')+'">'+money(v)+' 元</strong>'
let rows,profits,net
function change(){
 rows=data[el('kind').value+el('span').value];profits=rows.map(r=>r[6]-r[7]-r[8]);net=profits.reduce((a,b)=>a+b,0)
 el('total').innerHTML='累计 '+ink(net)
 el('stats').textContent=rows.length+' 笔中有 '+profits.filter(v=>v>0).length+' 笔盈利，胜率 '+(100*profits.filter(v=>v>0).length/rows.length).toFixed(1)+'%'
 el('pos').max=rows.length-1;worst();stress()
}
function worst(){el('pos').value=profits.indexOf(Math.min(...profits));draw()}
function draw(){
 const i=+el('pos').value,[id,start,end,k,op,fs,credit,paid,fee]=rows[i],n=rows.length,w=620/n,max=Math.max(...profits),min=Math.min(...profits),y=v=>12+173*(max-v)/(max-min)
 el('plot').innerHTML='<rect x="'+(9+w*i)+'" width="'+(w+2)+'" height="195" fill="#e4e8ec"/><path d="M10 '+y(0)+' H630" stroke="#647489"/>'+profits.map((v,j)=>'<rect x="'+(10+j*w)+'" width="'+(w-1.5)+'" y="'+Math.min(y(v),y(0))+'" height="'+Math.max(.6,Math.abs(y(v)-y(0)))+'" fill="'+(v>=0?'#007466':'#be512a')+'"><title>'+rows[j][2]+' · '+money(v)+' 元</title></rect>').join('')+'<g font-size="19" fill="#475a70"><text x="10" y="219">'+rows[0][2].slice(0,7)+'</text><text x="552" y="219">'+rows[n-1][2].slice(0,7)+'</text></g>'
 el('prev').disabled=i===0;el('next').disabled=i===n-1;el('ym').textContent=end.slice(0,7)
 el('detail').innerHTML='<b>'+id+'　'+ink(profits[i])+'</b><br>'+start+' 开盘 '+op+' 点，扣 0.4 点后收 '+money(credit)+' 元。<br>'+end+' 交割 '+fs+' 点，执行价 '+k+' 点，赔付 '+money(paid)+' 元，费用 '+fee+' 元。'
}
function stress(){
 const pct=+el('move').value,avg=j=>rows.reduce((a,r)=>a+r[j],0)/rows.length
 const delta=avg(6)-avg(3)*pct-30-(pct?4:0)
 el('stress').innerHTML='低于执行价 '+pct+'% 时，这一张净额 '+ink(delta)+'，累计变为 '+ink(net+delta)+'。'
}
for(const k of ['kind','span'])el(k).oninput=change
el('pos').oninput=draw;el('move').oninput=stress;el('worst').onclick=worst
for(const k of ['prev','next'])el(k).onclick=()=>{el('pos').value=+el('pos').value+(k==='next'?1:-1);draw()}
change()
</script></html>
