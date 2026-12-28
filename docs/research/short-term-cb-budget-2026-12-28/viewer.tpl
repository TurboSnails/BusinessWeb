<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债申购的时间账 · L-355</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f5f1;color:#193446;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:840px;margin:auto;padding:23px 18px 48px}
nav,.line{display:flex;justify-content:space-between;align-items:baseline;gap:5px 14px;flex-wrap:wrap}
nav,small,p,label{font-size:14px;color:#506675}
a{color:#09685c;text-underline-offset:3px}
h1{font-size:clamp(24px,4vw,34px);line-height:1.35;margin:20px 0 6px;letter-spacing:-.03em}
h2{font-size:18px;margin:0}p{margin:0 0 10px}
button,select{font:inherit;color:inherit;cursor:pointer;background:white;border:1px solid #bbc9cb;border-radius:5px;padding:7px}
button[aria-pressed=true]{background:#155e56;color:white;border-color:#155e56}
:focus-visible{outline:3px solid #b95626;outline-offset:2px}
section{background:white;border-top:3px solid #183b4c;padding:16px 20px 20px;margin:15px 0}
#units{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:6px 0 16px}
input{width:100%;accent-color:#155e56;cursor:pointer;margin:8px 0}
output{color:#155e56;font-size:20px;font-weight:650}
.track{height:16px;background:linear-gradient(90deg,#edf1f2 49.8%,#738895 49.8% 50.2%,#edf1f2 50.2%);margin:6px 0;position:relative}
.track i{position:absolute;height:100%;background:#16776b}
.track .negative{background:#b4562a}
#rows article{padding:12px 0;border-top:1px solid #d5dee3}
#rows strong{font-size:21px}
#compare{background:#e9f3ef;color:#194f49;padding:10px 12px}
#issue{display:block;width:100%;margin:10px 0}
select{font-size:14px;max-width:100%}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:12px 0}
.stats strong{display:block;font-size:clamp(17px,3.5vw,26px)}
#cash{color:#165c59}
@media(max-width:580px){main{padding:16px 10px}section{padding:12px}.stats small{font-size:12px}.line{gap:3px 8px}button{font-size:15px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-355　/　可转债</span></nav>
<h1>只申购大额转债，能省下多少钱？</h1>
<p>2022 年 8 月至 2026 年 11 月，359 只转债。大额指公告发行总额至少 10 亿元。每次操作都计时，没中签也算。</p>
<section>
<h2 id="size">每只名义申购额</h2>
<div id="units" role="group" aria-labelledby="size">
<button type="button" data-w="100">10 万元</button><button type="button" data-w="500">50 万元</button><button type="button" data-w="1000">100 万元</button>
</div>
<div class="line"><label for="price">每次操作的时间成本</label><output id="cost" for="price"></output></div>
<input id="price" type="range" min="0" max="200" step="5" value="100" aria-label="时间成本（分）">
<div class="line"><small>0 元</small><small>1 元</small><small>2 元</small></div>
</section>
<section aria-live="polite">
<div class="line"><h2>全期合计期望净额</h2><small>中线为不申购 · 0 元</small></div>
<p>扣卖出费用、实际占款和时间成本。两条使用同一刻度。</p>
<div id="rows"></div>
<p id="compare"></p>
<small id="limit"></small>
</section>
<section>
<div class="line"><h2>逐券看申购结果</h2><select id="filter" aria-label="发行额分组"><option value="all">全部发行</option><option value="big">至少 10 亿元</option><option value="small">低于 10 亿元</option></select></div>
<select id="issue" aria-label="选择转债"></select>
<p id="facts"></p>
<div class="stats"><div><small>至少一签</small><strong id="win"></strong></div><div><small>每签净额 / 元</small><strong id="gain"></strong></div><div><small>申购期望 / 元</small><strong id="value"></strong></div></div>
<p id="cash"></p><a id="source" href="#">核对发行公告</a>
</section>
<p>每签缴款 1,000 元，上市首日开盘卖出，卖出扣 0.15%。按笔计息为年化 2%。常备情景改为全期预留 2,000 元计息 2%，额外实缴部分按年化 4% 计。假设各期均合资格且有足额资金补齐。</p>
<p>亏损概率按历史配号起点独立、均匀分布计算，每签净额向上和向下取整到分给出范围。10 万元和每次 1 元是预登记主情景，其他设置仅供比较。无独立留出或实际成交验证。</p>
</main>
<script>
const {results,audit,issues}=__DATA__
const by=id=>document.getElementById(id)
let w='100'
const money=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const pct=p=>p>0&&p<.0001?'<0.01%':(p*100).toFixed(2)+'%'
const cost=()=>Number(by('price').value)/100
function detail(){
 const r=issues[Number(by('issue').value)]
 by('facts').textContent=r.sub+' 申购 · 发行 '+(r.face/1e8).toLocaleString('zh-CN',{maximumFractionDigits:6})+' 亿元 · '+(r.large?'两组均申购':'仅全申购组参与')
 by('win').textContent=pct(1-r['zeroProb'+w])
 by('gain').textContent=money(r.gain)
 by('value').textContent=money(r['profit'+w]+1-cost())
 by('cash').textContent=r.pay+' 缴款，'+r.listing+' 开盘 '+r.open.toFixed(3)+' 元卖出。每签净额未扣时间成本，申购期望已扣。'
 by('source').href='https://static.cninfo.com.cn/'+r.offer
 by('source').textContent='核对 '+r.date+' 发行公告'
}
function draw(){
 const s=results[w], c=cost(), ix=audit.cents.indexOf(Math.round(c*100))
 by('cost').textContent=c.toFixed(2)+' 元'
 by('price').setAttribute('aria-valuetext',by('cost').textContent)
 document.querySelectorAll('[data-w]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.w===w)))
 const net=k=>s[k].before-s[k].n*c
 const scale=Math.max(1,Math.abs(net('A')),Math.abs(net('B')))
 by('rows').replaceChildren()
 for(const k of ['A','B']){
  const r=s[k], q=audit[w][k], total=net(k), bar=50*total/scale
  const article=document.createElement('article')
  const range=pct(q.lossLow[ix])===pct(q.lossHigh[ix])?pct(q.lossLow[ix]):pct(q.lossLow[ix])+' 至 '+pct(q.lossHigh[ix])
  article.innerHTML='<div class="line"><b>'+(k==='A'?'全部申购':'只申购大额')+' · '+r.n+' 次</b><strong id="net'+k+'">'+money(total)+' 元</strong></div><div class="track" aria-hidden="true"><i></i></div><div class="line"><small>全期未中 '+pct(r.noHit)+'</small><small>亏损概率 '+range+'</small></div><small>改为常备 2,000 元后，期望净额 '+money(q.reserve+(1-c)*r.n)+' 元</small>'
  const fill=article.querySelector('i')
  fill.style.left=(50+Math.min(0,bar))+'%'
  fill.style.width=Math.abs(bar)+'%'
  fill.classList.toggle('negative',bar<0)
  by('rows').append(article)
 }
 by('compare').textContent='只申购大额少操作 '+(s.A.n-s.B.n)+' 次，相对全部申购的期望差额为 '+money(net('B')-net('A'))+' 元。'
 by('limit').textContent='按笔计息时，两组期望相同的时间成本约为每次 '+((s.A.before-s.B.before)/(s.A.n-s.B.n)).toFixed(2)+' 元。只申购大额的盈亏平衡点约为每次 '+s.B.breakEven.toFixed(2)+' 元。'
 detail()
}
function populate(){
 const mode=by('filter').value
 by('issue').replaceChildren()
 issues.forEach((r,i)=>{
  if(mode==='all'||r.large===(mode==='big'))by('issue').add(new Option(r.sub+'　'+r.name+'　'+r.code,i))
 })
 detail()
}
by('filter').onchange=populate
by('issue').onchange=detail
by('price').oninput=draw
document.querySelectorAll('[data-w]').forEach(el=>el.onclick=()=>{w=el.dataset.w;draw()})
populate()
draw()
</script>
</html>
