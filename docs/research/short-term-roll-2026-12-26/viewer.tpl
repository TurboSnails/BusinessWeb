<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>交割前的持仓和价差 · L-269</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f3;color:#142f38;font:16px/1.55 system-ui;font-variant-numeric:tabular-nums}
main{max-width:880px;margin:auto;padding:26px 4%}a{color:#12675f}h1{font-size:clamp(24px,4vw,34px);margin:10px 0}h2{font-size:19px;margin:0}p{margin:8px 0 15px;color:#48616b}section{background:white;border:1px solid #dfe6e4;border-radius:12px;padding:16px;margin:16px 0}
select{font:inherit;border:1px solid #a6bab8;background:white;color:inherit;padding:8px 5px;border-radius:6px;max-width:100%}
header,.controls{display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap}small,header{font-size:14px;color:#476469}
#stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:12px}b{font-size:21px;display:block}
table{border-collapse:collapse;width:100%;text-align:right;font-size:14px}td,th{padding:6px 2px;border-bottom:1px solid #e5ebeb}td:first-child,th:first-child{text-align:left}
tr.hi{background:#e1f3ee}td:nth-child(3){color:#0b6054;background:linear-gradient(to right,#b5e1d7 var(--s),transparent var(--s))}
@media(max-width:520px){section{padding:12px}table{font-size:13px}#stats{grid-template-columns:1fr 1fr}}
</style>
<main>
<header><a href="RESULTS.md">← 研究报告</a>L-269　中金所 · 日线</header>
<h1>移仓时，次月合约变便宜了吗？</h1>
<p>价差为次月减当月。持仓占比只统计这两份合约。八条规则均未通过观察门槛。</p>
<div class="controls">
<select aria-label="指数" id="product"><option value="IF">IF 沪深 300</option><option value="IH">IH 上证 50</option><option value="IC">IC 中证 500</option><option value="IM">IM 中证 1000</option></select>
<select aria-label="规则" id="rule"><option value="A">A　提前买近卖远</option><option value="B">B　持仓交叉后买远卖近</option></select>
</div>
<section><div id="stats"></div><small>每腿一手，人民币元。均值含空仓月，统计截至 2026 年 11 月。</small></section>
<section>
<div class="controls"><h2>逐月复盘</h2><select id="month" aria-label="交割月"></select></div>
<p id="detail" aria-live="polite"></p>
<table><thead><tr><th>日期</th><th>操作</th><th>次月持仓占比</th><th>收盘差 / 点</th></tr></thead><tbody id="rows"></tbody></table>
<p>交易按两腿开盘价估算，表中收盘数据用于看当日结束时的变化。两腿同时成交未经核验。</p>
<small>已有仓位提前换月的节省只比较两次换月方案的差额。独立交易还要扣掉开仓和平仓的全部费用。</small>
</section></main>
<script>
const data=DATA_HERE;
const $=id=>document.getElementById(id),money=v=>v.toLocaleString('zh-CN',{maximumFractionDigits:2,minimumFractionDigits:2}),key=()=>$('product').value+$('rule').value;
function choose(){
 const {events,stats:s}=data[key()],old=$('month').value;
 $('stats').innerHTML=[['交易月 / 总月数',s.trades+' / '+s.months],['月均毛利',money(s.gross)],['月均净利',money(s.net)],['后半段月均净利',money(s.last)]].map(([t,v])=>'<div><small>'+t+'</small><b>'+v+'</b></div>').join('');
 const opts=events.slice().reverse().map(e=>new Option('20'+e.month.slice(0,2)+' 年 '+e.month.slice(2)+' 月'+(e.month==='2612'?' · 单列':'')+(e.status==='done'?' · 成交':' · 空仓'),e.month));
 $('month').replaceChildren(...opts);
 $('month').value=events.some(r=>r.month===old)?old:'2611';
 render()
}
function render(){
 const e=data[key()].events.find(r=>r.month===$('month').value),B=key().endsWith('B'),j=e.start;
 $('detail').textContent=(e.month==='2612'?'本月单列，不参与筛选。':'')+(j?'独立交易毛利 '+money(e.gross)+' 元，净利 '+money(e.net)+' 元。已有'+(B?'多':'空')+'头提前换月节省 '+money(e.roll)+' 元。':'交割前第 9 至第 3 个交易日未出现符合条件的向上交叉，当月空仓。');
 $('rows').innerHTML=e.days.map((d,i)=>{
 const tag=i===10?'交割':!j?'—':i===j?'开仓':i===9?'平仓':B&&i===j-1?'交叉':'—';
 return '<tr class="'+(tag!=='—'&&i!==10?'hi':'')+'"><td>'+d.slice(4,6)+'/'+d.slice(6)+'</td><td>'+tag+'</td><td style="--s:'+e.share[i]+'%">'+e.share[i].toFixed(1)+'%</td><td>'+e.spread[i].toFixed(1)+'</td></tr>'}).join('')
}
$('month').onchange=render;$('rule').onchange=$('product').onchange=choose;choose()
</script></html>
