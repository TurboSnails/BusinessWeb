<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>封板后暂卖已有转债 · L-283</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:22px 14px;max-width:900px;color:#203045;background:#f2f4f6;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}a{color:#165b72}main{background:white;padding:16px;border-radius:14px}h1{font-size:clamp(22px,4vw,34px);margin-bottom:4px}h2{font-size:18px}select,button{font:inherit;background:white;color:inherit;border:1px solid #96a9b1;padding:6px 10px;border-radius:8px}nav,header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}svg,input{display:block;width:100%}input{margin:14px 0;accent-color:#007264}#sum{font-size:22px;color:#006456;display:block;margin-top:14px}#detail div{padding:10px 0;border-top:1px solid #dee3e7}small{color:#485e73}p{margin-top:4px}
</style><header><small>转债持仓研究 · L-283</small><a href="RESULTS.md">返回报告</a></header>
<h1>封板后卖一天，多留下多少钱？</h1><p>每月固定 100 万元。只看临时卖出相对一直持有的累计差额，单位为元，未复利。</p>
<main><nav><select id="rule" aria-label="组合与信号"><option value="PA">低溢价 · 全部封板</option><option value="PE">低溢价 · 溢价扩大</option><option value="DA">双低 · 全部封板</option><option value="DE">双低 · 溢价扩大</option><option value="BA">低价 · 全部封板</option><option value="BE">低价 · 溢价扩大</option></select><select id="scenario" aria-label="执行假设"><option value="1">收盘买回</option><option value="2">双倍费用</option><option value="3">次日开盘买回</option></select></nav>
<b id="sum"></b><small id="sub"></small>
<svg id="plot" viewBox="0 0 600 203" role="img" aria-label="累计增益，灰色区域为新规后"></svg>
<input type="range" id="month" min="0" max="67" value="57" aria-label="月份">
<nav><button id="prev">上月</button><b id="stamp"></b><button id="next">下月</button></nav>
<p id="read"></p><div id="detail"></div></main>
<small>收盘价未必可以成交。未买回时按下次月度结算日与继续持有比较。旧样本探索，禁止把差额当作整个组合的收益。</small>
<script>
const data=DATAHERE
const el=id=>document.getElementById(id), money=x=>x.toLocaleString('zh-CN',{maximumFractionDigits:2})
function draw(){
const rows=data[el('rule').value],s=+el('scenario').value,i=+el('month').value,z=rows[i],v=[0]
for(const r of rows)v.push(v.at(-1)+r[s])
const low=Math.min(...v),high=Math.max(...v),x=j=>10+580*j/68,y=a=>172-155*(a-low)/(high-low)
el('sum').textContent='全期差额 '+money(v[68])+' 元'
el('sub').textContent='灰色区从 2022 年 8 月起，期间增加 '+money(v[68]-v[54])+' 元'
el('plot').innerHTML='<rect x="'+x(54)+'" width="'+(590-x(54))+'" height="177" fill="#ecedef"/><path stroke="#9ca9b5" d="M10 '+y(0)+'H590"/><polyline points="'+v.map((a,j)=>x(j)+','+y(a)).join(' ')+'" stroke="#067668" stroke-width="3" fill="none"/><path stroke="#a55613" d="M'+x(i+1)+' 5V177"/><circle r="5" fill="#a55613" cx="'+x(i+1)+'" cy="'+y(v[i+1])+'"/><g font-size="17" fill="#506379"><text x="10" y="200">2018.02</text><text x="420" y="200">2022.08</text><text x="523" y="200">2023.09</text></g>'
el('stamp').textContent=z[0]
el('read').textContent='当月 '+money(z[s])+' 元，累计 '+money(v[i+1])+' 元。'
el('detail').innerHTML=s!==1?'压力情形显示月度总额。切回收盘买回可查看原单。':z[4].map(([d,k,n,o,c,end,b,p,ok])=>'<div><b>'+d+' · '+k+'　'+money(p)+' 元</b><br>开盘 '+o+' 元卖 '+n+' 张，'+(ok?'收盘 '+c+' 元买回。':'收盘 '+c+' 元未补回，按 '+end+' 的 '+b+' 元结算。')+'</div>').join('')||'当月无操作。'
el('prev').disabled=i===0;el('next').disabled=i===67
}
for(const k of ['rule','scenario','month'])el(k).oninput=draw
for(const k of ['prev','next'])el(k).onclick=()=>{el('month').value=+el('month').value+(k==='prev'?-1:1);draw()}
draw()
</script></html>
