<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>跨平台资金费差 · L-316</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1020px;padding:24px 5% 64px;background:#f6f7f8;color:#182e45;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:#195d83}header{display:flex;justify-content:space-between;color:#50647a}h1{font-size:clamp(23px,4vw,34px);line-height:1.3}label{display:inline-grid;gap:4px;margin:0 12px 10px 0;font-size:14px}
select{font:inherit;background:white;border:1px solid #93a8b8;border-radius:5px;padding:8px;color:inherit}section{background:white;border:1px solid #d9e0e8;padding:16px;margin:12px 0}#pnl{font-size:22px;font-weight:700}#legend{display:flex;flex-wrap:wrap;gap:0 18px;font-size:14px}#legend span:before{content:'';display:inline-block;vertical-align:middle;width:15px;margin-right:6px;border-top:3px solid}
#legend span:first-child{color:#146781}#legend span:nth-child(2){color:#a74b19}svg{display:block;width:100%;margin:8px 0;cursor:pointer}#labels{display:flex;justify-content:space-between;font-size:13px}small{color:#475b70}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #e5ebef;text-align:right;padding:6px 0}td:first-child{text-align:left}tr:last-child{font-weight:700}#ticket{display:grid;grid-template-columns:1fr 1fr;gap:20px;align-items:start}#ticket p{margin:6px 0;font-size:15px}h2{font-size:18px;margin:0 0 8px}
@media(max-width:660px){#ticket{grid-template-columns:1fr;gap:8px}section{padding:12px}label{margin-right:6px}#legend{gap:0 11px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><span>L-316 / 期货期权</span></header>
<h1>跨平台配对后，钱留在哪一边？</h1>
<p>两所各放 5,000 USDT，等币数做空费率高的一边、做多另一边。十天平仓，资金不跨所划转。</p>
<label>币种<select id="coin"><option>BTC</option><option>ETH</option></select></label>
<label>成交情景<select id="mode"><option value="base">基准</option><option value="double">双倍摩擦</option><option value="late">双边延迟一小时</option></select></label>
<section><div id="pnl" aria-live="polite"></div><div id="legend"><span>Binance</span><span>Bybit</span><span>合计</span></div>
<svg role="img" aria-label="初始及各笔平仓后的分所余额与合计余额，纵轴 0 至 11000 USDT" viewBox="0 0 720 264"></svg>
<div id="labels"></div>
<small>每一步代表一笔交易。纵轴从 0 至 11,000 USDT，虚线标出初始余额。点击图中位置或选择下方订单。</small></section>
<section id="ticket"><div><label>按开仓日查订单<select id="order"></select></label><h2 id="date"></h2><div id="split"></div></div><table aria-label="单笔收益分解"><tbody></tbody></table></section>
<small>信号是当天三笔已结算费率之差。只收付入场后的资金费。订单按不重叠账户顺序排列，五分钟成交均价和标记价均为模拟，未验证真实同步成交。</small>
<script>
const orders=__ORDERS__
const $=id=>document.getElementById(id), plot=document.querySelector('svg'), fmt=n=>n.toFixed(2)
let rows=[]
function setup(){
 rows=orders[$('coin').value+$('mode').value]
 $('order').replaceChildren(...rows.map((r,i)=>new Option((i+1)+'　'+r[0],String(i))))
 $('order').selectedIndex=rows.length-1
 $('pnl').textContent=rows.length+' 笔累计 '+fmt(rows.at(-1)[5]-10000)+' USDT'
 draw()
}
function draw(){
 const n=rows.length,k=$('order').selectedIndex,r=rows[k]
 const x=i=>8+704*i/n, y=v=>255-244*v/11000
 let svg=[5000,10000].map(v=>'<path d="M8 '+y(v)+'H712" stroke="#9cb1c2" stroke-dasharray="7 6"/>').join('')
 svg+='<path d="M'+x(k+1)+' 6V255" stroke="#536978" stroke-width="2"/>'
 ;['#146781','#a74b19','#182e45'].forEach((color,j)=>{
   const pts=[j===2?10000:5000,...rows.map(t=>t[3+j])].map((v,i)=>x(i)+','+y(v)).join(' ')
   svg+='<polyline points="'+pts+'" stroke="'+color+'" fill="none" stroke-width="3"/><circle cx="'+x(k+1)+'" cy="'+y(r[3+j])+'" r="6" fill="'+color+'"/>'
 })
 plot.innerHTML=svg
 $('labels').innerHTML='<span>初始</span><span>第 '+(k+1)+' 笔平仓</span><span>第 '+n+' 笔</span>'
 $('date').textContent=r[1]+' 平仓'
 $('split').innerHTML='<p>空 '+r[2]+'，多 '+(r[2]==='Bybit'?'Binance':'Bybit')+'，每边 '+r[11]+' '+$('coin').value+'</p><p>当日费差 '+fmt(Math.abs(r[10]))+' 基点<br>最高占窗内成交量 '+(r[12]*100).toFixed(3)+'%</p>'
 document.querySelector('tbody').innerHTML=['Binance 余额','Bybit 余额','合计余额','资金费净额','合约价差收益','成交成本','单笔净收益'].map((s,i)=>'<tr><td>'+s+'</td><td>'+fmt(i===5?-r[8]:r[3+i])+'</td></tr>').join('')
}
plot.onclick=e=>{const b=plot.getBoundingClientRect();$('order').selectedIndex=Math.max(0,Math.min(rows.length-1,Math.round(((e.clientX-b.left)/b.width*720-8)*rows.length/704)-1));draw()}
$('coin').onchange=$('mode').onchange=setup
$('order').onchange=draw
setup()
</script></html>
