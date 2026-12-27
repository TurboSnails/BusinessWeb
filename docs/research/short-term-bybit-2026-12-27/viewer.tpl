<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>两所资金费与十日盈亏 · L-301</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#edf3f6;color:#142f44;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:890px;margin:auto;padding:30px 24px}
h1{font-size:clamp(23px,4vw,34px);line-height:1.35;margin:0}
h2{font-size:18px;margin:0}
p{margin:8px 0 16px}
section{background:white;border-radius:14px;overflow:hidden;margin:14px 0}
header{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:space-between}
nav{display:flex;gap:6px}
button,select{font:inherit;color:inherit;background:white;cursor:pointer;padding:4px 12px;border-radius:6px;border:1px solid #9fb4c2;min-height:42px}
button[aria-pressed=true]{color:white;background:#163853;border-color:#163853}
button:focus-visible,select:focus-visible{outline:3px solid #b45b2a;outline-offset:2px}
.top{background:#153a54;padding:16px 4%;color:white}
.top p{font-size:14px;margin:5px 0 0}
.entry{display:grid;align-items:center;grid-template-columns:24% 1fr 5em;gap:10px;padding:10px 4%}
.entry:nth-child(even),.money:nth-child(odd){background:#f2f6f8}
small{display:block;color:#456075}
.tracks,.values{display:grid;gap:2px}
.track{position:relative;height:22px}
.track:before{position:absolute;content:'';height:100%;width:1px;left:25%;background:#738c9a}
i{position:absolute;height:10px;top:6px;border-radius:2px}
.b{background:#057b74}
.n{background:#5767af}
.values,.money b{text-align:right;font-size:15px}
.key{display:flex;align-items:center;flex-wrap:wrap;gap:7px;padding:12px 4%;font-size:14px}
.key span{display:inline-block;width:13px;height:10px;border-radius:2px}
.key span:nth-of-type(2){margin-left:10px}
.key b{margin-left:auto}
.acct{padding:16px 4%;border-bottom:1px solid #cbd8e0}
.money{display:flex;justify-content:space-between;padding:6px 4%}
.loss{color:#9b491a}
#note{padding:0 4%;color:#435f70;margin:12px 0 16px}
aside{font-size:14px;line-height:1.8}
a{color:#08645f;text-underline-offset:4px}
@media(max-width:570px){
 main{padding:18px 9px}body{font-size:14px}
 button,select{padding:2px 9px}h2{font-size:16px}
 .entry{padding:7px 3%;grid-template-columns:31% 1fr 3.9em;gap:4px}
 .key{font-size:13px;padding:10px 3%}.key span:nth-of-type(2){margin-left:5px}
 .values{font-size:14px}.top{padding:12px 3%}.acct{padding:11px 3%}
}
</style>
<main>
<header><h1>资金费换所复核</h1><nav aria-label="币种"><button data-coin="BTC">BTC</button><button data-coin="ETH">ETH</button></nav></header>
<p>两所同时触发时，净收益更高吗？按两所各自是否触发分组，对比买现货、卖等量永续合约后的十日净均。</p>
<section>
<div class="top">
<h2>两所同日开仓，各自平仓</h2>
<p>2021 年 8 月至 2026 年 11 月。两所都具备完整行情的日期才参与比较，未触发的一侧也模拟相同交易。</p>
</div>
<div class="key"><span class="b"></span>Bybit<span class="n"></span>Binance<b>净均 / 基点</b></div>
<div id="groups"></div>
</section>
<section>
<header class="acct"><h2>Bybit 账户盈亏</h2>
<select aria-label="账户统计期间">
<option value="all">全期</option><option value="since23">2023 年起</option><option value="since25">2025 年起</option>
</select></header>
<div id="account" aria-live="polite"></div>
<p id="note"></p>
</section>
<aside>
<p>账户各从 10,000 USDT 起步，按入场日归入所选时期，持仓期间不再开仓。各行分别估算，资金成本仅在持仓期间按年化 4% 扣除。限量按当地费率和数量步长分批成交。</p>
<p>上图每个基点为总资金的 0.01%。两所信号可能重叠，收益不能叠加。两币的全期双倍成本账户均亏损，未通过这次复核。</p>
<a href="RESULTS.md">查看 L-301 回测及订单核查</a>
</aside>
</main>
<script>
const data=__DATA__
const groups={both:'两所均触发',bybit:'仅 Bybit',binance:'仅 Binance',neither:'均未触发'}
const modes={normal:'基准成本',double:'双倍成本',delay:'双腿晚一小时',local:'当地费率和步长',cap:'每五分钟限量 1%',capital:'基准扣除资金成本'}
const el=id=>document.getElementById(id)
const fmt=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(2)
const buttons=document.querySelectorAll('button')
const period=document.querySelector('select')
let coin='BTC'
function draw(){
 const r=data[coin]
 for(const btn of buttons)btn.setAttribute('aria-pressed',String(btn.dataset.coin===coin))
 el('groups').replaceChildren()
 for(const [key,label] of Object.entries(groups)){
  const g=r.groups[key]
  const row=document.createElement('div')
  row.className='entry'
  row.innerHTML='<div>'+label+'<small>'+g.bybit.n+' 天</small></div><div class="tracks"></div><div class="values"></div>'
  for(const v of ['bybit','binance']){
   const x=g[v].unit*10000
   const bar=document.createElement('div')
   bar.className='track'
   const line=document.createElement('i')
   line.className=v==='bybit'?'b':'n'
   line.style.width=Math.abs(x)*2.5+'%'
   line.style.left=25+Math.min(x,0)*2.5+'%'
   bar.append(line)
   row.children[1].append(bar)
   const value=document.createElement('b')
   value.setAttribute('aria-label',v+' '+fmt(x)+' 基点')
   value.textContent=fmt(x)
   row.children[2].append(value)
  }
  el('groups').append(row)
 }
 const a=r.periods[period.value]
 el('account').replaceChildren()
 for(const [key,label] of Object.entries(modes)){
  const line=document.createElement('div')
  line.className='money'
  line.innerHTML='<span>'+label+'</span><b>'+fmt(a[key])+' USDT</b>'
  if(a[key]<0)line.lastChild.className='loss'
  el('account').append(line)
 }
 el('note').textContent='限量模拟共 '+a.orders+' 笔，'+a.full+' 笔买满，'+a.slow+' 笔退出用时超过一小时。'
}
for(const btn of buttons)btn.onclick=()=>{coin=btn.dataset.coin;draw()}
period.onchange=draw
draw()
</script>
</html>
