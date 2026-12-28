<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 溢价提示后的五日交易</title>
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
article{background:white;margin-top:18px;border-top:3px solid var(--ink);padding:22px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
label,div{min-width:0}
b,strong{font-variant-numeric:tabular-nums}
strong{display:block;font-size:clamp(22px,4vw,34px)}
.up{color:var(--pine)}.down{color:var(--rust)}
#bars{border-block:1px solid var(--rule);padding:13px 0;margin:10px 0}
.row{display:grid;grid-template-columns:124px 1fr 93px;gap:12px;align-items:center;margin:10px 0;font-size:15px}
.row b{text-align:right}
.track{background:#f4f5f2;height:20px;position:relative}
.track:after{content:"";position:absolute;left:50%;height:100%;border-left:1px solid var(--ink)}
i{position:absolute;height:14px;top:3px;background:currentColor}
section{margin-top:18px;background:var(--soft);padding:18px}
section p{margin:6px 0;color:var(--ink)}
#details{margin-top:16px}
#trade{font-size:17px;font-weight:650}
@media(max-width:610px){
main{padding:14px 12px 32px}article,section{padding:14px}
.grid{gap:8px}.fields{grid-template-columns:1fr}.row{grid-template-columns:1fr auto;gap:4px;font-size:14px;margin:14px 0}
.track{grid-area:2/1/3/3;height:16px}i{height:12px;top:2px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-364　/　风险观察</span></nav>
<h1>溢价提示后，<span>要不要跳过这笔交易？</span></h1>
<p>次日收盘买，第六日收盘卖。对照做法是持有现金，利息按零计算。样本从 2022 年 6 月到 2026 年 11 月。</p>
<div class="grid fields">
<label>跨境 ETF<select id="fund"></select></label>
<label>信号日期<select id="period"><option value="all">全部历史</option><option value="before">2025 年以前</option><option value="after">2025 年起</option></select></label>
</div>
<article>
<div class="grid" aria-live="polite">
<div><small>照买 · 平均净收益</small><strong id="buy"></strong></div>
<div><small>跳过 · 相对增益</small><strong id="mean"></strong></div>
</div>
<p id="counts"></p>
<h2>哪些情况下跳过更有利？</h2>
<p>向左表示错过利润，向右表示避开亏损。每侧刻度为 3%，均为每笔平均值。</p>
<div id="bars"></div>
<p id="diff"></p>
<section><h2>连续公告的影响 · 全期复核</h2>
<p id="first"></p><p id="matched"></p></section>
<div id="details">
<label>逐个查看提示日<select id="event"></select></label>
<p id="trade"></p><p id="cost"></p>
</div>
</article>
<p>买卖各计 10 基点。持仓窗口会重叠，不能把各笔相加。历史探索未独立验证，日线无法保证成交。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const signed=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(3)
const pct=x=>signed(x)+'%'
const color=x=>x<0?'down':'up'
const set=(id,s)=>el(id).textContent=s
for(const [code,v] of Object.entries(data).sort((a,b)=>a[1].order-b[1].order))el('fund').add(new Option(code+' · '+v.name,code))
let events
function showTrade(){
 const r=events[Number(el('event').value)]
 const [date,entry,exit,buy,sell,gain,late]=r
 set('trade',exit?entry+' 买入 '+(buy/1000).toFixed(3)+' 元，'+exit+' 卖出 '+(sell/1000).toFixed(3)+' 元。':entry+' 无法买入，两种做法均留现金。')
 set('cost',date+' 提示后，照买净收益 '+pct(-gain)+'，跳过相对增益 '+pct(gain)+'。'+(late?'卖出顺延 '+late+' 个交易日。':''))
}
function draw(){
 const d=data[el('fund').value],key=el('period').value,s=d[key]
 for(const [id,value] of [['mean',s.mean],['buy',-s.mean]]){
   set(id,pct(value));el(id).className=color(value)
 }
 set('counts',s.n+' 个提示日中，跳过少亏 '+s.wins+' 次，错过盈利 '+(s.n-s.cash-s.wins)+' 次，买不到 '+s.cash+' 次。')
 el('bars').innerHTML=[['提示日 · 零费',s.free],['提示日 · 正常费用',s.mean],['提示日 · 双倍费用',s.double],['无提示日 · 正常费用',s.other]].map(([name,v])=>
 '<div class="row"><span>'+name+'</span><div class="track"><i class="'+color(v)+'" style="width:'+Math.abs(v)*50/3+'%;left:'+(50+Math.min(0,v)*50/3)+'%"></i></div><b class="'+color(v)+'">'+pct(v)+'</b></div>').join('')
 set('diff','正常费用下，提示日与 '+s.control+' 个无提示日的跳过增益相差 '+signed(s.diff)+' 个百分点。'+(s.n<30?'这段提示日不足 30 天，样本很少。':''))
 const {first,matched}=d.audit
 set('first','此前五个交易日都没有提示的仅 '+first[0]+' 次，平均跳过增益 '+pct(first[1])+'。')
 set('matched','限于同月有普通日可比的 '+matched[0]+' 个提示日，增益差为 '+signed(matched[1])+' 个百分点。')
 events=d.events.filter(([date])=>key==='all'||(key==='before')===(date<'2025-01-01'))
 el('event').replaceChildren(...events.map((r,i)=>new Option(r[0]+'　照买 '+pct(-r[5]),i)))
 showTrade()
}
el('event').onchange=showTrade
el('fund').onchange=el('period').onchange=draw
draw()
</script>
</html>
