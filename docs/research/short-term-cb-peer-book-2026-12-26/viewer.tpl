<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>月末买新券多赚多少 · L-273</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#152f43;background:#f6f5ef;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:920px;margin:auto;padding:28px 16px}a{color:#12635e}header,.row{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}h1{font-size:clamp(24px,4vw,37px);margin:24px 0 0}h2{font-size:18px}p{margin:6px 0 18px}select{padding:6px;background:white;color:inherit;font:inherit;border:1px solid #789;border-radius:6px}section{background:white;border:1px solid #d6dcd9;border-radius:10px;padding:16px;margin-top:18px}small,footer{color:#506171;font-size:14px}strong{display:block;font-size:clamp(21px,3vw,30px)}#plot{height:170px;display:flex;background:linear-gradient(transparent 49.6%,#839497 49.6% 50.4%,transparent 50.4%)}button{background:none;position:relative;flex:1;min-width:0;border:0;padding:0;cursor:pointer}button[aria-pressed=true]{background:#e4edf1;outline:1px solid #819aa6}button:hover{background:#edf4f5}i{position:absolute;left:10%;width:80%}#years{display:flex;margin:4px 0 12px;font-size:12px}#years span{border-left:1px solid #aaa;text-align:center}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{text-align:right;border-top:1px solid #eee;padding:7px 1px}th{text-align:left;font-weight:400}footer{margin-top:18px}.pos{color:#006f65}.neg{color:#ab4426}@media(max-width:500px){section{padding:12px}body{font-size:14px}small{font-size:13px}}
</style>
<main><header><a href="RESULTS.md">← 研究报告</a><small>L-273　转债成交复核</small></header>
<h1>月末买新券，多赚多少？</h1><p>两个百万元账户，只有月末买入对象不同。按入场月归集整笔盈亏，正值代表新券账户领先。</p>
<label>每小时最多参与成交量的 <select id="rate"><option value="100">1%</option><option value="1000">0.1%</option></select></label>
<section><div class="row"><div><small>累计差额（元）</small><strong id="total"></strong></div><div><small>去最佳三月（元）</small><strong id="trim"></strong></div></div>
<p id="range"></p><div id="plot" role="group" aria-label="逐月账户净差，选择月份查看明细"></div><div id="years"></div>
<small><span class="pos">上方为新券领先</span>　<span class="neg">下方为老券领先</span>　每档独立缩放</small>
</section>
<section><div class="row"><h2>当月差额拆解（元）</h2><select id="month" aria-label="入场月份"></select></div>
<table><tbody id="detail"></tbody></table><p id="explain"></p><small>等额部分取当月两边较小的投入，乘以各自净回报率之差。它只用于事后拆解，不代表能同时按该金额成交。分项四舍五入。</small></section>
<footer>2023-09-18 至 2026-11-27 · 模拟每边成本 30 基点。区间来自 39 个入场月的六个月循环区块抽样，历史已用于研究，实际排队成交未知。</footer>
</main>
<script>
const [res,parts]=__DATA__, el=id=>document.getElementById(id),money=n=>Math.round(n).toLocaleString('zh-CN',{signDisplay:'exceptZero'}),fmt=n=>Math.round(n).toLocaleString('zh-CN');
const dates=Object.keys(res[100].delta.months);
for(let m of dates)el('month').add(new Option(m,m));
el('month').value='2023-11';
for(let yr of new Set(dates.map(m=>m.slice(0,4)))){
 let label=document.createElement('span');label.style.width=100*dates.filter(m=>m.startsWith(yr)).length/dates.length+'%';label.textContent=yr;el('years').append(label);
}
function draw(){
 let k=el('rate').value,d=res[k].delta,n=d.stats.net,peak=Math.max(...dates.map(m=>Math.abs(d.months[m].net)));
 for(let f of ['total','trim']){el(f).textContent=money(n[f]);el(f).className=n[f]<0?'neg':'pos'}
 el('range').textContent='月均差 '+money(n.avg)+' 元，95% 描述区间为 '+money(n.ci[0])+' 至 '+money(n.ci[1])+' 元。';
 el('plot').replaceChildren();
 for(let m of dates){
  let v=d.months[m].net,b=document.createElement('button'),bar=document.createElement('i');
  b.title=m+'　'+money(v)+' 元';b.setAttribute('aria-label',b.title);b.onclick=()=>{el('month').value=m;detail()};
  bar.style.height=48*Math.abs(v)/peak+'%';bar.style[v<0?'top':'bottom']='50%';bar.style.background=v<0?'#c96040':'#00776c';
  b.append(bar);el('plot').append(b)
 }
 detail()
}
function detail(){
 let k=el('rate').value,m=el('month').value,d=res[k].delta.months[m],z=parts[k].months[m];
 Array.from(el('plot').children).forEach((b,i)=>b.setAttribute('aria-pressed',dates[i]===m));
 el('detail').innerHTML=[['新券与老券等额部分',z.equal],['新券多投入的贡献',z.extraM],['减去老券多投入的贡献',z.extraB],['其余两类订单的差额',d.other],['账户净差',d.net]].map(([label,v])=>'<tr><th>'+label+'</th><td class="'+(v<0?'neg':'pos')+'">'+money(v)+'</td></tr>').join('');
 el('explain').textContent='月末新券投入 '+fmt(z.costM)+' 元，净盈亏 '+money(z.M)+' 元。老券投入 '+fmt(z.costB)+' 元，净盈亏 '+money(z.B)+' 元。'
}
el('rate').onchange=draw;el('month').onchange=detail;draw()
</script></html>
