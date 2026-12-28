<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 六个起点的交易账户</title>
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
article{background:white;margin-top:18px;border-top:3px solid var(--ink);padding:20px}
.controls,.stats{display:grid;grid-template-columns:1.3fr 1fr;gap:14px}
label,.stats div{min-width:0}
.stats{grid-template-columns:1fr 1fr;margin-bottom:12px}
strong,b,output{font-variant-numeric:tabular-nums}
strong{font-size:clamp(23px,4vw,34px);display:block}
.up{color:var(--pine)}.down{color:var(--rust)}
.line{display:grid;grid-template-columns:103px 1fr 100px;gap:10px;padding:9px 0;align-items:center;border-top:1px solid var(--rule);font-size:14px}
.line b{text-align:right}
.bar{height:16px;background:#eff1ed;position:relative}
.bar:after{position:absolute;content:"";left:50%;height:100%;border-left:1px solid var(--ink)}
i{position:absolute;top:2px;height:12px;background:currentColor}
.line.active{background:#e4eee8}
section{padding:16px;margin-top:18px;background:var(--soft)}
section p{margin:6px 0;color:var(--ink)}
#ticket{margin-top:18px;border-top:2px solid var(--ink);padding-top:14px}
#ticket div{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;margin-top:9px}
@media(max-width:600px){
main{padding:14px 12px 32px}article,section{padding:14px}
.controls{grid-template-columns:1fr;gap:8px}
.line{grid-template-columns:1fr auto;gap:5px}
.bar{grid-area:2/1/3/3}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-365　/　跨基金复核</span></nav>
<h1>溢价提示后不买，<span>账户能多赚多少？</span></h1>
<p>2022 年 6 月至 2026 年 11 月。每六个交易日安排一笔交易，次日收盘买入，持有五日。过滤账户遇提示就留现金。</p>
<div class="controls">
<label>跨境 ETF<select id="fund"></select></label>
<label>首个信号日<select id="start"></select></label>
</div>
<article>
<div class="stats" aria-live="polite">
<div><small>照买 · 累计净收益</small><strong id="base"></strong></div>
<div><small>过滤 · 累计净收益</small><strong id="filtered"></strong></div>
</div>
<p id="counts"></p>
<h2>换个起点，结果会变吗？</h2>
<p>过滤减照买，单位为百分点。左侧落后，右侧领先，两侧各 60 个百分点。浅色底纹标出所选起点。</p>
<div id="bars"></div>
<p id="wins"></p>
<div id="ticket"><h2>只看提示后的那笔交易</h2>
<div><span>逐提示日 · 照买净均</span><b id="net"></b></div>
<div><span>不重叠 · 照买累计</span><b id="account"></b></div>
<p id="note"></p>
</div>
<section><h2>未过观察线</h2><p id="reason"></p></section>
</article>
<p>双边各 10 基点，空仓零息。六种起点使用同一段历史，不能当成六次独立验证。带星号的账户含未结估值。日线不能保证成交。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const set=(k,s)=>el(k).textContent=s
const fmt=(n,k=2)=>(n>0?'+':n<0?'−':'')+Math.abs(n).toFixed(k)
const color=n=>n<0?'down':'up'
function show(){
 const code=el('fund').value,d=data[code],idx=Number(el('start').value),a=d.phases[idx]
 for(const k of ['base','filtered']){
   set(k,fmt(a[k])+'%'+(a.marked&&k==='base'?'*':''))
   el(k).className=color(a[k])
 }
 set('counts','原计划成交 '+a.n+' 笔，过滤后少做 '+a.removed+' 笔。累计收益相差 '+fmt(a.delta)+' 个百分点。'+(a.marked?'最后一笔未能按期卖出，照买账户按可见价格估值。':''))
 el('bars').innerHTML=d.phases.map(({start,delta,marked},i)=>
 '<div class="line '+(i===idx?'active':'')+'"><span>'+start+'</span><div class="bar"><i class="'+color(delta)+'" style="width:'+Math.abs(delta)*50/60+'%;left:'+(50+Math.min(0,delta)*50/60)+'%"></i></div><b class="'+color(delta)+'">'+fmt(delta)+(marked?'*':'')+'</b></div>').join('')
 set('wins','6 个起点中，有 '+d.phases.filter(x=>x.delta>0).length+' 个过滤后改善，'+d.phases.filter(x=>x.filtered<0).length+' 个过滤后仍亏损。')
 set('net',fmt(-d.mean,3)+'%'+(d.marked?'*':''))
 set('account',fmt(d.account)+'%')
 set('note',d.n+' 个提示日的持仓可能重叠。上笔卖完才接下一次提示，只剩 '+d.trades+' 笔。两种统计都不含普通日交易。')
 set('reason',d.reason)
}
for(const [k,d] of Object.entries(data).sort((a,b)=>a[1].order-b[1].order))el('fund').add(new Option(k+' · '+d.name,k))
data[el('fund').value].phases.forEach((x,i)=>el('start').add(new Option(x.start,i)))
el('start').onchange=el('fund').onchange=show
show()
</script>
</html>
