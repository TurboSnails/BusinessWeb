<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>季度与永续合约的十日价差 · L-337</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:900px;background:#f5f6f2;color:#172f40;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:22px clamp(14px,4vw,32px) 56px}
header,.pair,section h2{display:flex;justify-content:space-between;align-items:center;gap:8px}a{color:#155e62;text-underline-offset:4px}small,footer,header{font-size:14px;color:#475f69}h1{font-size:clamp(22px,4vw,31px);margin:24px 0 6px;line-height:1.3}h2{font-size:19px;margin:0 0 5px}p{margin:6px 0 15px}
#rules{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:22px 0}button,select{cursor:pointer;color:inherit;border:1px solid #a4b5b7;border-radius:5px;background:white;padding:10px;font:inherit;font-size:14px}button:hover{border-color:#17615f}button{text-align:left}button b{display:block;font-size:21px}button span{float:right;line-height:35px;font-size:13px}
button[aria-pressed=true]{background:#153f4d;border-color:#153f4d;color:white}section{background:white;padding:clamp(12px,3vw,24px);border-top:3px solid #153f4d;margin-bottom:20px}#parts{margin:16px 0}.part{display:grid;grid-template-columns:5em 1fr 5em;align-items:center;gap:5px;padding:5px 0;font-size:15px}.part b{text-align:right}.part:last-child{border-top:1px solid #dae3e3;font-weight:bold}
.bar{background:linear-gradient(90deg,transparent calc(50% - .5px),#79949a calc(50% - .5px) calc(50% + .5px),transparent calc(50% + .5px))}.bar i{display:block;height:14px;background:#15776a}.bar .loss{background:#ae5029}
#money{background:#e8f1ee;padding:14px;margin:14px 0 0}#inputs{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}label{font-size:14px}select{display:block;margin-top:3px;padding:8px 2px}#count{font-size:23px;color:#135b58}#strip{display:flex;gap:2px;margin:8px 0 12px}#strip i{flex:1;height:25px;background:#137065}#strip .low{background:#ead2bf}table{border-collapse:collapse;width:100%;margin-top:8px;font-size:14px}td,th{text-align:right;padding:7px 2px;border-bottom:1px solid #dbe2df}td:first-child,th:first-child{text-align:left}summary{cursor:pointer;font-weight:bold;margin-top:16px}.miss{color:#a33e0d}footer{padding:0 4px}#choice{font-weight:normal;font-size:14px}
@media(max-width:480px){button,button span,td,th{font-size:12px}button{padding:9px 6px}button b{font-size:16px}button span{line-height:26px}.part{font-size:13px}section h2{display:block}#choice{display:block}#inputs{gap:8px}#rules{gap:5px}#count{font-size:20px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><span>L-337 · 期货期权</span></header>
<h1>季度与永续之间，价差够付成本吗？</h1>
<p>每组同时做多和做空等量标的。选一个方向，查看十日净均及成交量能否覆盖订单。</p>
<div id="rules"></div>
<section><h2>十日收益拆解 <span id="choice"></span></h2>
<small>按账户资金折算，单位为基点。100 基点等于 1%。每个触发日权重相同。</small>
<div id="parts"></div><p id="stats"></p><div id="money"></div>
</section>
<section><h2>同一分钟，两边的量够吗？</h2>
<small>沿用原账户每笔数量。每分钟取两边较少的成交量，再按所选比例累加。开仓与平仓都足量才算覆盖。</small>
<div id="inputs">
<label>成交窗口<select id="span"><option value="5">5 分钟</option><option value="60">60 分钟</option></select></label>
<label>成交方向<select id="kind"><option value="total">全部成交</option><option value="side">同向主动成交</option></select></label>
<label>最多占比<select id="share"><option value="100">1%</option><option value="1">100%</option></select></label>
</div>
<div aria-live="polite"><b id="count"></b><div id="strip"></div><p id="info"></p></div>
<small>从左至右按时间排序。深绿表示量够，浅橙表示不足。更换假设只改变容量核查，账户盈亏保持原值。同分钟成交不能保证同时成交。</small>
<details><summary>逐笔查看开仓与平仓</summary>
<small>覆盖率为可用成交量除以订单量，低于 100% 表示量不足。末列是原模拟盈亏，单位 USDT。</small>
<table><thead><tr><th>开仓日</th><th>开仓</th><th>平仓</th><th>盈亏</th></tr></thead><tbody id="orders"></tbody></table>
</details></section>
<footer>2021 年二季度至 2026 年三季度。账户初始 10,000 USDT，每条腿按约 35% 的资金计算名义金额。四条规则都未达到观察线。数据有重叠，无独立留出。</footer>
<script>
const all=__DATA__,$=id=>document.getElementById(id),fmt=(v,n=2)=>(v>0?'+':'')+v.toFixed(n)
let key='BTCQ'
function name(k){return k.slice(0,3)+' · '+(k.endsWith('Q')?'卖季度，买永续':'买季度，卖永续')}
for(const [k,r] of Object.entries(all)){
 const b=document.createElement('button')
 b.id=k;b.innerHTML=name(k)+'<span>'+r.base.n+' 天</span><b>'+fmt(100*r.base.mean,3)+'%</b>'
 b.onclick=()=>{key=k;draw()};$('rules').append(b)
}
function draw(){
 const r=all[key],d=r.details,a=r.accounts
 document.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',el.id===key?'true':'false'))
 $('choice').textContent=name(key)
 $('parts').innerHTML=[['合约价差',d.spread],['资金费',d.fund],['交易成本',-d.cost],['十日净均',r.base.mean]].map(([s,v])=>{
 const w=Math.abs(v)*10000/40*50
 return '<div class="part">'+s+'<div class="bar"><i class="'+(v<0?'loss':'')+'" style="width:'+w+'%;margin-left:'+(v<0?50-w:50)+'%"></i></div><b>'+fmt(v*10000)+'</b></div>'
 }).join('')
 $('stats').textContent='同方向未触发日净均 '+fmt(r.base.control*10000)+' 基点。手续费和滑点翻倍后，触发日净均 '+fmt(r.stress.double.mean*10000)+' 基点。'
 $('money').textContent='账户持仓期间不重复入场。共 '+a.normal.n+' 笔，累计 '+fmt(a.normal.profit)+' USDT，扣除盈利最高的五笔后为 '+fmt(a.normal.minus5)+' USDT。成本翻倍后为 '+fmt(a.double.profit)+' USDT。'
 capacity()
}
function capacity(){
 const t=all[key].trades,m=$('kind').value+$('span').value,n=Number($('share').value)
 const ok=r=>r[m]>=n-1e-9,missing=t.filter(r=>!ok(r))
 $('count').textContent=(t.length-missing.length)+' / '+t.length+' 笔覆盖'
 $('strip').innerHTML=t.map(r=>'<i title="'+r.day+'" class="'+(ok(r)?'':'low')+'"></i>').join('')
 $('info').textContent=missing.length?'量不足的 '+missing.length+' 笔，原模拟盈亏合计 '+fmt(missing.reduce((a,b)=>a+b.pnl,0))+' USDT。':'这组假设下，所有订单的历史成交量都够。'
 const cell=v=>'<td class="'+(v<n-1e-9?'miss':'')+'">'+(v/n>=100?'≥1万':(100*v/n).toFixed(1))+'%</td>'
 $('orders').innerHTML=t.map(r=>'<tr><td>'+r.day+'</td>'+cell(r['open'+m]/r.qty)+cell(r['close'+m]/r.qty)+'<td>'+fmt(r.pnl)+'</td></tr>').join('')
}
document.querySelectorAll('select').forEach(s=>s.onchange=capacity);draw()
</script></html>
