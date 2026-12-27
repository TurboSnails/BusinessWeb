<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>春节两笔期指的成交价 · L-326</title>
<style>
*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#1d353c;font-variant-numeric:tabular-nums;max-width:890px;background:#f5f6f4;margin:auto;padding:24px 4% 52px}
header,.heading{display:flex;justify-content:space-between;align-items:center}a{color:#146482}h1{font-size:clamp(22px,4vw,33px);line-height:1.35;margin:28px 0 8px}p{margin:8px 0 18px}
#controls{display:flex;flex-wrap:wrap;gap:14px}label,small,footer,.heading{font-size:14px;color:#47636a}select{display:block;padding:9px 6px;font:inherit;width:100%;border:1px solid #a4bdb8;border-radius:5px;color:#183942;background:white}
label{flex:1 1 220px}section{background:white;border-top:3px solid #086b60;margin:22px 0;padding:18px}
#metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:17px}b{display:block;font-size:20px}
.row{display:grid;align-items:center;width:100%;grid-template-columns:48px 1fr 81px;gap:8px;font:inherit;font-size:15px;color:inherit;border:0;border-bottom:1px solid #e2eae7;background:transparent;text-align:right;cursor:pointer;padding:7px 3px}
.row span:first-child{text-align:left}.row:hover,.row[aria-pressed=true]{background:#edf6f3}.band{height:16px;position:relative;background:linear-gradient(to right,transparent 34.7%,#b9c9c6 34.7% 35%,transparent 35%)}
.band i{position:absolute;left:var(--x);width:var(--w);height:11px;top:3px;background:#08766d}.band i.neg{background:#ac4e2c}.band em{position:absolute;height:16px;border-left:2px solid #2c3a55;left:var(--base)}
#detail{padding:12px 14px;background:#edf6f3;margin:18px 0 0;font-size:15px}button:focus-visible,select:focus-visible{outline:3px solid #a95029}
@media(max-width:600px){section{padding:12px}#metrics{grid-template-columns:1fr 1fr}body{padding-top:15px}.row{grid-template-columns:39px 1fr 65px;font-size:14px}.heading{font-size:12px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-326 · 股指期货</small></header>
<h1>春节期指，晚成交几分钟会怎样？</h1>
<p>多一手中证 500，空一手沪深 300。节前倒数第三日开仓，复市第四日平仓。金额为每年一次交易的模拟净利。</p>
<div id="controls">
<label>成交假设<select id="mode">
<option value="quarter">两腿晚十五分钟</option><option value="open">交易所开盘价</option><option value="five">两腿晚五分钟</option><option value="ten">两腿晚十分钟</option><option value="avg">首五分钟均价</option><option value="ic15">只延后中证 500 十五分钟</option><option value="if15">只延后沪深 300 十五分钟</option><option value="bad">首五分钟最不利</option><option value="edgefirst">补入漏报极值 · 首段最差</option><option value="edgelag">补入漏报极值 · 两腿错开</option><option value="edgewide">补入漏报极值 · 前二十分钟最差</option>
</select></label>
<label>样本范围<select id="quality"><option value="0">全部有分时年份</option><option value="1">日开高低收与总量均吻合</option><option value="2">另核成交额、持仓与均价</option></select></label>
</div>
<section>
<div id="metrics" aria-live="polite"></div>
<div class="heading"><span>年份</span><span>竖线为交易所开盘模拟</span><span>净利 / 元</span></div>
<div id="chart"></div>
<div id="detail" aria-live="polite"></div>
</section>
<p id="note"></p>
<footer>2026 年缺少分时，未计入图中均值。详细报告另列含 2026 年的全天高低价边界。两腿可能无法同时成交，未验证盘口或委托顺序。</footer>
<script>
const all=__DATA__, el=id=>document.getElementById(id),fmt=v=>(v>0?'+':'')+Math.round(v).toLocaleString('zh-CN')
const data=all.filter(v=>v.min),scale=63/Math.max(...data.flatMap(x=>Object.values(x.p).map(Math.abs)))
let selected=2018
function render(){
 const mode=el('mode').value,rows=data.filter(v=>v.verified>=Number(el('quality').value)),nums=rows.map(v=>v.p[mode])
 if(!rows.some(x=>x.year===selected))selected=rows[0].year
 const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
 el('metrics').innerHTML=[['盈利次数',nums.filter(v=>v>0).length+' / '+nums.length],['平均净利',fmt(mean(nums))],['比同年开盘',fmt(mean(nums)-mean(rows.map(x=>x.p.open)))],['去最佳两年',fmt(mean([...nums].sort((a,b)=>b-a).slice(2)))]].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
 el('chart').replaceChildren()
 for(const x of rows){
  const b=document.createElement('button'),v=x.p[mode]
  b.className='row'
  b.setAttribute('aria-pressed',String(selected===x.year))
  b.innerHTML='<span>'+x.year+'</span><span class="band" style="--base:'+(35+x.p.open*scale)+'%;--x:'+(35+Math.min(0,v)*scale)+'%;--w:'+Math.abs(v)*scale+'%"><i class="'+(v<0?'neg':'')+'"></i><em></em></span><span>'+fmt(v)+'</span>'
  b.onclick=()=>{selected=x.year;render();el('chart').querySelector('[aria-pressed=true]').focus({preventScroll:true})}
  el('chart').append(b)
 }
 const x=rows.find(a=>a.year===selected),day=k=>k.slice(-4,-2)+' 月 '+k.slice(-2)+' 日'
 el('detail').textContent=x.year+' 年 '+day(x.days[0])+' 至 '+day(x.days[2])+'，比开盘模拟相差 '+fmt(x.p[mode]-x.p.open)+' 元。四次成交对应的首段最少 '+x.min[0]+' 手，09:45 段最少 '+x.min[1]+' 手。'+['部分合约日高低价有差异。','四个合约日通过价量核对，持仓有差异。','四个合约日均通过加强核对。'][x.verified]
 el('note').textContent=mode.startsWith('edge')?'压力情形把分时遗漏的日内极值放入早盘。错开时先成交一腿，另一腿可在同段或下一段成交。极值未必同时出现。':'点选年份查看成交量和核对情况。每次按名义额万分之一手续费与 0.4 点滑点计费。筛选仅用于核对行情质量。'
}
el('mode').onchange=el('quality').onchange=render
render()
</script></html>
