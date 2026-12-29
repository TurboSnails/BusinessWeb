<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>满月晚卖一天，差在哪？ · L-385</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f6f1;color:#132f33;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:940px;padding:24px clamp(14px,4vw,42px) 54px;margin:auto}
nav,.row,.line,.options{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
nav{border-bottom:1px solid #93aaa8;padding-bottom:16px}a{color:#005f62}h1{font-size:clamp(25px,4vw,39px);line-height:1.28;margin:25px 0 6px;letter-spacing:-.04em}
h2{font-size:19px;margin:0}p{margin:6px 0 14px}small,nav,.note{font-size:14px;color:#405a60}
button,select{font:inherit;color:inherit;border:1px solid #849994;border-radius:6px;background:#fff;padding:8px 12px;min-height:44px;cursor:pointer}button:hover{border-color:#005e57}button[aria-pressed=true]{background:#0d514f;color:white}button:focus-visible,select:focus-visible{outline:3px solid #ac5712;outline-offset:2px}
.options{justify-content:start;font-size:15px}.hero{margin:18px 0;border-radius:10px;background:#0e3639;color:#fff;padding:18px 22px}
.hero .note{color:#c1dedc;margin:8px 0 0}.hero b{line-height:1.2;font-size:clamp(22px,3vw,32px);display:block;color:#fff}.hero div:first-child b{color:#96f2d6}
#values{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;font-size:14px}
.grid{display:grid;grid-template-columns:1.1fr 1fr;gap:28px}section{border-top:2px solid #163f43;padding:14px 0}
#bars button{display:grid;grid-template-columns:46px 1fr 66px;gap:6px;align-items:center;width:100%;font-size:14px;text-align:right;padding:3px 8px;border:1px solid transparent;background:none;color:#16343a}
#bars button:is(:hover,[aria-pressed=true]){background:#dfebe5;border-color:#769e93}
#bars span{position:relative;display:block;height:30px;border-bottom:1px solid #d4dfdb}
#bars span:before{position:absolute;left:40%;height:100%;border-left:1px solid #859c99;content:''}i{position:absolute;display:block;height:9px;top:4px;background:#007563}i+i{top:16px;background:#ad501c}
.line{border-bottom:1px solid #d5dfdb;padding:6px 0}.legend{font-size:14px;margin:8px 0;color:#006656}.legend em{font-style:normal;color:#91400f;margin-left:15px}
#example{background:white;border-radius:8px;padding:16px;margin-top:14px}#example p{margin-bottom:0}#example strong{color:#005e57}
@media(max-width:710px){.grid{grid-template-columns:1fr;gap:5px}.hero{padding:16px}#values{grid-template-columns:1fr 1fr}#values div:first-child{grid-column:1/-1}#values div:first-child b{font-size:33px}.options button{flex:auto}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-385　沪深 A 股</span></nav>
<h1>满月晚卖一天，差在哪？</h1>
<p>已有单笔分红持仓，原定恰满一个月时开盘卖出。比较再等一个交易日的税后结果。</p>
<div class="row"><div class="options"><button id="H" aria-pressed="true">单次派息率 ≥ 3%</button><button id="A" aria-pressed="false">全部派息</button></div>
<label>原定卖出年 <select id="year"><option value="all">全部年份</option></select></label></div>
<div class="hero" aria-live="polite"><div id="values"></div><p id="caption" class="note"></p></div>
<div class="grid">
<section><h2>各年晚卖的平均增量</h2><div class="legend">■ 含税差 <em>■ 去掉节税额</em>　<span class="note">单位为基点</span></div><div id="bars"></div>
<p class="note">点年份看明细。竖线为零，右侧数字含税差。每个原定卖出日权重相同，2023 年只到 7 月。</p></section>
<section><h2>多拿或少拿的钱来自哪里</h2><p class="note">相对原定卖出前一日收盘市值，100 基点为 1%。</p><div id="parts"></div>
<p id="risk"></p><p class="note">异常项包括晚卖超时或中间价格无法核对，按晚卖端回收为零处理。两边同日卖出计零差额。</p></section>
</div>
<section><div class="row"><h2>看一笔历史持仓</h2><select id="sample" aria-label="案例分位"><option value="0">较差 · 5% 分位</option><option selected value="1">中位 · 50% 分位</option><option value="2">较好 · 95% 分位</option></select></div>
<div id="example"></div></section>
<p class="note">案例按正常且不同日卖出的情景排序。单次派息率按税前股息除以登记日收盘价计算。模拟采用个人普通账户单一批次，未核实券商逐笔扣款和集合竞价成交。历史结果不代表未来。</p>
</main>
<script>
const data=__DATA__, el=id=>document.getElementById(id)
let key='H'
const fmt=x=>(x>0?'+':'')+x.toFixed(2).replace('-','−')
const pct=x=>(100*x).toFixed(2)+'%'
const bar=x=>'<i style="left:'+(40+Math.min(0,x*.64))+'%;width:'+Math.abs(x*.64)+'%"></i>'
for(const yr of Object.keys(data.H.annual))el('year').add(new Option(yr,yr))
function update(){
 const y=el('year').value,all=data[key],r=y==='all'?all:all.annual[y]
 for(const k of ['A','H'])el(k).setAttribute('aria-pressed',String(k===key))
 el('values').innerHTML=[['晚卖净增量',r.net],['其中节税',r.tax],['去掉节税额',r.flat]].map(([l,v])=>'<div>'+l+' · 基点<b>'+fmt(v)+'</b></div>').join('')
 el('caption').textContent=r.days+' 个原定卖出日，'+r.events.toLocaleString('zh-CN')+' 次分红。'+(all.watch?'全期通过模拟观察线，尚待独立验证。':'全期未过观察线。')
 el('bars').replaceChildren()
 for(const [yr,d] of Object.entries(all.annual)){
  const b=document.createElement('button')
  b.id='bar'+yr;b.setAttribute('aria-pressed',String(yr===y))
  b.setAttribute('aria-label',yr+' 年，含税差 '+fmt(d.net)+'，去掉节税额 '+fmt(d.flat))
  b.innerHTML=yr+'<span>'+bar(d.net)+bar(d.flat)+'</span><b>'+fmt(d.net)+'</b>'
  b.onclick=()=>{el('year').value=yr;update();el(b.id).focus({preventScroll:true})}
  el('bars').append(b)
 }
 el('parts').innerHTML=[['开盘价差','price'],['少缴红利税','tax'],['交易费与滑点差','cost'],['少收现金利息','carry'],['异常情景损失','exception'],['合计','net']].map(([l,k])=>'<div class="line">'+l+'<b>'+fmt(r[k])+'</b></div>').join('')
 el('risk').textContent=r.n.toLocaleString('zh-CN')+' 笔模拟情景中，'+pct(r.win)+' 晚卖更好。较差的 5% 每笔至少少拿约 '+pct(-r.p05/10000)+'。'
 const e=r.examples[+el('sample').value]
 el('example').innerHTML='<b>'+e.code+' · 1,000 股</b><p>'+e.buy+' 买入，'+e.ex+' 除息，每股派 '+Number(e.cash.toFixed(5))+' 元。</p><p>'+e.date+' 按 '+e.p.toFixed(2)+' 元卖，或等到 '+e.late+' 按 '+e.q.toFixed(2)+' 元卖。少缴红利税 '+(100*e.cash).toFixed(2)+' 元，计入股价、交易费、滑点和利息后，<strong>晚卖净差 '+fmt(e.net*e.close/10)+' 元</strong>。</p>'
}
for(const k of ['A','H'])el(k).onclick=()=>{key=k;update()}
el('year').onchange=el('sample').onchange=update
update()
</script></html>
