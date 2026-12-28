<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>原股东配债 · 一千股能配多少？</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{text-wrap:balance;font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.controls{display:grid;grid-template-columns:1fr 1.45fr;gap:14px}
#study{margin:16px 0 0;padding:12px 15px;background:var(--soft)}
#mean{font-size:24px;color:var(--pine);font-weight:700}
#yearly{margin-top:12px}
.row{display:grid;grid-template-columns:4em 7em 1fr 6em;align-items:center;min-height:35px;gap:10px;text-align:right;font-size:15px;font-variant-numeric:tabular-nums}
.row>:first-child{text-align:left}
.row i{background:var(--pine);display:block;height:9px}
.row div{background:#dbe5e3}
.row b{color:var(--pine)}
.row .neg,#profit.neg{color:var(--rust)}
.row .neg i{background:var(--rust)}
select{min-width:0}
#profit{color:var(--pine);font-size:23px}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;font-size:15px}
dt{color:var(--muted)}
dd{text-align:right;margin:0;font-variant-numeric:tabular-nums}
footer{border-top:1px solid var(--rule);padding-top:16px;margin-top:20px}
@media(max-width:530px){
 main{padding:16px 14px 36px}
 .controls{grid-template-columns:1fr;gap:8px}
 .row{grid-template-columns:2.9em 5.4em 1fr 4.8em;gap:5px;font-size:13px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-374 · 可转债</span></nav>
<h1>已经持有 1,000 股，配债能多赚多少？</h1>
<p>假设原有股票一直持有。优先额度够 1,000 元就认购 10 张，上市首日开盘卖出。不足则放弃，收益计零。这里仅计算相对放弃配售的差额。</p>
<div class="controls">
<label>发行市场<select id="market"><option value="">沪深合计</option><option value="SH">沪市</option><option value="SZ">深市</option></select></label>
<label>卖出与占款假设<select id="mode"><option value="net">开盘卖出 · 15 基点 · 年息 2%</option><option value="cost">提高成本 · 65 基点 · 年息 4%</option><option value="discount">开盘价九折 · 15 基点 · 年息 2%</option></select></label>
</div>
<div id="study" aria-live="polite"><div class="between"><span>每次遇到发行的净差额</span><output id="mean"></output></div><p id="summary"></p></div>
<section>
<h2>按申购年份看</h2>
<p>条长表示每次净差额的绝对值，三种情景使用同一刻度。2022 年缺 6、7 月，2026 年至 11 月。</p>
<div class="row"><span>年份</span><span>行权 / 发行</span><span></span><span>均值（元）</span></div>
<div id="yearly"></div>
</section>
<section>
<div class="between"><h2>逐券核算</h2><strong id="profit" aria-live="polite"></strong></div>
<label>按申购日期倒序<select id="issue"></select></label>
<dl id="bill"></dl>
<p id="why"></p>
<nav><a id="source" target="_blank" rel="noopener">发行材料 ↗</a><a id="change" target="_blank" rel="noopener" hidden>更正或提示公告 ↗</a></nav>
</section>
<footer><small>只统计已上市样本。每次行权另扣 5 元固定成本，实际额度及成交价未经账户验证。持股本身可能亏损，不能据此推算抢权交易的回报。</small></footer>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const fmt=n=>(n<0?'−':'+')+Math.abs(n).toFixed(2)
const avg=(a,k)=>a.reduce((total,v)=>total+v[k],0)/a.length
const keys=['net','cost','discount']
const markets=['','SH','SZ']
const years=Array.from(new Set(data.map(v=>v.year))).sort()
const subset=(m,y)=>data.filter(r=>(!m||r.market===m)&&(!y||r.year===y))
const scale=Math.max(...markets.flatMap(m=>years.flatMap(y=>keys.map(k=>Math.abs(avg(subset(m,y),k))))))
function bill(){
 const x=data.find(v=>v.code===el('issue').value)
 const mode=el('mode').value, sale=x.opening*(mode==='discount'?.9:1)
 const fee=mode==='cost'?.0065:.0015, rate=mode==='cost'?.04:.02
 el('profit').textContent=fmt(x[mode])+' 元'
 el('profit').className=x[mode]<0?'neg':''
 const entries=[['正股代码',x.stock],['股权登记日',x.record],['每股可配面值',x.perShare+' 元'],['千股理论面额',(1000*Number(x.perShare)).toLocaleString('zh-CN',{maximumFractionDigits:5})+' 元'],['上市日',x.listing],['首日开盘价',x.opening.toFixed(3)+' 元']]
 if(x.exercise) entries.push(['占用本金','1,000 元 × '+x.days+' 天'],['卖出总额',(10*sale).toFixed(2)+' 元'],['卖出费用',(10*sale*fee).toFixed(2)+' 元'],['资金成本',(1000*rate*x.days/365).toFixed(2)+' 元'],['固定成本','5.00 元'])
 el('bill').innerHTML=entries.map(([key,val])=>'<dt>'+key+'</dt><dd>'+val+'</dd>').join('')
 el('why').textContent=x.exercise?'额度足够，只认购 10 张。各项先按原值计算再四舍五入。':'千股额度不足 1,000 元，不依赖尾数分配，本次跳过。'
 const base='https://static.cninfo.com.cn/'
 el('source').href=base+x.offer
 el('change').hidden=!x.amended
 el('change').href=base+x.amended
}
function update(){
 const market=el('market').value, key=el('mode').value
 const rows=subset(market), paid=rows.filter(x=>x.exercise)
 el('mean').textContent=fmt(avg(rows,key))+' 元'
 el('summary').textContent=rows.length+' 次发行中行权 '+paid.length+' 次，亏损 '+paid.filter(x=>x[key]<0).length+' 次。只算行权，每次平均 '+fmt(avg(paid,key))+' 元。'
 el('yearly').innerHTML=years.map(y=>{
  const a=subset(market,y),v=avg(a,key),cls=v<0?'neg':''
  return '<div class="row"><span>'+y+'</span><span>'+a.filter(x=>x.exercise).length+' / '+a.length+'</span><div class="'+cls+'"><i style="width:'+100*Math.abs(v)/scale+'%"></i></div><b class="'+cls+'">'+fmt(v)+'</b></div>'
 }).join('')
 const picker=el('issue'),previous=picker.value
 picker.replaceChildren(...rows.map(x=>new Option(x.sub+' · '+x.code+' '+x.name+(x.exercise?'':'（跳过）'),x.code)))
 if(rows.some(x=>x.code===previous))picker.value=previous
 bill()
}
el('market').onchange=el('mode').onchange=update
el('issue').onchange=bill
update()
</script>
</html>
