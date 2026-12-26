<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>春节六日价差 · 逐年复盘</title>
<style>
*{box-sizing:border-box}body{max-width:1020px;margin:auto;padding:20px 4% 54px;background:#f7f5f0;color:#192f36;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
nav,.selectors,.summary{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}nav,p,small{font-size:14px;color:#48636c}a{color:#095d64}h1{margin:22px 0 0;line-height:1.3;font-size:clamp(25px,4vw,34px)}p{margin:6px 0 16px}select{max-width:100%;border:1px solid #abc0c0;border-radius:6px;padding:7px;background:white;color:inherit;font:inherit;font-size:15px}label{font-size:14px}.summary{margin:18px 0}.summary div{flex:1}b{font-size:clamp(19px,3vw,25px);display:block;white-space:nowrap}
main{display:grid;grid-template-columns:1.15fr 1fr;gap:14px}section{border-radius:14px;background:white;padding:18px;min-width:0;border:1px solid #dde1dd}
button{color:inherit;font:inherit;font-size:14px;background:transparent;cursor:pointer;border:0;display:grid;width:100%;grid-template-columns:38px 1fr 73px;align-items:center;gap:6px;padding:5px 4px;border-radius:5px}button:hover,button[aria-pressed=true]{background:#e7f1ee}button span:last-child{text-align:right}button i{display:block;position:relative;height:18px;background:linear-gradient(90deg,transparent 34.6%,#99a6a6 34.6% 35%,transparent 35%)}em{position:absolute;height:14px;top:2px;border-radius:2px}h2{font-size:18px;margin:0 0 12px}table{width:100%;font-size:14px;border-collapse:collapse}td,th{padding:7px 0;text-align:right;border-bottom:1px solid #dfe5e3}td:first-child,th:first-child{text-align:left}article{background:#f2f5f4;border-radius:7px;margin-top:12px;padding:10px 12px;font-size:14px}footer{margin-top:16px}#detail p{margin:8px 0}strong{color:#04695e}
@media(max-width:750px){main{display:block}section{margin-top:10px;padding:12px}.selectors label{display:block;width:100%}select{width:100%;display:block}.summary{gap:6px}.summary small{font-size:12px}b{font-size:17px}}
</style>
<nav>台账 L-267　/　2016 — 2026 <a href="RESULTS.md">阅读研究报告</a></nav>
<h1>春节六日，中盘能跑赢大盘吗？</h1>
<p>每年一组，多一手中证 500，空一手沪深 300。两边都用当年三月合约。图中金额以元计。</p>
<div class="selectors">
<label>成交假设　<select id="mode"><option value="open">两边开盘</option><option value="double">双倍费用和滑点</option><option value="delay">两边晚一日</option><option value="lateIC">仅中证 500 晚一日</option><option value="lateIF">仅沪深 300 晚一日</option><option value="vwap">全天均价代理</option><option value="close">收盘代理</option></select></label>
<label>比较口径　<select id="metric"><option value="net">春节净利润</option><option value="A">减前后相邻窗口毛利</option><option value="B">减六月、九月同期限毛利</option></select></label></div>
<div class="summary"><div><small>每年平均</small><b id="avg"></b></div><div><small>正值年份</small><b id="wins"></b></div><div><small>最差一年</small><b id="worst"></b></div></div>
<main><section><h2>选择年份查看两笔持仓</h2><div id="plot"></div></section><section id="detail" aria-live="polite"></section></main>
<footer><small>图表显示历史模拟。两腿金额并不相等，可能出现明显净敞口。日线无法核实同时成交，单边延误会出现裸露仓位。全年只有一个窗口，事件收益不能直接复利。</small></footer>
<script>
const runs=__DATA__,el=id=>document.getElementById(id),fmt=(n,p=0)=>n.toLocaleString('zh-CN',{minimumFractionDigits:p,maximumFractionDigits:p}),sg=n=>(n>0?'+':'')+fmt(n),dt=s=>s.slice(4,6)+'/'+s.slice(6);
let pos=10;
function draw(){
 const mode=el('mode').value,metric=el('metric').value,rows=runs[mode],values=rows.map(r=>r[metric]);
 const max=Math.max(...values.map(v=>Math.abs(v)/(v<0?34:64)));
 el('avg').textContent=sg(values.reduce((a,b)=>a+b)/values.length);el('wins').textContent=values.filter(v=>v>0).length+' / 11';el('worst').textContent=sg(Math.min(...values));
 el('plot').innerHTML=rows.map((r,i)=>{const n=r[metric],w=Math.abs(n)/max;return '<button aria-pressed="'+(i===pos)+'" data-i="'+i+'"><span>'+r.year+'</span><i><em style="left:'+(n<0?35-w:35)+'%;width:'+w+'%;background:'+(n<0?'#b54c37':'#08776e')+'"></em></i><span>'+sg(n)+'</span></button>'}).join('');
 const r=rows[pos],a=r.legs[0],b=r.legs[1],gap=a.notional-b.notional,fee=a.gross+b.gross-r.net;
 const tr=(title,l,s)=>'<tr><td>'+title+'</td><td>'+l+'</td><td>'+s+'</td></tr>';
 const interest=runs.lost[r.year];
 el('detail').innerHTML='<h2>'+r.year+' 年 · 头寸拆分</h2><table><tr><th>项目</th><th>多 '+a.contract+'</th><th>空 '+b.contract+'</th></tr>'+tr('开仓',dt(a.start),dt(b.start))+tr('平仓',dt(a.end),dt(b.end))+tr('开仓点位',fmt(a.entry,2),fmt(b.entry,2))+tr('平仓点位',fmt(a.exit,2),fmt(b.exit,2))+tr('毛利润',sg(a.gross),sg(b.gross))+tr('净利润',sg(a.net),sg(b.net))+'</table><p>两腿开仓名义额相差 '+sg(gap)+' 元。'+(a.start===b.start?'':'两个开仓日不同，期间只持有一边。')+'</p><article>合计毛利 '+sg(a.gross+b.gross)+' 元，费用和滑点 '+fmt(fee,2)+' 元。<br><strong>春节净利 '+fmt(r.net,2)+' 元</strong>'+(metric==='net'?'':'<br>对照毛利 '+sg(r.net-r[metric])+' 元，差 '+sg(r[metric])+' 元。')+'</article>'+(mode==='open'&&interest?'<p>若平时做一天期回购，本次为转出资金少拿 '+fmt(interest.lost,2)+' 元利息，相对全程回购的差额为 '+fmt(interest.increment,2)+' 元。</p>':'');
}
el('mode').onchange=el('metric').onchange=draw;
el('plot').onclick=e=>{const b=e.target.closest('button');if(b){pos=+b.dataset.i;draw();el('plot').children[pos].focus({preventScroll:true})}};draw();
</script></html>
