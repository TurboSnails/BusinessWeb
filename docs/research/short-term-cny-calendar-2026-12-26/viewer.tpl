<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>跟着春节，还是跟着二月？· L-268</title>
<style>
*{box-sizing:border-box}body{max-width:1120px;padding:24px 3% 40px;margin:auto;background:#f7f6f1;color:#1b313c;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,.bar,.stats,.legend{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
a{color:#036661}h1{line-height:1.25;font-size:clamp(24px,4vw,36px);margin:18px 0 8px}h2{font-size:18px;margin:0}p{margin:4px 0 14px}small,header,footer,.legend,#note{color:#48616b;font-size:14px}
.stats{margin:16px 0;justify-content:flex-start;gap:15px}.stats div{flex:1;min-width:125px}b{display:block;font-size:24px}select,button{cursor:pointer;background:white;color:inherit;font:inherit;border-radius:6px;padding:6px 10px;border:1px solid #bbc9cd}select{max-width:100%}section{background:white;padding:17px;border-radius:12px;border:1px solid #e2e4e0;margin:14px 0}
#grid{margin-top:12px}#grid button,.head{display:grid;grid-template-columns:46px 1fr 66px;gap:6px;font-size:14px;align-items:center;width:100%;background:transparent;border:0;padding:1px 3px;line-height:22px}
#grid button[aria-pressed=true],#grid button:hover{background:#e1ebf2;font-weight:700}button span:last-child,.head>span:last-child{text-align:right}.head{color:#48616b;text-align:center}.cells{display:grid;grid-template-columns:repeat(var(--cols),1fr);gap:1px}.cells i{height:18px;border-radius:1px}.cells i.hit{outline:1.8px solid #152938;outline-offset:-1px}.legend{justify-content:flex-start;gap:12px;margin:8px 0}.legend i{display:inline-block;width:13px;height:13px;margin-right:5px;vertical-align:-1px}
table{width:100%;font-size:15px;border-collapse:collapse}td,th{text-align:right;padding:5px;border-bottom:1px solid #dce4e2}th:first-child,td:first-child{text-align:left}tfoot{font-weight:700}.p{color:#00756b}.n{color:#b4452f}.head div{display:flex;justify-content:space-around}.tabs{display:flex;gap:5px}button[aria-pressed=true]{background:#123946;color:white}#grid button{color:#1b313c}
@media(max-width:680px){body{padding:14px 3%}section{padding:9px}#grid button,.head{grid-template-columns:34px 1fr 45px;font-size:12px;gap:3px;padding:1px}.cells{gap:0}.cells i{height:15px}.cells i.hit{outline-width:1.2px}.stats{gap:4px}.stats div{min-width:44%}b{font-size:21px}.legend{gap:7px;font-size:12px}td,th{padding:5px 1px;font-size:12px}.tabs button,select{font-size:14px}#grid button{min-height:24px}}
</style>
<header><span>春节六日　/　L-268</span><a href="RESULTS.md">完整研究报告</a></header>
<h1>中盘优势跟着春节走吗？</h1>
<p>比较同一公历日期在不同年份的表现。切换到「按春节对齐」，六个黑框会排到同一位置。</p>
<div class="bar"><select id="kind" aria-label="品种"><option value="mid">中证 500 对沪深 300</option><option value="small">中证 1000 对沪深 300</option><option value="close">两只 ETF · 收盘</option><option value="open">两只 ETF · 次开</option><option value="future">IC 对 IF · 开盘</option></select>
<div class="tabs"><button id="solar" aria-pressed="true">按公历对齐</button><button id="lunar" aria-pressed="false">按春节对齐</button></div></div>
<div class="stats" id="stats"></div>
<section><h2>逐年相对表现　<small>选择一行查看六日拆分</small></h2>
<div class="legend"><span><i style="background:#108477"></i>领先</span><span><i style="background:#cc6548"></i>落后</span><span><i style="border:2px solid #152938"></i>春节六日</span><span>颜色越深，幅度越大</span></div>
<div id="grid"></div><small id="note"></small>
</section>
<section id="detail"></section>
<footer>单位为对数百分点。正值表示中盘或小盘相对大盘占优，不保证两者都上涨。右侧差额为春节六日减去非春节年份同月同日的平均表现。指数、ETF 和期货重复反映同一市场，不能合并计数。<br>ETF 为 510500 对 510300。开盘序列用每段起点标记，收盘序列用终点标记。期货图按等名义比较点位变化，未计入手数偏差及费用。<a href="RESULTS.md">查看方法和风险</a></footer>
<script>
const data=__INPUT__,el=id=>document.getElementById(id),kind=el('kind');
const fixed=x=>(x>0?'+':'')+x.toFixed(2),tone=x=>x>=0?'p':'n';
const pigment=x=>'rgba('+(x>0?'0,119,106':'198,77,42')+','+(0.09+.91*Math.min(1,Math.abs(x)/1.25))+')';
let centered=false,year=2026;
function render(){
 const q=data[kind.value],s=q.avg,rows=q.records;
 if(!(year in q.daily))year=2026;
 el('stats').innerHTML=[['春节六日毛差',fixed(s.event)],['公历同日对照',fixed(s.sameBase)],['扣除对照后',fixed(s.sameDiff)],['高于对照的年份',s.sameDiffWins+' / '+s.n]].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('');
 const n=centered?26:60;el('grid').style.setProperty('--cols',n);
 el('grid').innerHTML='<div class="head"><span>年份</span><div>'+(centered?'<span>前十段</span><span>春节六段</span><span>后十段</span>':'<span>一月</span><span>二月</span>')+'</div><span>差额</span></div>'+rows.map(r=>{
 const bars=Array(n).fill('<i></i>'),xs=q.daily[r.year],start=xs.findIndex(z=>z[1]===0);
 xs.forEach(([d,ph,v],i)=>{const j=centered?i-start+10:(d.startsWith('02')?31:0)+Number(d.slice(3))-1;
 if(j>=0&&j<n)bars[j]='<i title="'+d+'　'+fixed(v)+'" class="'+(ph<0?'':'hit')+'" style="background:'+pigment(v)+'"></i>';});
 return '<button aria-pressed="'+(year===r.year)+'" data-y="'+r.year+'"><span>'+r.year+'</span><span class="cells">'+bars.join('')+'</span><span class="'+tone(r.sameDiff)+'">'+fixed(r.sameDiff)+'</span></button>'
 }).join('');
 el('note').textContent=centered?'仅展示一、二月内的标记。春节前后各留十个位置，缺少的部分为空白。':'每格一个自然日，周末和休市日留白。黑框之间最长的空白通常为春节假期。';
 el('solar').setAttribute('aria-pressed',!centered);el('lunar').setAttribute('aria-pressed',centered);
 const event=q.records.find(r=>r.year===year);
 const lines=q.daily[year].filter(x=>x[1]>=0).map(([d,i,v])=>{
 const refs=Object.values(q.daily).flat().filter(x=>x[0]===d&&x[1]<0).map(x=>x[2]);
 const mean=refs.reduce((a,b)=>a+b,0)/refs.length;
 return '<tr><td>'+d+'</td><td>'+fixed(v)+'</td><td>'+fixed(mean)+'</td><td>'+refs.length+'</td><td class="'+tone(v-mean)+'">'+fixed(v-mean)+'</td></tr>'});
 el('detail').innerHTML='<div class="bar"><h2>'+year+' 年 · 逐日比较</h2><select id="year" aria-label="查看年份">'+rows.map(r=>'<option '+(year===r.year?'selected':'')+'>'+r.year+'</option>').join('')+'</select></div><table><thead><tr><th>月日</th><th>当年</th><th>同日均值</th><th>对照数</th><th>差额</th></tr></thead><tbody>'+lines.join('')+'</tbody><tfoot><tr><td>合计</td><td>'+fixed(event.event)+'</td><td>'+fixed(event.sameBase)+'</td><td>—</td><td>'+fixed(event.sameDiff)+'</td></tr></tfoot></table>';
 el('year').onchange=e=>{year=+e.target.value;render()};
}
el('grid').onclick=e=>{const b=e.target.closest('button');if(b){year=+b.dataset.y;render();el('grid').querySelector('[aria-pressed=true]').focus({preventScroll:true})}};
el('solar').onclick=()=>{centered=false;render()};el('lunar').onclick=()=>{centered=true;render()};kind.onchange=render;render();
</script></html>
