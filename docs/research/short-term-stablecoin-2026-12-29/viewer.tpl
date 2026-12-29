<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>稳定币回归交易 · L-410</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f7f3;color:#182e37;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:auto;padding:26px 18px 45px}
nav,.options,.buttons,.line{display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
nav,small,.note,label{font-size:.88rem;color:#465e67}
nav{border-bottom:1px solid #c3cdcc;padding-bottom:14px}
a{color:#0a6563;text-underline-offset:4px}
h1{font-size:clamp(1.38rem,5.5vw,2rem);line-height:1.32;margin:26px 0 10px}
h2{font-size:1.04rem;margin:0 0 16px}
p{margin:8px 0 20px}
button,select{font:inherit;font-size:.95rem;padding:9px 15px;border:1px solid #bccbce;color:inherit;background:white;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#1c4d57;color:white;border-color:#1c4d57}
select{color:#182e37;max-width:100%}
label{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
section{background:white;border:1px solid #d5dedd;border-radius:12px;padding:clamp(15px,3vw,26px);margin:16px 0}
.line{margin-bottom:5px}
.track{background:#eef2f1;height:12px;position:relative}
.track:after{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid #56727a}
.bar{position:absolute;top:0;bottom:0;background:#007665}
.bar.neg{background:#b44724}
.item{margin-bottom:16px}
#comparison{display:block;font-size:1.25rem;padding:12px 0 4px;border-top:1px solid #d5dedd}
#detail{margin-bottom:0}
#method{border-left:3px solid #1c4d57;padding:0 0 0 12px;margin:22px 0}
@media(max-width:500px){main{padding:18px 12px}.buttons,label{width:100%}.buttons button,select{flex:auto;padding:9px 5px}.item .line{font-size:.9rem}}
</style>
<style>
.track:after{display:none}
.bar{background:#b44724}
#risk{font-size:clamp(2.1rem,6vw,2.8rem);font-weight:700;color:#953c1d}
#miss{display:block;color:#465e67}
#when{margin-bottom:8px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:12px 24px;padding:16px 0;border-top:1px solid #d5dedd;margin:16px 0 0}
.facts b{display:block;font-size:1.18rem}
</style>
<style>
#orders{display:grid;gap:8px}
#orders button{border-radius:6px;padding:10px;display:grid;grid-template-columns:1fr auto;gap:5px;text-align:left;align-items:center}
#orders .track{grid-column:1/-1;display:block;height:7px;background:#e2e9e9}
#orders .track:after{display:block}
#orders .pos{background:#007665}
#orders button:focus-visible{outline:3px solid #bd601f}
#orders .bar{min-width:1px}
#orders b{text-align:right}
#orders small{color:inherit}
#ticket{border-left:3px solid #22736d;padding-left:14px;margin-top:20px}
#ticket p{margin:5px 0 12px}
#equity{font-size:2rem}
@media(max-width:500px){.buttons{gap:5px}#orders button{font-size:.88rem}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-410 · Kraken 美元现货</span></nav>
<h1>价格回到 1 美元，这笔交易能赚钱吗？</h1>
<p>五分钟收盘低于 0.99 美元后再等五分钟买入。买入棒结束后挂单，最高价穿过 1 美元才按 1 美元卖，最多等 72 小时再按市价退出。</p>
<div class="buttons" role="group" aria-label="美元交易对">
<button data-coin="USDT" aria-pressed="true">USDT</button><button data-coin="USDC" aria-pressed="false">USDC</button><button data-coin="DAI" aria-pressed="false">DAI</button><button data-coin="UST" aria-pressed="false">UST</button>
</div>
<section aria-live="polite">
<h2 id="when"></h2>
<small>各自投入 1,000 美元，期末余额</small><br>
<strong id="equity"></strong>
<p id="state"></p>
<div class="facts">
<div><small>平均每笔净收益</small><b id="net"></b></div>
<div><small>费用和滑点翻倍</small><b id="double"></b></div>
<div><small>已平仓净值最大回撤</small><b id="dd"></b></div>
<div><small>计入持仓低价的回撤</small><b id="lowDD"></b></div>
</div>
</section>
<section>
<h2>每次跌破后的交易</h2>
<p class="note">点选日期查看详情。按 UTC 信号时段排序，条长按本币最大单笔净收益绝对值缩放，左亏右盈。</p>
<div id="orders"></div>
<div id="ticket" aria-live="polite"></div>
</section>
<p class="note">四个市场均未过观察线。每边手续费 0.20%，市价单另计 0.05% 滑点。成交只按历史行情估算，缺少队列与深度，未计提现成本。历史脱锚可能再次发生。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const pct=x=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+'%'
const buttons=document.querySelectorAll('[data-coin]')
function show(k){
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.coin===k)))
 const {summary:s,orders}=data[k]
 el('when').textContent=k+' · '+s.first.slice(0,10)+' 至 '+s.last.slice(0,10)
 el('equity').textContent=s.end.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' 美元'
 el('state').textContent=s.signals+' 次信号中成交 '+s.n+' 笔，盈利 '+s.wins+' 笔。固定每次投入 1,000 美元时，'+s.thin+' 笔至少一侧超过该五分钟成交量的 1%。'
 for(const key of ['net','double','dd','lowDD'])el(key).textContent=pct(s[key])
 const scale=Math.max(...orders.map(x=>Math.abs(x.net||0)))
 const list=el('orders'),ticket=el('ticket')
 list.replaceChildren()
 orders.forEach((r,i)=>{
  const b=document.createElement('button'),v=r.net||0,w=50*Math.abs(v)/scale
  b.innerHTML='<small>'+r.signal+'</small><b>'+(r.reason==='miss'?'缺价跳过':pct(v))+'</b>'+(v?'<span class="track"><i class="bar '+(v<0?'neg':'pos')+'" style="width:'+w+'%;left:'+(v<0?50-w:50)+'%"></i></span>':'')
  b.onclick=()=>{
   b.after(ticket)
   for(const x of list.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b))
   el('ticket').innerHTML='<strong>'+r.signal+' · 信号收盘 '+r.price+'</strong>'+(r.reason==='miss'?'<p>预定买入的五分钟没有成交记录，未追单。</p>':'<p>'+r.entry+' 买入 '+r.buy+'<br>'+r.exit+' '+(r.reason==='target'?'限价卖出':'到期卖出')+' '+r.sell+'</p><p>持仓低价 '+r.low+'，毛收益 '+pct(r.gross)+'，净收益 '+pct(r.net)+'。</p>')
  }
  list.append(b)
 })
 list.children[orders.findIndex(r=>r.net!=null)].click()
}
buttons.forEach(b=>b.onclick=()=>show(b.dataset.coin))
show('USDT')
</script>
</html>
