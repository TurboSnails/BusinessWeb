<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>中标公示到通知书 · L-305</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#142f44;background:#f0f5f6;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:960px;margin:auto;padding:32px 4vw}
a{color:#08645f;text-underline-offset:4px}
h1{font-size:clamp(24px,4vw,36px);letter-spacing:-.03em;margin:0}
p{margin:6px 0 18px}
header{background:#14354f;color:white;padding:20px 4%;border-radius:14px 14px 0 0}
h2{font-size:18px;margin:0}
#days{font-size:14px;color:#cfe1e8;font-weight:400}
#sequence{display:grid;grid-template-columns:1fr 1fr 1.4fr;margin-top:20px}
#sequence div{border-top:2px dashed #91afc0;padding-top:10px;position:relative;color:#d3e3eb}
#sequence div:before{position:absolute;content:"";top:-5px;left:0;width:8px;height:8px;background:currentColor;border-radius:50%}
#sequence div:last-child{color:#87f0d8;border-top:2px solid}
strong{display:block;font-size:clamp(19px,3vw,30px);line-height:1.4}
#note{margin:12px 0 0;font-size:14px}
section{background:white;padding:18px 3%;border-radius:0 0 14px 14px}
label{display:flex;align-items:center;justify-content:space-between;font-weight:600}
select,button{cursor:pointer;font:inherit;color:inherit;background:white;border:0}
select{font-size:15px;border:1px solid #9bafbb;border-radius:6px;padding:7px}
button:focus-visible,select:focus-visible{outline:3px solid #ac460c;outline-offset:1px}
button,.axis{display:grid;align-items:center;grid-template-columns:30% 1fr 6em;gap:12px;width:100%;padding:8px 12px;text-align:left;min-height:45px}
button:hover{background:#f1f6f9}
button[aria-pressed=true]{background:#e1f5ef;border-radius:6px;font-weight:bold;box-shadow:inset 4px 0 #08756d}
.axis,footer{font-size:14px;color:#486376}
.axis{font-size:inherit;margin-top:8px}
.axis small:nth-child(2){display:flex;justify-content:space-between}
.axis small:last-child,b{text-align:right}
.track{position:relative;background:linear-gradient(90deg,transparent calc(50% - .5px),#708596 0 calc(50% + .5px),transparent 0);height:26px}
i{position:absolute;top:7px;height:12px;border-radius:2px;background:#08766a}
.neg{background:#b55c31}
footer{padding-top:15px}
@media(max-width:590px){
 main{padding:16px 10px}section{padding:12px 6px}body{font-size:14px}
 button,.axis{padding:6px;gap:5px;grid-template-columns:39% 1fr 4.95em}
 select{font-size:14px}label{padding-inline:6px}header{padding:14px 10px}
 #sequence{font-size:12px}#days{display:block}#note{font-size:13px}
}
</style>
<main>
<h1>中标消息公布后，还能赚到吗？</h1>
<p>按公告日期确定信号日，次日开盘买入，持有十个交易日。</p>
<header aria-live="polite">
<h2><span id="rule"></span>　<span id="days"></span></h2>
<div id="sequence">
<div>信号日涨跌<strong id="ret"></strong></div>
<div>隔夜跳空<strong id="overnight"></strong></div>
<div>买入后十日净均<strong id="net"></strong></div>
</div>
<p id="note"></p>
<p id="orders" style="font-size:14px;color:#a6edda;margin:6px 0 0"></p>
</header>
<section>
<label>比较十组信号
<select aria-label="切换比较指标">
<option value="net">十日净均</option>
<option value="early">2021 年前净均</option>
<option value="recent">2021 年起净均</option>
<option value="drop10">去最佳十日净均</option>
<option value="gross">十日毛均</option>
<option value="style">净均减同风格毛均</option>
<option value="industry">净均减同行业毛均</option>
<option value="tape">净均减同量价毛均</option>
<option value="peers">与相似股净均之差</option>
</select>
</label>
<div class="axis"><small>信号</small><small><span id="lo"></span><span>0</span><span id="hi"></span></small><small id="unit"></small></div>
<div id="rows"></div>
</section>
<footer>
<p>候选按此前 365 天内是否见过该公司的中标标题拆分。通知书按此前 60 天是否见过候选拆分，可能涉及不同项目。</p>
<p>电网分组参考公告中的订单金额占营业收入比例，无法提取的留在总组。部分原文混有历史订单，详见报告中的比例复核。同日指同一信号日。</p>
<p>前两段均在买入前。各组可能重叠，未买入按零收益计。仅供历史研究。</p>
<a href="RESULTS.md">查看 L-305 回测报告</a>
</footer>
</main>
<script>
const data=__DATA__
const names={P:'候选公示',PN:'候选 · 一年内首见',PR:'候选 · 一年内重复',N:'中标通知书',NP:'通知 · 见过候选',N0:'通知 · 未见候选',G:'电网订单',GH:'电网 · ≥10%',GL:'电网 · <10%',GC:'电网 · 同日 ≥3 家'}
const el=id=>document.getElementById(id)
const value=(x,suffix='%')=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+suffix
let active='GC'
const select=document.querySelector('select')
for(const [k,name] of Object.entries(names)){
 const button=document.createElement('button')
 button.dataset.rule=k
 button.innerHTML='<span>'+name+'</span><span class="track"><i></i></span><b></b>'
 button.onclick=()=>{active=k;draw()}
 el('rows').append(button)
}
function draw(){
 const metric=select.value
 const pct=['net','gross','recent','early','drop10'].includes(metric)
 const extent=Math.max(1,Math.ceil(100*Math.max(...Object.values(data).map(d=>Math.abs(d[metric])))))
 el('lo').textContent='−'+extent
 el('hi').textContent='+'+extent
 el('unit').textContent=pct?'收益率':'百分点'
 for(const button of el('rows').children){
  const k=button.dataset.rule,x=data[k][metric],width=Math.abs(x)*5000/extent
  const bar=button.querySelector('i')
  button.setAttribute('aria-pressed',String(k===active))
  bar.className=x<0?'neg':''
  bar.style.width=width+'%'
  bar.style.left=(x<0?50-width:50)+'%'
  button.querySelector('b').textContent=value(x,pct?'%':'')
 }
 const a=data[active]
 el('rule').textContent=names[active]
 el('days').textContent=a.matched+' 个匹配事件，全期 '+a.dates+' 个交易日'
 for(const id of ['ret','overnight','net'])el(id).textContent=value(a[id])
 el('note').textContent='单独模拟各事件时未买入 '+a.missed+' 笔。十日净均与同行毛均相差 '+value(a.industry,' 个百分点。')+'2021 年前 '+a.earlyDays+' 日净均 '+value(a.early)+'，2021 年起 '+a.recentDays+' 日净均 '+value(a.recent)+'。'
 const detail=el('orders')
 detail.hidden=a.kept===undefined
 detail.textContent=detail.hidden?'':'按账户规则另跳过 '+a.held+' 笔重复持仓'+(a.limit?'和 '+a.limit+' 笔超限价委托':'')+'。这些信号按零计后，十日净均 '+value(a.kept)+'。百万账户累计盈亏 '+Math.round(a.net_profit).toLocaleString('zh-CN')+' 元，扣除风范股份的贡献后为 '+Math.round(a.otherProfit).toLocaleString('zh-CN')+' 元。'
}
select.onchange=draw
draw()
</script>
</html>
