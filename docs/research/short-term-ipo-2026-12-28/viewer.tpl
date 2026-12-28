<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>注册制打新 · 单户收支</title>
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
.strip{display:flex;background:#bed9d3;height:20px;margin:14px 0 7px}
.strip span{background:#ac4f2d}
.strip i{background:repeating-linear-gradient(135deg,#dfcbb8 0 4px,#fff3e9 4px 7px)}
#split strong{color:var(--rust)}
#periods button{border:0;color:var(--pine);background:none;cursor:pointer;text-decoration:underline;text-underline-offset:3px;font:inherit;padding:8px 2px}
#periods th{padding-block:4px}
#periods th:first-child{width:24%}
#periods th:nth-child(2){width:27%}
#periods th:nth-child(3){width:26%}
#cost{color:var(--rust)}
#title{margin-bottom:8px}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>A 股 · L-362</span></nav>
<h1>打新有收益，<span>一户能分到多少？</span></h1>
<p>假定已有交易权限，单市场日均合格持仓 10 万元。每次最多 20 个配号，中签全额缴款，上市首日开盘卖出。下列收支均以元计，不含底仓盈亏。</p>
<div class="controls">
<label>板块与申购范围<select id="rule"></select></label>
<label>按申购日分段<select id="period"></select></label>
</div>
<article aria-live="polite">
<h2 id="title"></h2>
<p id="sample"></p>
<div class="balance">
<div><small>一户合计期望</small><strong id="total"></strong></div>
<div><small>模拟中位数</small><strong id="median"></strong></div>
</div>
<p id="band"></p>
<h2>十万户模拟中，有多少户亏损？</h2>
<div class="strip" aria-hidden="true"><span></span><i></i></div>
<p id="split"></p>
<p id="cost"></p>
<div id="invoice"><p id="cash"></p><p>上市次日起回收本金。假设资金缺口均能及时补齐。</p></div>
</article>
<section>
<h2>全期与近段对照</h2>
<p>点选时期可同步查看单户分布和对应的新股。逐年各自结算，2023 年仅含截至 10 月底已上市的股票。</p>
<table id="periods" aria-label="按申购期查看期望与净亏概率"><thead><tr><th>申购期</th><th>每次期望</th><th>未中概率</th><th>净亏概率</th></tr></thead><tbody></tbody></table>
<p>未中概率按历史尾号和有效起号区间计算。净亏概率来自模拟，包含未中签时的操作成本。两者在抽样时会有小幅偏差。</p>
</section>
<section>
<div class="between"><h2>查一只新股</h2><select id="code" aria-label="选择新股"></select></div>
<p id="dates"></p>
<div class="balance"><div><small>中一签后净额</small><strong id="one"></strong></div><div><small>申购前期望净额</small><strong id="mean"></strong></div></div>
<p id="math"></p>
<p id="tail">每签 500 股，卖出扣 0.25% 且至少 5 元，缴款至上市按年化 2% 计资金成本。左侧单签未扣时间，右侧每次申购扣 1 元。后者用事后公布的中签率和历史开盘价回算，申购时无法预知。</p>
<p>这份历史模拟固定了发行和行情，假设每次起号独立。样本不含 2023 年 11 月之后的市场，真实成交和个人资格未核实。</p>
<a href="RESULTS.md">查看发行资料、费用与判定标准 →</a>
</section>
</main>
<script>
const {groups,labels,rows}=__DATA__
const el=id=>document.getElementById(id)
const pct=(v,d=2)=>(v*100).toFixed(d)+'%'
const money=v=>(Math.abs(v)<.005?'0.00':(v>0?'+':'−')+Math.abs(v).toFixed(2))
function amount(id,v){el(id).textContent=money(v);el(id).className=v<0?'down':'up'}
function options(id,list){el(id).replaceChildren(...list.map(([k,v])=>new Option(v,k)))}
const name=k=>k==='all'?'全期':k==='since'?'2022 起':k
let chosen=[]
function ticket(){
 const r=chosen.find(s=>s.code===el('code').value)
 el('dates').textContent=r.sub+' 申购，'+r.pay+' 缴款，'+r.listed+' 上市。每股发行价 '+r.price.toFixed(2)+' 元，首开 '+r.op.toFixed(2)+' 元。'
 amount('one',r.profit)
 amount('mean',r.net.open)
 el('math').textContent='中一签实缴 '+r.face.toFixed(2)+' 元。本户有 '+r.width+' 个配号，每号中签率 '+pct(r.rate,5)+'。期望签数为 '+r.expected.toFixed(6)+'，乘以单签净额，再扣 1 元。'
}
function selectPeriod(){
 const key=el('rule').value,k=el('period').value,g=groups[key]
 const periods=[['all',g],['since',g.since],...Object.entries(g.years)]
 const r=periods.find(([y])=>k===y)[1]
 const start=key[0]==='K'?'2019':'2020'
 el('title').textContent=(k==='all'?start+' 年至 2023 年 10 月':k==='since'?'2022 年至 2023 年 10 月':k==='2023'?'2023 年至 10 月':k+' 年')+' · '+(g.failed.length?'全期未过线':'全期仅观察')
 el('sample').textContent='参加 '+r.n+' 次，期望获配 '+r.lots.toFixed(2)+' 签。每次期望 '+money(r.mean)+' 元。'
 amount('total',r.net.open)
 amount('median',r.tail[1])
 el('band').textContent='模拟净额的第 5 至 95 百分位为 '+money(r.tail[0])+' 至 '+money(r.tail[2])+' 元。'
 document.querySelector('.strip span').style.width=pct(r.lossFree)
 document.querySelector('.strip i').style.width=pct(r.loss-r.lossFree)
 el('split').innerHTML='实色棕条表示计入交易与资金成本后净亏的 '+pct(r.lossFree)+'。另计每次 1 元时间成本后，净亏比例增至 <strong>'+pct(r.loss)+'</strong>，增加的部分用斜纹标出。'
 el('cost').textContent='其中 '+pct(r.miss)+' 的模拟账户从未中签，只承担 '+r.n+' 元时间成本。'
 el('cash').textContent='只备 1 万元，至少一次资金不够的概率为 '+pct(r.extra)+'。垫款峰值的第 95 百分位为 '+r.peak95.toFixed(0)+' 元。'
 el('periods').querySelector('tbody').innerHTML=periods.map(([y,s])=>'<tr class="'+(k===y?'current':'')+'"><th scope="row"><button type="button" data-key="'+y+'" aria-pressed="'+(k===y)+'">'+name(y)+'</button></th><td>'+money(s.mean)+'</td><td>'+pct(s.zero)+'</td><td>'+pct(s.loss)+'</td></tr>').join('')
 const last=el('code').value
 chosen=rows.filter(s=>s.board===key[0]&&(key[1]==='A'||s.face<=10000)&&(k==='all'||(k==='since'?s.sub>='2022':s.sub.startsWith(k))))
 options('code',chosen.map(s=>[s.code,s.code+'　'+s.name]))
 if(chosen.some(s=>s.code===last))el('code').value=last
 ticket()
}
function selectRule(){
 const prev=el('period').value
 const years=Object.keys(groups[el('rule').value].years)
 options('period',[['all','全部历史'],['since','2022 年至 2023 年 10 月'],...years.map(y=>[y,y+' 年'])])
 if(prev==='since'||years.includes(prev))el('period').value=prev
 selectPeriod()
}
options('rule',Object.entries(labels))
el('rule').onchange=selectRule
el('code').onchange=ticket
el('period').onchange=selectPeriod
el('periods').onclick=e=>{
 const key=e.target.dataset.key
 if(key){el('period').value=key;selectPeriod();document.querySelector('tr.current button').focus({preventScroll:true});el('period').scrollIntoView({block:'center'})}
}
selectRule()
</script>
</html>
