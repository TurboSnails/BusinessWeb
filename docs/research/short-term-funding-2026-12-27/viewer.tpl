<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>高资金费配对交易的年度账单 · L-300</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#edf3f6;color:#142f44;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:880px;margin:auto;padding:32px 22px}
h1{font-size:clamp(23px,4vw,34px);line-height:1.35;margin:0}
p{margin:9px 0 18px}
nav{display:flex;gap:6px;flex-wrap:wrap;margin:18px 0}
button,select{font:inherit;cursor:pointer;border:1px solid #a3b6c2;background:white;color:inherit;border-radius:7px;min-height:44px;padding:4px 12px}
button[aria-pressed=true]{background:#173953;color:#fff;border-color:#173953}
:focus-visible{outline:3px solid #b74c1b;outline-offset:2px}
section{background:white;border-radius:14px;overflow:hidden}
header{display:flex;align-items:center;justify-content:space-between;padding:18px 4%}
h2{font-size:19px;margin:0}
.row{display:grid;grid-template-columns:4em 4em minmax(0,1fr) 6.1em;gap:8px;align-items:center;padding:7px 4%;min-height:45px}
.row span:nth-child(2),b{text-align:right}
.row:nth-child(even){background:#f3f7f9}
.legend{font-size:14px;color:#476378}
.track{position:relative;height:26px}
.track:before{content:'';position:absolute;left:20%;width:1px;height:100%;background:#8299a9}
i{position:absolute;border-radius:2px;height:14px;top:6px;background:#087970}
.loss{background:#b25029}
.dim{color:#526e80}
footer{background:#153a54;color:white;padding:14px 4%;display:flex;gap:20px}
footer div{flex:1}
strong{display:block;font-size:clamp(19px,3vw,27px);font-weight:650}
#help{font-size:14px;padding:2px 4% 12px;margin:10px 0;color:#445e71}
aside{font-size:15px;line-height:1.8}
a{color:#08645f;text-underline-offset:4px}
@media(max-width:600px){
 main{padding:20px 10px}body{font-size:14px}button{flex:1;white-space:nowrap;font-size:13px;padding:3px}
 header{flex-wrap:wrap;gap:8px;padding:13px 3%}h2{font-size:16px}select{padding:4px 6px}
 .row{padding:6px 3%;gap:4px;grid-template-columns:2.8em 2.5em minmax(0,1fr) 5.3em}
 footer{font-size:13px;gap:8px}aside{font-size:14px}
}
</style>
<main>
<h1>高资金费交易，利润集中在哪几年？</h1>
<p>买入现货，同时卖出等量永续合约。每个模拟账户从 10,000 USDT 起步，持仓期间跳过重复信号。</p>
<nav aria-label="币种和持仓期">
<button data-rule="BTC10">BTC 10 日</button><button data-rule="ETH10">ETH 10 日</button>
<button data-rule="BTC5">BTC 5 日</button><button data-rule="ETH5">ETH 5 日</button>
</nav>
<section>
<header>
<h2>按入场年归集盈亏</h2>
<select aria-label="成本与成交情形">
<option value="1">基准成本</option>
<option value="2">计入 4% 年资金成本</option>
<option value="3">双倍交易成本</option>
<option value="4">永续晚五分钟成交</option>
</select>
</header>
<div class="row legend"><span>年份</span><span>笔数</span><span></span><b>USDT</b></div>
<div id="bars"></div>
<p id="help"></p>
<footer aria-live="polite">
<div>全期累计盈亏<strong id="all"></strong></div>
<div>2023 年起累计盈亏<strong id="recent"></strong></div>
</footer>
</section>
<aside>
<p id="finding"></p>
<p id="risk"></p>
<p>两组十日策略有 429 个重叠持仓日。2025 年至 2026 年 11 月底均无信号。历史数据已用，双腿同时成交和平台风险未验证。</p>
<a href="RESULTS.md">查看 L-300 回测报告</a>
</aside>
</main>
<script>
const data=__DATA__
const by=id=>document.getElementById(id)
const fmt=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(2)
const desc=['','含现货、永续开平仓手续费和滑点。空仓无利息。','以入场时账户净值为本金，只对持仓天数按年化 4% 计息后从原利润扣除。','手续费与滑点一起翻倍，按变动后的账户余额重新确定下次下单量。','现货保持原成交时段，永续开仓和平仓都推迟五分钟，固定原数量。']
let key='BTC10'
const choice=document.querySelector('select')
const buttons=document.querySelectorAll('[data-rule]')
function draw(){
 const x=data[key], j=Number(choice.value)
 for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.rule===key))
 by('bars').replaceChildren()
 const sum=start=>x.years.slice(start).reduce((total,r)=>total+r[j],0)
 for(const [index,row] of x.years.entries()){
  const y=row[j],width=Math.abs(y)*.08
  const line=document.createElement('div')
  line.className='row'+(row[0]?'':' dim')
  line.innerHTML='<span>'+String(2020+index)+'</span><span>'+row[0]+'</span><span class="track"><i></i></span><b>'+(row[0]?fmt(y):'无交易')+'</b>'
  const bar=line.querySelector('i')
  bar.className=y<0?'loss':''
  bar.style.left=(20-(y<0?width:0))+'%'
  bar.style.width=width+'%'
  by('bars').append(line)
 }
 by('all').textContent=fmt(sum(0))
 by('recent').textContent=fmt(sum(3))
 by('help').textContent=desc[j]+' 2020 年从 3 月开始。'
 by('finding').textContent='基准回测中，'+x.n+' 个完整信号日的平均净收益为 '+fmt(x.net*100)+'%，'+(x.watch?'达到历史观察门槛。':'双倍成本账户亏损，未过观察门槛。')+'最后一次触发在 '+x.last+'。'
 by('risk').textContent='按两腿五分钟收盘价估算，基准账户最大回撤 '+fmt(x.dd*100)+'%。持仓中有 '+x.miss+' 个五分钟时段缺少同步成交，实际回撤可能更深。'
}
for(const b of buttons)b.onclick=()=>{key=b.dataset.rule;draw()}
choice.onchange=draw
draw()
</script>
</html>
