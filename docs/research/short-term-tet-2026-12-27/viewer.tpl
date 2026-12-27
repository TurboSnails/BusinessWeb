<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>越南春节换仓与中盘 ETF 溢价 · L-311</title>
<style>
*{box-sizing:border-box}
body{margin:0;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;background:#f0f4f5;color:#102f41}
main{max-width:880px;margin:auto;padding:30px 24px}
a{color:#00685c;text-underline-offset:4px}
h1{font-size:clamp(23px,4vw,35px);letter-spacing:-.035em;margin:10px 0 4px}
h2{font-size:19px;margin:0}
p{margin:6px 0 18px}
nav,label,.line,.keys,.tablist{display:flex;align-items:center;justify-content:space-between;gap:6px}
nav,footer{font-size:14px;color:#476276}
header{padding:20px 4%;background:#13384e;color:white;border-radius:14px 14px 0 0}
button,select{font:inherit;cursor:pointer;color:inherit}
button,select{border-radius:6px;border:1px solid #97b6bf;padding:6px 12px;background:transparent}
button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #de8730;outline-offset:3px}
.tablist button{flex:1;color:#e1f1f6}
.tablist [aria-pressed=true]{background:#b0f4e0;color:#103c3c;border-color:#b0f4e0;font-weight:bold}
#time{font-size:14px;color:#cbdee6;margin:14px 0 8px}
.triplet{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.triplet div{font-size:14px;border-top:1px solid #628496;padding-top:8px;color:#d5e6ee}
strong{display:block;color:white;font-size:clamp(19px,4vw,32px);line-height:1.3}
#price{color:#b0f4e0}
section{background:white;padding:18px 4%;border-radius:0 0 14px 14px}
.line{display:grid;grid-template-columns:5.5em 1fr 5.5em;gap:14px;margin:15px 0 6px}
.line span:last-child{text-align:right}
.line i{height:1px;background:#859da9;position:relative}
.line i:after{content:"";position:absolute;top:-4px;right:0;width:8px;height:8px;border-top:1px solid #597585;border-right:1px solid #597585;transform:rotate(45deg)}
.line small{display:block;color:#486475;font-size:13px}
#detail,#scenario,footer,#note{font-size:14px}
#detail,#note{color:#405c70}
aside{background:#edf7f3;border-left:3px solid #148273;padding:14px 16px}
aside label{font-weight:bold}
input{accent-color:#007362;width:100%;margin:14px 0 4px}
aside p{margin:6px 0}
.keys{font-size:12px;color:#3a5964}
#reset{padding:3px 8px;border:0;text-decoration:underline;text-underline-offset:4px;color:#00685c;font-size:14px}
section+section{margin-top:16px;border-radius:14px}
select{font-size:14px;max-width:60%}
#rows{display:grid;gap:4px}
.bar{display:grid;align-items:center;grid-template-columns:3em 1fr 5em;gap:8px;text-align:right;padding:2px 0}
.bar span:first-child{text-align:left}
.track{position:relative;height:25px;background:linear-gradient(90deg,transparent calc(50% - .5px),#829da8 0 calc(50% + .5px),transparent 0)}
.bar i{position:absolute;height:11px;top:7px;background:#00796b;border-radius:2px}
.bar .loss{background:#b15a2f}
footer{margin-top:14px}
@media(max-width:560px){
 main{padding:14px 10px}body{font-size:14px}section,header{padding:14px 10px}
 .triplet div,nav,#time,.line small{font-size:12px}button{padding:6px}h2{font-size:16px}
 #scenario,#detail,#note,footer{font-size:13px}aside{padding:10px}.bar{gap:4px}
}
</style>
<main>
<nav><span>越南 · 春节六日换仓</span><a href="RESULTS.md">L-311 回测报告</a></nav>
<h1>指数涨了，买到的 ETF 呢？</h1>
<p>节前第 4 个交易日收盘换入中盘 ETF，复市第 3 日收盘换回大盘 ETF。先看中盘这一侧，比较同期指数、每份净值和场内价格。</p>
<header>
<div role="group" class="tablist" aria-label="基金交易年份"></div>
<div id="time"></div>
<div class="triplet" aria-live="polite">
<div>中盘指数<strong id="index"></strong></div>
<div>每份净值<strong id="nav"></strong></div>
<div>ETF 市价<strong id="price"></strong></div>
</div>
</header>
<section>
<h2>一份 FUEDCMID 的折溢价</h2>
<div class="line"><span><small>入场</small><b id="p0"></b></span><i></i><span><small>退出</small><b id="p1"></b></span></div>
<p id="detail"></p>
<aside>
<label for="premium">假设买入折溢价 <output id="assumed"></output></label>
<input type="range" id="premium" min="-3" max="15" step="0.001">
<div class="keys"><span>折价 3%</span><button id="reset">恢复当年价格</button><span>溢价 15%</span></div>
<p id="scenario" aria-live="polite"></p>
</aside>
</section>
<section>
<label><h2>逐年换仓差额</h2><select aria-label="比较口径">
<option value="fund.net">基金扣费后</option><option value="fund.gross">基金扣费前</option>
<option value="fund.delayed">基金次日开盘</option><option value="fund.double">基金双倍成本</option>
<option value="index.net">指数扣费后模拟</option><option value="index.gross">指数扣费前</option>
<option value="index.other">指数春节减四月底</option>
<option value="index.cn">内地 ETF 同年毛差</option>
</select></label>
<p id="note"></p><div id="rows"></div>
</section>
<footer>市价与净值均以越南盾计。净值在交易后公布，滑杆只解释买入价格变化的影响，未改动下方回测。指数无法直接成交。四年基金历史无独立留出。</footer>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const pct=(v,n=2)=>v==null?'未核实':(v>=0?'+':'−')+(Math.abs(v)*100).toFixed(n)+'%'
const num=v=>v.toLocaleString('zh-CN',{maximumFractionDigits:2})
let active=data.fund.at(-1)
const slider=el('premium')
const selector=document.querySelector('select')
function scenario(real=false){
 if(active.nav0==null){
  el('assumed').textContent='—'
  el('scenario').textContent='缺少入场当天的净值，无法还原溢价。当年换仓扣费后相对持有大盘 ETF 的差额为 '+pct(active.net,3)+'。'
  return
 }
 const premium=real?active.premium0:Number(slider.value)/100
 const price=active.nav0*(1+premium)
 const gross=active.exit/price
 const edge=gross*(.9975/1.0015)**2-1-active.base
 el('assumed').textContent=pct(premium,3)
 el('scenario').textContent='只改变买入价至 '+num(price)+' 盾，中盘 ETF 市价回报为 '+pct(gross-1)+'。计入四笔成本后，换仓比持有大盘 ETF '+(edge>=0?'多':'少')+'赚 '+Math.abs(edge*100).toFixed(3)+' 个百分点。'
}
function detail(r){
 active=r
 for(const btn of document.querySelectorAll('[data-year]'))btn.setAttribute('aria-pressed',String(btn.dataset.year===r.year))
 el('time').textContent=r.start+' 至 '+r.end+'　·　未扣交易成本'
 for(const [id,v] of Object.entries({index:r.midIndex,nav:r.navReturn,price:r.midPrice,p0:r.premium0,p1:r.premium1}))el(id).textContent=pct(v)
 el('detail').textContent='市价从 '+num(r.entry)+' 到 '+num(r.exit)+' 盾。'+(r.nav0==null?'入场净值未核实。':'净值从 '+num(r.nav0)+' 到 '+num(r.nav1)+' 盾。')+'每笔 1,000 万盾，最大一笔约占当天成交额 '+(100*r.capacity).toFixed(1)+'%。'
 slider.disabled=el('reset').disabled=r.nav0==null
 slider.value=100*r.premium0
 scenario(true)
}
for(const item of data.fund){
 const b=document.createElement('button')
 b.dataset.year=b.textContent=item.year
 b.onclick=()=>detail(item)
 document.querySelector('.tablist').append(b)
}
function draw(){
 const [k,metric]=selector.value.split('.')
 const rows=data.annual[k]
 const values=rows.map(r=>r[metric]*100)
 const extent=Math.ceil(Math.max(...values.map(Math.abs)))
 const avg=values.reduce((a,b)=>a+b)/rows.length
 el('note').textContent=rows.length+' 年中 '+values.filter(x=>x>0).length+' 年为正，平均 '+(avg>=0?'+':'−')+Math.abs(avg).toFixed(3)+' 个百分点。中线为零，量程 ±'+extent+'。'
 el('rows').innerHTML=rows.map((r,i)=>{
  const x=values[i],w=Math.abs(x)*50/extent
  return '<div class="bar"><span>'+r.year+'</span><span class="track"><i class="'+(x<0?'loss':'')+'" style="width:'+w+'%;left:'+(x<0?50-w:50)+'%"></i></span><b>'+(x<0?'−':'+')+Math.abs(x).toFixed(3)+'</b></div>'
 }).join('')
}
slider.oninput=()=>scenario()
el('reset').onclick=()=>detail(active)
selector.onchange=draw
detail(active)
draw()
</script>
</html>
