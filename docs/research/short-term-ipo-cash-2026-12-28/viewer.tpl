<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>科创板打新 · 备用金账单</title>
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
.controls{display:grid;grid-template-columns:1fr 1.45fr;gap:14px}
.controls label{min-width:0}
article{margin-top:7px;border-top:3px solid var(--ink);background:white;padding:20px}
.n,td,strong,output{font-variant-numeric:tabular-nums}
.balance{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.balance strong{display:block;font-size:clamp(21px,3.9vw,31px)}
.up{color:var(--pine)}
.down{color:var(--rust)}
table{width:100%;border-spacing:0;table-layout:fixed}
td,th{text-align:right;font-size:15px;padding:10px 6px;border-bottom:1px solid var(--rule)}
th{font-weight:550;color:var(--muted);font-size:14px}
th:first-child{text-align:left;width:29%}
tr.current{background:var(--soft)}
tr.current th{box-shadow:inset 3px 0 var(--pine);color:var(--pine)}
#invoice{background:var(--soft);padding:12px;margin-top:15px}
#invoice p{margin:3px 0;color:var(--ink)}
section{margin-top:24px;border-top:2px solid var(--ink);padding-top:15px}
#code{width:auto;max-width:100%;min-width:232px}
#tail{margin-top:15px}
@media(max-width:620px){
 main{padding:15px 12px 32px}
 .controls{grid-template-columns:1fr;gap:8px}
 .controls label:first-child{grid-column:1/-1}
 select{font-size:14px;padding:4px}
 article{padding:13px 10px}
 th,td{font-size:13px;padding:9px 4px}
 .balance{gap:6px}
 #code{width:100%}
 .balance strong{font-size:20px}
 th,small{font-size:13px}
}
@media(max-width:370px){
 td,th,small{font-size:12px;padding:8px 2px}
 tr.current th{padding-left:6px}
 .balance strong{font-size:18px}
 .balance small{padding:0}
}
.controls{margin-bottom:16px}
.ledger{margin-top:20px}
.ledger div{display:flex;justify-content:space-between;gap:10px;border-bottom:1px dotted #8da4a5;padding:7px 0;font-size:15px}
.ledger strong{align-self:center}
.ledger div:last-child{border-bottom:none}
#bar{height:18px;background:#bed9d3;margin:13px 0 5px}
#below{height:100%;background:#a0472d}
th:first-child{width:20%}
th:last-child{width:24%}
h2{margin-bottom:10px}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>科创板 · L-363</span></nav>
<h1>打新不补款，<span>能跑赢持有现金吗？</span></h1>
<p>假设已有交易权限及沪市日均合格持仓 10 万元。另备一笔现金，每次按所有配号都中签预留本金。不借钱，不卖底仓。下表均为累计金额，单位为元。</p>
<div class="controls">
<label>另备现金<select id="fund"><option value="10000">1 万元</option><option value="50000">5 万元</option><option value="100000">10 万元</option></select></label>
<label>申购阶段<select id="period"><option value="all">2019 年 6 月至 2023 年 10 月</option><option value="since">2022 年起至 2023 年 10 月</option></select></label>
</div>
<article aria-live="polite">
<h2 id="head"></h2>
<div class="balance"><div><small>相对现金的均值</small><strong id="mean"></strong></div><div><small>相对现金的中位数</small><strong id="median"></strong></div></div>
<div id="bar" aria-hidden="true"><div id="below"></div></div>
<p id="loss"></p>
<div class="ledger">
<div><span>卖出扣费后，现金平均增加</span><strong id="gross"></strong></div>
<div><span>扣除时间成本，每次 1 元</span><strong id="time"></strong></div>
<div><span>减去同期现金年化 2% 单利</span><strong id="drag"></strong></div>
</div>
<div id="invoice"><p id="zero"></p><p>若从未中签，申购预留的本金会全部释放。时间和放弃的利息仍计入比较。</p></div>
</article>
<section>
<h2>同一阶段，三档现金</h2>
<table aria-label="备用金与相对现金的累计差额"><thead><tr><th>备用金</th><th>平均差额</th><th>中位数</th><th>落后概率</th></tr></thead><tbody id="matrix"></tbody></table>
<p id="bridge"></p>
</section>
<section>
<div class="between"><h2>查一笔申购</h2><select id="code" aria-label="选择新股"></select></div>
<p id="dates"></p>
<div class="balance"><div><small>模拟参加比例</small><strong id="chance"></strong></div><div><small>平均配号数</small><strong id="units"></strong></div></div>
<p id="single"></p>
<p id="tail">每签 500 股，同日按代码升序申报。没中的部分在缴款日结束时释放，中签后按首日开盘卖出，扣 0.25% 且每签至少 5 元。当天回款次日起可再用。</p>
<p>十万条模拟路径只改变连续配号的起点。现金基准和预留方式均为研究假设。三档都未通过观察门槛，未验证实际成交或后续表现。</p>
<a href="RESULTS.md">查看测试门槛与其他卖出情景 →</a>
</section>
</main>
<script>
const {groups,stocks}=__DATA__
const el=id=>document.getElementById(id)
const pct=x=>(100*x).toFixed(2)+'%'
const money=x=>Math.abs(x)<.005?'0.00':(x>0?'+':'−')+Math.abs(x).toFixed(2)
let current
function amount(id,v){el(id).textContent=money(v);el(id).className=v<0?'down':'up'}
function ticket(){
 const k=el('code').value,s=stocks[k],r=current.offers.find(x=>x.code===k)
 el('dates').textContent=s.sub+' 申购，'+s.pay+' 缴款，'+s.listed+' 上市。每个配号预留 '+s.face.toFixed(2)+' 元。'
 el('chance').textContent=pct(r.attempt)
 el('units').textContent=r.units.toFixed(2)+' / '+s.width
 el('single').textContent='平均数包含因现金不足而跳过的账户。此前都未中签时，本次可申购 '+r.noHitWidth+' 个单位。'
}
function draw(){
 const k=el('fund').value,g=groups[el('period').value],v=g[k]
 current=v
 el('head').textContent=v.n+' 只新股，平均参与 '+v.attempts.toFixed(1)+' 次'
 amount('mean',v.mean);amount('median',v.q[1]);amount('gross',v.gross);amount('time',-v.attempts);amount('drag',-v.drag)
 el('below').style.width=pct(v.loss)
 el('loss').textContent='棕色部分为落后现金的 '+pct(v.loss)+'。只看账户余额，有 '+pct(v.lossFree)+' 的路径期末现金低于本金。'
 el('zero').textContent='全程未中的概率为 '+pct(v.zero)+'。这条路径共申购 '+v.noHitN+' 次，相对现金差额为 '+money(-v.noHitN-v.drag)+' 元。'
 el('matrix').innerHTML=Object.entries(g).map(([key,r])=>'<tr class="'+(key===k?'current':'')+'"><th scope="row">'+Number(key)/10000+' 万</th><td>'+money(r.mean)+'</td><td>'+money(r.q[1])+'</td><td>'+pct(r.loss)+'</td></tr>').join('')
 el('bridge').textContent='若只计算实际缴款到卖出的资金成本，当前档平均净额为 '+money(v.same)+' 元，约为可随时补款、每只按上限申购时同期期望收益的 '+pct(v.same/v.baseline)+'。'
 const prev=el('code').value
 el('code').replaceChildren(...v.offers.map(r=>new Option(r.code+'　'+stocks[r.code].name,r.code)))
 if(v.offers.some(r=>r.code===prev))el('code').value=prev
 ticket()
}
el('code').onchange=ticket
el('period').onchange=el('fund').onchange=draw
draw()
</script>
</html>
