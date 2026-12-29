<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>打新账户风险 · L-404</title>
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
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-404 · 注册制新股</span></nav>
<h1>整个区间只中一只新股，结果会怎样？</h1>
<p>假定已有对应权限和单市场日均 10 万元合格持仓，每只新股都申购并足额缴款。同一只股票中多签合并计算。按申购年分组，上市截至 2023 年 10 月。</p>
<div class="options">
<div class="buttons" role="group" aria-label="市场"><button data-board="K" aria-pressed="true">科创板</button><button data-board="C" aria-pressed="false">创业板</button></div>
<label>区间<select id="period"></select></label>
<label>情景<select id="mode"><option value="open">首日开盘卖出</option><option value="low">首日最低价卖出</option><option value="free">开盘卖出，时间成本为零</option></select></label>
</div>
<section aria-live="polite">
<h2 id="when"></h2>
<small>只中一只的账户中，整个区间的净亏比例</small>
<div id="risk"></div><span id="miss"></span>
<div class="facts">
<div><small>缴款中位数</small><b id="pay"></b></div>
<div><small>净额中位数</small><b id="net"></b></div>
<div><small>净额第 5 百分位</small><b id="p5"></b></div>
<div><small>净额第 95 百分位</small><b id="p95"></b></div>
</div>
</section>
<section>
<h2>全部申购账户按中签股票只数分布</h2>
<div id="chart"></div>
<small>条长对应全部账户中的占比。未中账户仍可能因每次 1 元时间成本而亏损。</small>
</section>
<section>
<h2>同一只新股，缴款多且开盘破发</h2>
<label>单只缴款超过<select id="limit"><option value="0">1 万元</option><option value="1">5 万元</option><option value="2">10 万元</option></select></label>
<div class="facts" aria-live="polite">
<div><small>至少一次超过门槛</small><b id="bill"></b></div>
<div><small>至少一次超门槛且破发</small><b id="below"></b></div>
</div>
<small>两项均按全部账户计算，破发指首开低于发行价。切换卖出情景不改变这两项。</small>
</section>
<p class="note">按不同新股独立、配号起点均匀计算。扣卖出费用与资金占用，未含底仓盈亏、资金短缺或个人权限限制。历史模型无法保证未来中签和收益。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const pct=x=>(100*x).toFixed(2)+'%'
const yuan=x=>Math.round(x).toLocaleString('zh-CN').replace('-','−')+' 元'
let board='K'
function update(){
 const d=data[board][el('period').value], m=d.modes[el('mode').value], s=m.single
 el('when').textContent='共申购 '+d.n+' 只，其中只中一只的概率为 '+pct(s.prob)
 el('risk').textContent=pct(s.loss)
 el('miss').textContent='只中一只的账户中，'+pct(s.multi)+' 在该股中了多签。'
 el('pay').textContent=yuan(s.payQuantiles[1])
 const fields=['p5','net','p95']
 fields.forEach((id,i)=>el(id).textContent=yuan(s.netQuantiles[i]))
 el('chart').innerHTML=m.groups.map((v,i)=>'<div class="item"><div class="line"><span>'+['未中','一只','两只','三只及以上'][i]+'</span><b>'+pct(v.prob)+'</b></div><div class="track"><div class="bar" style="width:'+v.prob*100+'%"></div></div></div>').join('')
 const bill=d.bills[el('limit').value]
 el('bill').textContent=pct(bill.prob)
 el('below').textContent=pct(bill.below)
}
const buttons=document.querySelectorAll('[data-board]')
function switchBoard(value){
 board=value
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.board===board)))
 const last=el('period').value
 const labels={since:'2022 年起',full:'全样本'}
 el('period').replaceChildren(...['since','full',...Object.keys(data[board]).filter(y=>/^\d+$/.test(y))].map(y=>new Option(labels[y]||y+' 年',y)))
 el('period').value=last in data[board]?last:'since'
 update()
}
buttons.forEach(b=>b.onclick=()=>switchBoard(b.dataset.board))
for(const id of ['period','mode','limit'])el(id).onchange=update
switchBoard('K')
</script>
</html>
