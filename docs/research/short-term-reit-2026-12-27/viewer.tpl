<!DOCTYPE html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>公募 REITs 量价研究 · L-276</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:900px;padding:22px 16px 42px;background:#f6f6f1;color:#162f3d;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}header,.flex,.key{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}a{color:#14665e}h1{font-size:clamp(23px,4vw,37px);line-height:1.35;margin:26px 0 10px}h2{font-size:18px;margin:0}p{margin:8px 0 16px}section{margin:18px 0;border:1px solid #d7deda;border-radius:12px;padding:18px;background:white}small,footer{color:#526778;font-size:14px}select,input{font:inherit;border:1px solid #567078;border-radius:6px;background:white;color:inherit;padding:6px;max-width:100%}svg{display:block;width:100%;margin-top:12px;touch-action:pan-y}input{width:100%;accent-color:#14665e}b{font-size:clamp(18px,3vw,25px);display:block}.base{color:#ae4f21}.cap{color:#12635e}.key{justify-content:start;gap:18px;font-size:14px}.key span:before{content:"";display:inline-block;width:18px;margin-right:5px;vertical-align:middle;border-top:3px solid}.key .base:before{border-top-style:dashed}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{padding:7px 1px;border-top:1px solid #dde5e2;text-align:right}th{font-weight:500}th:first-child,td:first-child{text-align:left}tr.active{background:#e4f2ed}#focus{margin:6px 0 0}button{font:inherit;border:0;background:transparent;color:#12635e;cursor:pointer;padding:0;text-decoration:underline}@media(max-width:540px){section{padding:12px}body{font-size:14px}small,footer,.key{font-size:13px}.flex{gap:6px}b{font-size:18px}}
</style>
<main><header><a href="RESULTS.md">← 研究报告</a><small>L-276　公募 REITs</small></header>
<h1>放量之后，买弱还是追强？</h1><p>每五个交易日按含息涨幅分组。次日开盘买入，持有四段开盘到开盘。每边扣 10 基点。</p>
<section><div class="flex"><h2>百万元账户累计盈亏</h2><select id="k" aria-label="选择量价条件"><option value="DH">落后 · 放量</option><option value="DL">落后 · 缩量</option><option value="UH">领涨 · 放量</option><option value="UL">领涨 · 缩量</option></select></div>
<div class="key"><span class="base">按开盘价整单</span><span class="cap">再限实际日量 1%</span></div>
<svg id="plot" viewBox="0 0 660 310" role="img"></svg>
<input type="range" id="pos" min="0" aria-label="查看每日累计盈亏">
<div class="flex"><div><small>交易日</small><b id="date"></b></div><div><small>原账（元）</small><b class="base" id="a"></b></div><div><small>限量（元）</small><b class="cap" id="b"></b></div></div>
<p id="focus"></p><small>限量后卖不完就顺延。实际日量在订单送出后才用于估算成交，不能证明开盘有对应深度。</small></section>
<section><h2>按每期等权比较（基点）</h2><table><thead><tr><th>分组</th><th>机会数</th><th>毛均</th><th>净均</th></tr></thead><tbody id="tbody"></tbody></table><small>每期先平均各只基金，再平均各期。这里使用原报价，未应用限量。账户另有持仓上限、整手及现金限制。</small></section>
<footer>2022-01 至 2026-11 · 现金分配只计应收。四组均未达到观察门槛。现存名单可能遗漏退出产品。</footer></main>
<script>
const [dates,paths,rows]=__DATA__, el=id=>document.getElementById(id),fmt=x=>Math.round(x).toLocaleString('zh-CN'),names={DH:'落后放量',DL:'落后缩量',UH:'领涨放量',UL:'领涨缩量'};
const X=i=>82+565*i/(dates.length-1),max=Math.max(50000,Math.ceil(Math.max(...Object.values(paths).flat(2))/50000)*50000),min=-200000,Y=z=>20+245*(max-z)/(max-min);
el('pos').max=dates.length-1;el('pos').value=dates.length-1;
function focusDay(){
 const i=+el('pos').value,cur=paths[el('k').value];
 el('date').textContent=dates[i];el('a').textContent=fmt(cur[0][i]);el('b').textContent=fmt(cur[1][i]);
 el('marker').setAttribute('d','M'+X(i)+' 15V265');
 for(let h of [0,1]){const dot=el('dot'+h);dot.setAttribute('cx',X(i));dot.setAttribute('cy',Y(cur[h][i]))}
 el('plot').setAttribute('aria-label',dates[i]+' 原账盈亏 '+fmt(cur[0][i])+' 元，限量后 '+fmt(cur[1][i])+' 元')
}
function draw(){
 let k=el('k').value,s='';
 for(let v=min;v<=max;v+=50000)s+='<text font-size="20" text-anchor="end" x="74" y="'+(Y(v)+6)+'" fill="#526778">'+v/10000+'万</text><path d="M82 '+Y(v)+'H647" stroke="'+(v===0?'#839099':'#e4ebe7')+'"/>';
 for(let y=2022;y<=2026;y++)s+='<text x="'+X(dates.findIndex(d=>d.startsWith(y)))+'" y="298" font-size="20" fill="#526778">'+y+'</text>';
 const colors=['#ae4f21','#12635e'];
 for(let h of [0,1])s+='<polyline fill="none" stroke="'+colors[h]+'" stroke-width="2.5" '+(h?'':'stroke-dasharray="6 3"')+' points="'+paths[k][h].map((z,i)=>X(i).toFixed(1)+','+Y(z).toFixed(1)).join(' ')+'"/>';
 el('plot').innerHTML=s+'<path stroke="#62788c" id="marker"/>'+colors.map((c,i)=>'<circle id="dot'+i+'" r="5" fill="'+c+'"/>').join('');
 el('focus').textContent='限制实际日量后，'+rows[k][3]+' 笔买入缩量，'+rows[k][4]+' 笔卖出跨日。';
 el('tbody').innerHTML=Object.keys(names).map(key=>'<tr class="'+(key===k?'active':'')+'"><td><button data-key="'+key+'">'+names[key]+'</button></td><td>'+rows[key][0]+'</td><td>'+rows[key][1].toFixed(2)+'</td><td>'+rows[key][2].toFixed(2)+'</td></tr>').join('');
 focusDay()
}
el('tbody').onclick=e=>{if(e.target.dataset.key){el('k').value=e.target.dataset.key;draw()}};
el('plot').onclick=e=>{const r=el('plot').getBoundingClientRect();el('pos').value=Math.round(((e.clientX-r.left)/r.width*660-82)/565*(dates.length-1));focusDay()};
el('pos').oninput=focusDay;el('k').onchange=draw;draw()
</script></html>
