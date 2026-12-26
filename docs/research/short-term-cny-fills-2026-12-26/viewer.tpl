<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>春节期货交易 · 开盘后十五分钟</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui;font-variant-numeric:tabular-nums;background:#f4f5f1;color:#153c3d}
main{max-width:900px;padding:22px 4%;margin:auto}
header,.controls,.flex{display:flex;align-items:center;flex-wrap:wrap;gap:8px;justify-content:space-between}
section{margin:14px 0;background:white;padding:18px;border-radius:13px;border:1px solid #dce4e1}
a{color:#116467}header,small,p{color:#486366}h1{font-size:clamp(24px,4vw,34px);line-height:1.3;margin-bottom:10px}h2{font-size:18px;margin:0}p{margin:8px 0 14px}
button,select{font:inherit;background:white;color:inherit;border:1px solid #91b3af;border-radius:6px;padding:8px;cursor:pointer}
button:focus-visible,select:focus-visible{outline:3px solid #c38b26}
label{font-size:14px}input{accent-color:#016765;vertical-align:middle}#plot{display:grid;gap:2px;margin:14px 0}
#plot button,.heading{display:grid;grid-template-columns:44px 1fr 86px 86px;gap:7px;align-items:center;text-align:right;font-size:14px;padding:5px 8px;border:1px solid transparent}
.heading{text-align:right;color:#486366;font-size:13px}#plot button[aria-pressed=true]{background:#edf6f3;border-color:#337c73}
#plot button:hover{background:#f0f5f6}.track{position:relative;height:20px;background:#f4f6f8}.track i{position:absolute;height:12px;top:4px}
.track:after{content:'';position:absolute;left:50%;background:#9aafaf;height:100%}.track b{position:absolute;top:0;height:20px;width:2px;background:#162e3a}
strong{font-size:20px}#quotes{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:12px 0}
article{padding:12px;background:#f1f6f5;border-radius:9px}article div{display:flex;justify-content:space-between;gap:3px}article small{display:block;margin-bottom:4px}
#note,#summary{font-size:15px}#legend{font-size:13px}.loss{color:#a74825}
@media(max-width:600px){section{padding:11px}#quotes{grid-template-columns:1fr}#plot button,.heading{grid-template-columns:35px 1fr 59px 59px;gap:4px;font-size:13px;padding:6px 3px}select{max-width:100%;font-size:15px}}
</style>
<main><header><a href="RESULTS.md">← 研究报告</a> L-271　IC × IF</header>
<h1>春节这笔交易，等十五分钟会怎样？</h1>
<p>三月合约，多一手中证 500，空一手沪深 300。节前倒数第三日入场，复市第四日退出。切换四次成交的价格假设，点选年份查看报价。</p>
<section>
<div class="controls">
<select aria-label="成交假设" id="mode">
<option value="second">两边延后约 15 分钟</option><option value="feed">分时首价</option><option value="end15">首 15 分钟末价</option><option value="end30">首 30 分钟末价</option>
<option value="lateIC">仅中证 500 延后</option><option value="lateIF">仅沪深 300 延后</option><option value="oneBad">开平仓各一边最不利</option>
<option value="worst">四次都按首段最差价</option><option value="best">四次都按首段最好价</option>
<option value="wideLow">扩大区间后取最差</option><option value="wideHigh">扩大区间后取最好</option></select>
<label><input type="checkbox" id="double"> 费用和滑点翻倍</label></div>
<p id="summary" aria-live="polite"></p><div class="heading"><span>年份</span><span>盈亏 / 元</span><span>原开盘</span><span>所选</span></div><div id="plot"></div>
<div id="legend">黑线为中金所开盘模拟，彩条为所选情形。灰色空白表示缺分时。均值只计算七个有分时的年份。</div>
<p id="note"></p>
</section>
<section><div class="flex"><h2 id="year"></h2><strong id="pnl"></strong></div><div id="quotes"></div>
<small>首段为开盘至 09:45 的分时记录。全天量差为分时合计减交易所日量。交易按价格代理估算，不能证明开盘排队、两腿同步或对应价格下的成交量。</small></section>
</main>
<script>
const rows=ROWS_HERE,$=id=>document.getElementById(id),money=n=>n==null?'—':Math.round(n).toLocaleString('zh-CN'),price=p=>(p/10).toFixed(1);
let selected=2024;
function draw(){
 const mode=$('mode').value,field=$('double').checked?'double':'net',live=rows.filter(r=>r.v.second),avg=k=>live.reduce((n,r)=>n+r.v[k][field],0)/live.length;
 const limit=Math.max(...rows.flatMap(r=>[Math.abs(r.v.daily[field]),Math.abs(r.v[mode]?.[field]??0)]))*1.03;
 $('summary').innerHTML='2020–2026 年每年平均 <strong>'+money(avg(mode))+' 元</strong>，同期按交易所开盘为 '+money(avg('daily'))+' 元。盈利 '+live.filter(r=>r.v[mode][field]>0).length+' / 7 年。';
 $('note').textContent=mode.startsWith('wide')?'首段补入交易所开盘及分时漏掉的日极值。2016–2019 年用全天高低估算压力，未计入上方七年均值。':(['worst','oneBad','best'].includes(mode)?'区间极端价可能出现在不同时间，仅作压力估算。':'第二段首价是 09:45 之后的价格代理，无法确定具体成交秒数。');
 $('plot').replaceChildren(...rows.map(r=>{
  const btn=document.createElement('button'),p=r.v[mode]?.[field],orig=r.v.daily[field];
  btn.setAttribute('aria-pressed',r.year===selected);btn.onclick=()=>{selected=r.year;draw();$('plot').querySelector('[aria-pressed=true]').focus({preventScroll:true})};
  btn.innerHTML='<span>'+r.year+'</span><span class="track">'+(p==null?'':'<i style="left:'+(50+Math.min(0,p)/limit*50)+'%;width:'+Math.abs(p)/limit*50+'%;background:'+(p<0?'#b6512c':'#128679')+'"></i>')+'<b style="left:'+(50+orig/limit*50)+'%"></b></span><span>'+money(orig)+'</span><span class="'+(p<0?'loss':'')+'">'+money(p)+'</span>';return btn
 }));
 const r=rows.find(r=>r.year===selected),trade=r.v[mode];
 $('year').textContent=selected+' 年 · 四次成交';$('pnl').textContent=trade?money(trade[field])+' 元':'缺少分时';
 $('quotes').innerHTML=r.quotes.map((q,j)=>{
 const [code,d]=q.key.split('-');const data=[['交易所开盘',price(q.daily[0])],['模拟价',trade?price(trade.prices[j]):'—']];
 if(q.first)data.push(['首段低至高',price(q.first[2])+' 至 '+price(q.first[1])],['首段量',money(q.first[4])+' 手'],['全天量差',money(q.delta[4])+' 手']);
 else data.push(['分时','无记录']);
 return '<article><small>'+d.slice(4,6)+'/'+d.slice(6)+'　'+code+'　'+['开多','开空','平多','平空'][j]+'</small>'+data.map(([a,b])=>'<div><span>'+a+'</span><b>'+b+'</b></div>').join('')+'</article>'}).join('');
}
$('mode').onchange=$('double').onchange=draw;draw()
</script></html>
