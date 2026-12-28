<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>日经 ETF · 尾盘订单容量</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{text-wrap:balance;font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.tools,.totals{display:grid;grid-template-columns:1.4fr 1fr;gap:16px}
.totals{grid-template-columns:repeat(3,1fr);margin:12px 0}
.totals b{display:block;color:var(--pine);font-size:clamp(18px,3vw,26px)}
.volume{display:grid;grid-template-columns:6em 1fr 6em;gap:12px;align-items:center;margin:11px 0;font-size:14px}
.volume b{text-align:right}
.track{display:block;background:#dde5e2;height:13px}
.track i{display:block;height:100%;background:#9e4326}
.note{padding:12px 16px;background:var(--soft);color:var(--ink);margin-top:14px}
#alert{color:var(--rust);font-size:14px}
fieldset{display:flex;gap:6px;margin:13px 0;border:none;padding:0}
legend{font-size:14px;color:var(--muted);margin-bottom:6px}
button{flex:1;min-height:44px;border:1px solid var(--pine);font:inherit;font-size:14px;background:white;color:var(--pine);border-radius:4px;cursor:pointer}
button[aria-pressed=true]{color:white;background:var(--pine)}
@media(max-width:540px){main{padding:17px 14px 34px}.tools{grid-template-columns:1fr;gap:8px}.totals{gap:5px}.totals b{font-size:16px}.totals small{font-size:12px}h2{font-size:17px}.volume{grid-template-columns:5em 1fr 5.7em;gap:5px;font-size:13px}.note{padding:12px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-381　日经 225</span></nav>
<h1><span>同一笔订单，</span><span>尾盘有多少成交量？</span></h1>
<p>三天前溢价达到 3% 时，原规则跳过下一笔五日交易。假如照买，订单会占用多少成交量？</p>
<div class="tools">
<label>日经 225 ETF<select id="fund"><option value="513520">华夏野村 · 513520</option><option value="513000">易方达 · 513000</option><option value="513880">华安 · 513880</option><option value="159866">工银大和 · 159866</option></select></label>
<label>每笔本金<select id="amount"><option value="100000">10 万元</option><option value="1000000">100 万元</option></select></label>
</div>
<section>
<h2>超过成交量 1% 的交易</h2>
<p>只看原模拟已成交的交易，买卖任一端超过即计入。条形长度为超出比例，右侧为超出笔数与可比笔数。时段越短，能查到的历史也越短。</p>
<div id="bars"></div>
<p id="compare" class="note"></p>
</section>
<section>
<h2>同一批交易，缩短成交时间</h2>
<p>2026-07-27 起的共同样本。逐笔最多买卖该时段成交量的 1%，卖不完顺延。正值为跳过交易少亏，负值为错过盈利。</p>
<fieldset id="period"><legend>收盘前可成交时段</legend>
<button data-key="60">60 分钟</button><button data-key="15">15 分钟</button><button data-key="5">5 分钟</button></fieldset>
<div class="totals" aria-live="polite"><div><small>不限量避损</small><b id="base"></b></div><div><small>限量后避损</small><b id="gain"></b></div><div><small>仅部分买入</small><b id="partial"></b></div></div>
<p id="detail"></p>
<p id="long" class="note"></p>
</section>
<section>
<div class="between"><h2>已有底仓，暂卖再买回</h2><strong id="alert">未过观察线</strong></div>
<p>单独测试 10 万元底仓，触发后次日卖出，等信号消失再买回。以下金额不随上面的单笔本金或成交时段变化。</p>
<div class="totals"><div><small>暂卖期末</small><b id="active"></b></div><div><small>持有期末</small><b id="hold"></b></div><div><small>完成往返</small><b id="rounds"></b></div></div>
<p id="trim"></p>
<p>截至 2026-11-27。每边成本 10 基点，现金零息。成交量上限是事后压力假设，无法保证按收盘价成交。四只基金没有独立留出验证。</p>
</section>
</main>
<script>
const data=__DATA__,$=id=>document.getElementById(id)
let key='5'
const fmt=v=>(v<0?'−':'+')+Math.abs(v).toFixed(3)+'%'
function render(){
 const f=data[$('fund').value],a=f.A[$('amount').value],b=f.B
 $('bars').replaceChildren()
 for(const k of ['240','60','15','5']){
  const v=a.volume[k],line=document.createElement('div')
  line.className='volume'
  line.innerHTML='<span>'+(k==='240'?'全天':'末 '+k+' 分钟')+'</span><span class="track" aria-hidden="true"><i style="width:'+100*v.bar.over1/v.n+'%"></i></span><b>'+v.bar.over1+' / '+v.n+'</b>'
  $('bars').append(line)
 }
 const v=a.volume[key],r=a.recent[key],u=a.recent.unlimited
 $('compare').textContent='同样这 '+v.n+' 笔，按全天量计算有 '+v.full.over1+' 笔超过 1%，只看最后 '+key+' 分钟有 '+v.bar.over1+' 笔超过 1%。订单超过该时段全部成交量的有 '+v.bar.over100+' 笔。'
 for(const btn of document.querySelectorAll('#period button'))btn.setAttribute('aria-pressed',String(btn.dataset.key===key))
 $('base').textContent=fmt(u.gain)
 $('gain').textContent=fmt(r.gain)
 $('partial').textContent=r.partial+' 笔'
 $('detail').textContent='共 '+r.n+' 个计划，'+r.zero+' 笔未买入，'+r.delayed+' 笔延期卖出，期末 '+r.pending+' 笔未结。买不到的计划保留在均值中。'
 $('long').textContent='拉长到 2022 年 9 月起，按最后 60 分钟限量，'+a.methods.close.high.n+' 个高溢价计划的平均避损为 '+fmt(a.methods.close.high.gain)+'。'
 $('active').textContent=(b.value/10000).toFixed(2)+' 万'
 $('hold').textContent=(b.hold/10000).toFixed(2)+' 万'
 $('rounds').textContent=b.rounds+' 轮'
 $('trim').textContent='四项校正 p 为 '+b.holm.toFixed(4)+'。去掉相对持有最有利的十天，累计对数收益落后 '+Math.abs(b.trim).toFixed(2)+' 个百分点。'
}
for(const btn of document.querySelectorAll('#period button'))btn.onclick=()=>{key=btn.dataset.key;render()}
$('amount').onchange=$('fund').onchange=render
render()
</script></html>
