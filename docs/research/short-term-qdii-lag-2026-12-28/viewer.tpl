<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 同一天提示，何时卖出？</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.controls{display:grid;grid-template-columns:1fr 1fr;gap:16px}
#mean{font-weight:700;font-size:25px}
#summary{background:var(--soft);color:var(--ink);padding:10px 13px}
#bars{height:154px;position:relative;display:flex;align-items:stretch;margin:8px 0 2px;background:white;overflow:hidden}
#bars:before{content:'';position:absolute;top:50%;width:100%;border-top:1px solid #637887}
#bars span{cursor:pointer;flex:1;position:relative;min-width:0}
#bars i{position:absolute;left:0;right:min(1px,12%)}
#bars .chosen{background:#f0d192;box-shadow:0 0 0 1px #7a5303}
#nav{display:flex;align-items:flex-end;gap:9px;margin:15px 0}
#nav label{flex:1;min-width:0}
button{cursor:pointer;min-height:44px;min-width:44px;border:1px solid var(--pine);color:var(--pine);font:inherit;background:white;border-radius:4px}
button svg{display:block;margin:auto}button:disabled{border-color:var(--rule);color:var(--muted);cursor:default}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{font-size:15px;text-align:right;padding:8px 3px;border-bottom:1px solid var(--rule)}
th:first-child,td:first-child{text-align:left}
#difference{font-weight:700}
@media(max-width:580px){main{padding:16px}.controls{grid-template-columns:1fr;gap:9px}.between{gap:6px}th,td{font-size:13px;padding:8px 1px}#nav{gap:6px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><small>跨境 ETF · L-372</small></nav>
<h1><span>同一天提示，</span><span>晚一天暂卖更好吗？</span></h1>
<p>对比提示后第一个与第二个交易日卖出，均计划五个交易日后买回。八只基金全部提示按日等权，迟一天平均落后 1.73 个对数基点。</p>
<div class="controls">
<label>基金<select id="fund"></select></label>
<label>固定哪一批提示日<select id="list">
<option value="A">原账户实际卖出的提示</option>
<option value="B">迟一天账户实际卖出的提示</option>
<option value="all">有完整计划的全部提示</option>
</select></label>
</div>
<section>
<div class="between"><h2>迟一天的平均变化</h2><output id="mean" for="fund list"></output></div>
<p id="summary"></p>
<div class="between"><small>向上为改善，向下为变差</small><small id="scale"></small></div>
<div id="bars" role="img" aria-label="按提示日从早到晚逐笔比较，金色标记当前一笔"></div>
<div class="between"><small id="from"></small><small id="to"></small></div>
<p>每笔独立比较，忽略整手和现金尾款。切换名单会改变交易样本。各笔可能重叠，不能直接相加当成账户收益。</p>
</section>
<section>
<h2>拆开看一笔</h2>
<div id="nav">
<button id="prev" aria-label="上一笔"><svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 4l-7 8 7 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
<label>提示日<select id="event"></select></label>
<button id="next" aria-label="下一笔"><svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l7 8-7 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
</div>
<table>
<thead><tr><th>交易环节</th><th>次日卖</th><th>迟一天卖</th></tr></thead>
<tbody id="detail"></tbody>
</table>
<p id="difference" aria-live="polite"></p>
<p>日期按境内交易日计算，价格单位为元。每边扣 10 基点。表内增益为暂卖相对持有的对数变化乘 10,000。正差也可能仅代表少亏。</p>
<p>默认展示当前名单里变化绝对值最大的一笔。该日期仅用于解释历史，无法据此提前选择交易日。</p>
</section>
</main>
<script>
const data=__DATA__;
const el=id=>document.getElementById(id);
const bp=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(2);
const paint=x=>x>=0?'var(--pine)':'var(--rust)';
const state={on:'按期买回',late:'顺延买回',blocked:'未能卖出',marked:'未结估值',short:'窗口不足'};
let events;
for(const c of Object.keys(data)) el('fund').add(new Option(c+' · '+data[c].name,c));
el('fund').value='513080';
function detail(){
 const i=el('event').selectedIndex,p=events[i];
 el('prev').disabled=i===0;
 el('next').disabled=i===events.length-1;
 el('bars').querySelector('.chosen')?.classList.remove('chosen');
 el('bars').children[i].classList.add('chosen');
 el('detail').replaceChildren();
 for(const [label,read] of [
  ['状态',v=>state[v.status]],['卖出日',v=>v.sell],['卖价',v=>v.x&&(v.x/1000).toFixed(3)],
  ['买回或估值日',v=>v.exit],['买回或估值价',v=>v.y&&(v.y/1000).toFixed(3)],['对数基点',v=>bp(v.bp)]
 ]){
  const tr=el('detail').insertRow();
  for(const value of [label,read(p.one),read(p.two)]) tr.insertCell().textContent=value??'—';
 }
 el('difference').textContent='迟一天减原时间为 '+bp(p.delta)+' 个对数基点。'+('sale' in p?'其中晚卖 '+bp(p.sale)+'，晚买回 '+bp(p.rebuy)+'。':'两边未能同时按期成交。');
}
function draw(){
 const d=data[el('fund').value],k=el('list').value,s=d.paired[k];
 events=d.events.filter(v=>k==='all'?v.two.status!=='short':v[k]);
 el('mean').textContent=bp(s.mean)+' 个对数基点';
 el('mean').style.color=paint(s.mean);
 el('summary').textContent=s.n+' 笔中 '+s.positive+' 笔改善。中位数 '+bp(s.median)+'，删去改善最大的三笔后平均 '+bp(s.trim)+'。两边均按期成交 '+s.clean+' 笔，平均 '+bp(s.onTime)+'。';
 el('from').textContent=events[0].day;
 el('to').textContent=events.at(-1).day;
 const range=Math.max(...events.map(p=>Math.abs(p.delta)));
 el('scale').textContent='纵轴 ±'+range.toFixed(2)+' 对数基点';
 el('bars').replaceChildren();
 el('event').replaceChildren();
 for(const [i,p] of events.entries()){
   const row=document.createElement('span'),bar=document.createElement('i');
   const height=50*Math.abs(p.delta)/range;
   bar.style.height=height+'%';
   bar.style.top=(p.delta>0?50-height:50)+'%';
   bar.style.background=paint(p.delta);
   row.title=p.day+' · '+bp(p.delta);
   row.onclick=()=>{el('event').selectedIndex=i;detail()};
   row.append(bar);el('bars').append(row);
   el('event').add(new Option(p.day+' · '+bp(p.delta),String(i)));
 }
 el('event').selectedIndex=events.findIndex(p=>Math.abs(p.delta)===range);
 detail();
}
for(const id of ['fund','list']) el(id).addEventListener('change',draw);
el('event').addEventListener('change',detail);
el('prev').onclick=()=>{el('event').selectedIndex--;detail()};
el('next').onclick=()=>{el('event').selectedIndex++;detail()};
draw();
</script>
</html>
