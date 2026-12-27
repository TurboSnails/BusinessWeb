<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>回购期限与到手利息 · L-281</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:24px 16px 58px;max-width:880px;background:#f5f6f3;color:#132f3e;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}
header,nav,.row{display:flex;align-items:center;flex-wrap:wrap;gap:10px}header,.row{justify-content:space-between}header{font-size:14px}h1{font-size:clamp(26px,5vw,37px);line-height:1.25;margin:24px 0 8px}h2{font-size:19px;margin:4px 0}p{color:#49606c;margin:8px 0 14px}a{color:#135f65}section{margin:16px 0;padding:20px;background:white;border-radius:16px;border:1px solid #dbe1e1}select,button{border-radius:7px;border:1px solid #a2b5b9;background:#fff;font:inherit;color:inherit;padding:7px 10px;cursor:pointer}button:hover{background:#e7f6f1}button:disabled{color:gray}#slider{width:100%;accent-color:#106558;margin:15px 0}#deals{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}.tile{background:#f5f7f8;border:1px solid transparent;border-radius:9px;padding:10px}.match{background:#edf7f3;border-color:#78b6a6}.tile b,.tile small,.tile strong{display:block}.tile strong{font-size:22px;margin:10px 0 4px}small{color:#486276;font-size:14px}.red{color:#a23d22}.green{color:#096859}#insight{background:#10394a;color:#f3f9ff;padding:14px;border-radius:10px}table{border-collapse:collapse;width:100%;font-size:15px}td,th{text-align:right;padding:10px 3px;border-bottom:1px solid #ddd}td:first-child,th:first-child{text-align:left}th{font-weight:600;color:#486276}.bar{display:block;margin-top:3px;height:4px;border-radius:3px;background:#168473;margin-left:auto}#when{min-width:135px} @media(max-width:610px){#deals{grid-template-columns:repeat(2,1fr)}body{padding:18px 10px}section{padding:12px}button,select{padding:6px;font-size:14px}table{font-size:13px}small{font-size:13px}.tile{padding:9px}nav{gap:6px}}
</style>
<header><a href="RESULTS.md">← 查看研究报告</a><span>L-281 · 回购现金管理</span></header>
<h1>报价更高，到手就更多吗？</h1>
<p>十万元本金，另留一百元。选择历史交易日，比较同一笔钱的计息天数、可用日和扣费后利息。</p>
<nav><select id="market" aria-label="市场"><option value="S">深市</option><option value="H">沪市</option></select><select id="fee" aria-label="每十万元每名义天的费用"><option value="100">每名义天 1 元</option><option value="50">每名义天 0.5 元</option></select><select id="when" aria-label="成交时点"><option value="4">13:00 后报价</option><option value="5">15:00 后报价</option></select></nav>
<section>
<div class="row"><button id="prev">前一天</button><select id="date" aria-label="下单日"></select><button id="next">后一天</button></div>
<input type="range" min="0" max="994" id="slider" aria-label="逐日选择">
<nav><button id="example">同到期的高报价</button><button id="holiday">长假前最后一天</button></nav>
<div id="deals"></div>
<p id="insight"></p>
<small>浅绿底表示与一天期同一天可用、同一天可取。利率为小时线开价估计。上方比较同一时刻的历史报价，实际下单无法提前知道成交价。</small>
</section>
<section>
<h2>同一笔钱持续滚动，会赚多少？</h2>
<p>从 2022 年 11 月 14 日开始，到期资金可用时再做同一期限。各组均在 2026 年 12 月 22 日可取，实际计息共 1,498 天。</p>
<table><thead><tr><th>期限</th><th>次数</th><th>累计净息 / 元</th><th>比一天期 / 元</th></tr></thead><tbody id="roll"></tbody></table>
<p id="compare"></p><small>本表随市场、费率和交易时点切换，日期仅控制上方单日示例。利息不复投，假设每次均能成交。条形图从零起算。模拟不代表未来收益。</small>
</section>
<script>
const src=__PANEL__, days=Object.keys(src), el=id=>document.getElementById(id), money=n=>(n/100).toFixed(2),sign=n=>(n>0?'+':'')+money(n)
function get(d,n,j=+el('when').value){
 const [u,w,span,signal,early,late]=src[d][el('market').value+n],q=j===4?early:late,fee=n*Number(el('fee').value)
 return {n,u,w,span,q,fee,net:Math.floor((q*span*100+182)/365)-fee}
}
function day(i){
 i=Number(i);el('slider').value=i;el('date').selectedIndex=i;el('prev').disabled=i===0;el('next').disabled=i===days.length-1
 const all=[1,2,3,4].map(n=>get(days[i],n)),ref=all[0],same=all.filter(o=>o.u===ref.u)
 el('deals').innerHTML=all.map(o=>'<div class="tile '+(o.u===ref.u?'match':'')+'"><b>'+o.n+' 天期</b><small>报价 '+(o.q/1000).toFixed(3)+'%</small><strong class="'+(o.net<0?'red':'green')+'">'+money(o.net)+' 元</strong><small>计息 '+o.span+' 天 · 费 '+money(o.fee)+'</small><small>'+o.u+' 可用</small><small>'+o.w+' 可取</small></div>').join('')
 const top=same.reduce((a,b)=>a.q>=b.q?a:b),best=same.reduce((a,b)=>a.net>=b.net?a:b)
 el('insight').textContent=same.length<2?'当天没有其他品种与一天期同时到期。较长期限还要计入少了几天资金可用的影响。':'同到期的 '+same.length+' 个品种中，'+top.n+' 天期报价最高，'+best.n+' 天期净息最高。'+(top.net<best.net?'只看报价会少拿 '+money(best.net-top.net)+' 元。':'按当前费用，两者净息差为零。')+(all.some(o=>o.net<0)?' 留意负净息，手续费超过了利息。':'')
}
function render(){
 day(el('slider').value)
 const rows=[1,2,3,4].map(n=>{let sum=0,count=0,u='',alt=0;for(const d of days)if(d>=u){const o=get(d,n);u=o.u;sum+=o.net;count++;alt+=get(d,n,9-Number(el('when').value)).net}return {n,sum,count,alt}})
 const mx=Math.max(...rows.map(r=>r.sum))
 el('roll').innerHTML=rows.map(r=>'<tr><td>'+r.n+' 天</td><td>'+r.count+'</td><td>'+money(r.sum)+'<span class="bar" style="width:'+r.sum/mx*100+'%"></span></td><td>'+sign(r.sum-rows[0].sum)+'</td></tr>').join('')
 el('compare').textContent='改到另一时点，按 1 至 4 天期排列，累计净息分别变化 '+rows.map(r=>sign(r.alt-r.sum)).join('、')+' 元。'
}
days.forEach(d=>el('date').add(new Option(d,d)))
el('slider').value=days.indexOf('2024-09-27')
el('date').onchange=()=>day(el('date').selectedIndex)
el('slider').oninput=()=>day(el('slider').value)
el('prev').onclick=()=>day(+el('slider').value-1)
el('next').onclick=()=>day(+el('slider').value+1)
el('example').onclick=()=>day(days.indexOf('2024-09-27'))
el('holiday').onclick=()=>day(days.indexOf('2026-09-30'))
for(const name of ['when','fee','market'])el(name).onchange=render
render()
</script></html>
