<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>国债期货 · 同一手资金能做几笔？</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#112d41;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}
main{max-width:880px;padding:22px 4%;margin:auto}a{color:#145673}h1{font-size:clamp(24px,4vw,35px);margin:12px 0 4px}h2{font-size:18px;margin:0}
h3{font-size:16px;margin:0}p{color:#466073;margin:6px 0 15px}header,.flex{display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap}
header,small,label{color:#496174;font-size:14px}select,button{max-width:100%;background:#fff;border:1px solid #b3c3ce;border-radius:6px;color:inherit;padding:8px;font:inherit}button{cursor:pointer}button:disabled{opacity:.42;cursor:auto}
section{background:#fff;border:1px solid #dbe3ed;border-radius:13px;margin:16px 0;padding:16px}
.line{display:grid;grid-template-columns:110px 1fr 98px;align-items:center;gap:7px;font-size:15px;margin:10px 0}
.line strong{text-align:right}.axis{background:#f3f6f9;height:20px;position:relative}.axis:after{content:"";width:1px;background:#5d7689;height:100%;position:absolute;left:50%}.axis i{position:absolute;top:3px;height:14px;border-radius:2px}
#rows article{padding:12px;border-left:4px solid #21688e;margin-top:12px;background:#f0f6fa;border-radius:5px}
#rows article+article{border-color:#bc7730;background:#fff6eb}#rows p{margin:4px 0 0;font-size:14px}#group{width:100%;margin:10px 0}
#status{font-size:14px}input{accent-color:#21688e;width:16px;height:16px;vertical-align:middle}
@media(max-width:450px){section{padding:12px}.line{grid-template-columns:91px 1fr 73px;font-size:14px;gap:5px}}
</style>
<main>
<header><a href="RESULTS.md">← 返回研究报告</a><span>中金所　/　L-270</span></header>
<h1>同一手资金能做几笔？</h1>
<p>价格大幅涨跌后，比较全部信号和每次只做一手的差别。每笔持有三个交易日，持仓期间忽略新单。</p>
<div class="flex">
<select id="kind" aria-label="品种及规则"></select>
<label><input id="only" type="checkbox" checked> 只看有重叠的组</label>
</div>
<section><h2>全期净利润分解 · 元</h2><div id="bars"></div><small id="note"></small></section>
<section>
<div class="flex"><h2>按首笔信号日期复盘</h2><small id="count"></small></div>
<select aria-label="交易组" id="group"></select>
<div class="flex"><button id="prev">上一组</button><span id="status"></span><button id="next">下一组</button></div>
<div id="rows" aria-live="polite"></div>
</section>
<p>持仓变化统计同期限所有合约。成交按开盘价模拟，费用包括滑点和佣金。跳过的记录只解释结果差异，未计入一手账户。八项均未达到观察标准。</p>
</main>
<script>
const db=PAYLOAD,el=id=>document.getElementById(id),fmt=n=>(n>0?'+':'')+n.toLocaleString('zh-CN'),dt=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),px=n=>(n/1000).toFixed(3);
for(const k of Object.keys(db)){
 let [p,r]=k.split('-');el('kind').add(new Option(({TS:'二年',TF:'五年',T:'十年',TL:'三十年'})[p]+' · '+(r==='M'?'增仓顺势':'减仓反做')+'  '+k,k))
}
let groups;
function draw(){
 let data=db[el('kind').value],g=data.groups,all=[['全部信号',data.total],['一手账户',data.realized],['被跳过的单',data.busy]],scale=Math.max(...all.map(x=>Math.abs(x[1])));
 el('bars').innerHTML=all.map(([name,num])=>'<div class="line"><span>'+name+'</span><div class="axis"><i style="width:'+Math.abs(num)*50/scale+'%;'+(num>=0?'left:50%;background:#107963':'right:50%;background:#be553d')+'"></i></div><strong>'+fmt(num)+'</strong></div>').join('');
 el('note').textContent=data.n+' 次信号中可执行 '+g.length+' 笔，跳过 '+(data.n-g.length)+' 笔。下方筛选只改变复盘列表。';
 groups=g.filter(a=>!el('only').checked||a.length>1);
 el('count').textContent=groups.length+' 组';
 el('group').replaceChildren(...groups.map((a,i)=>new Option(dt(a[0].date)+'　'+a[0].code+'　共 '+a.length+' 笔',i)));
 render()
}
function render(){
 let i=el('group').selectedIndex,g=groups[i];el('prev').disabled=i===0;el('next').disabled=i===groups.length-1;
 el('status').textContent='第 '+(i+1)+' / '+groups.length+' 组';
 el('rows').innerHTML=g.map((a,j)=>'<article><div class="flex"><h3>'+(j?'跳过 · ':'执行 · ')+a.code+(a.side===1?' 做多':' 做空')+'</h3><strong>'+fmt(a.net)+' 元</strong></div><p>'+dt(a.date)+' 信号，价格变化为近 20 日均方根的 '+a.z.toFixed(2)+' 倍，总持仓变化 '+fmt(a.oi)+' 手。</p><p>'+dt(a.entry)+' 开 '+px(a.open)+' → '+dt(a.exit)+' 平 '+px(a.out)+'</p></article>').join('')
}
el('kind').onchange=el('only').onchange=draw;el('group').onchange=render;el('prev').onclick=()=>{el('group').selectedIndex--;render()};el('next').onclick=()=>{el('group').selectedIndex++;render()};
el('kind').value='T-R';draw();el('group').selectedIndex=groups.findIndex(g=>g[0].date==='20161216');render();
</script></html>
