<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>分红期间的转股窗口 · L-306</title>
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
#sequence{display:grid;grid-template-columns:1fr 1fr 1.1fr;margin-top:20px}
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
#rows button:nth-child(4){border-top:1px solid #bdcfd7}
table{width:100%;border-collapse:collapse;text-align:right;font-size:14px}
td,th{padding:6px 4px;border-bottom:1px solid #dbe4e8}
th:first-child,td:first-child{text-align:left}
caption{text-align:left;font-size:17px;font-weight:600;margin:18px 0 5px}
td:last-child{color:#00665c}td.loss:last-child{color:#a64b20}
@media(max-width:480px){td,th{padding:6px 1px;font-size:12px}select{max-width:62%}}
</style>
<main>
<h1>分红期间，暂停转股值得买吗？</h1>
<p>深市可转债 · 暂停或恢复转股首日开盘买，五个交易日后开盘卖。选择一行，查看当组收益由哪些年份贡献。</p>
<header aria-live="polite">
<h2><span id="rule"></span>　<span id="days"></span></h2>
<div id="sequence">
<div>五日毛均<strong id="gross"></strong></div>
<div>五日净均<strong id="net"></strong></div>
<div>净收益中位数<strong id="median"></strong></div>
</div>
<p id="note"></p>
<p id="orders" style="font-size:14px;color:#a6edda;margin:6px 0 0"></p>
</header>
<section>
<label>比较六组
<select aria-label="切换比较指标">
<option value="net">五日净均</option>
<option value="gross">五日毛均</option>
<option value="median">净收益中位数</option>
<option value="A">净均减同转股价值毛均</option>
<option value="B">净均减同类券毛均</option>
<option value="equal">同费率净均差</option>
<option value="drop">去最大五笔差值后</option>
<option value="double">双倍费用差值</option>
<option value="delay">晚一天交易差值</option>
</select>
</label>
<div class="axis"><small>入场日</small><small><span id="lo"></span><span>0</span><span id="hi"></span></small><small id="unit"></small></div>
<div id="rows"></div>
<table><caption id="yearTitle"></caption>
<thead><tr><th>年份</th><th>笔数</th><th>五日净均</th><th>差值¹</th><th>盈亏²（元）</th></tr></thead>
<tbody id="years"></tbody></table>
</section>
<footer>
<p>¹ 默认差值为目标净均减同日五只同类券的毛均，单位为百分点。同类券按价格、转股价值、发行规模和近期涨幅匹配。低溢价指前一日转股溢价率不超过 10%。</p>
<p>² 百万账户每份十万元，扣费及占款成本，按买入年归属。剔除最大五笔盈利只扣掉已成交订单的贡献，不重新分配资金。表中仅列有信号的年份。</p>
<p>六组均未通过观察标准。历史模拟无法保证开盘成交。</p>
<a href="RESULTS.md">查看 L-306 回测报告</a>
</footer>
</main>
<script>
const data=__DATA__
const names={IN:'暂停 · 全部',INlow:'暂停 · 低溢价',INhigh:'暂停 · 高溢价',OUT:'恢复 · 全部',OUTlow:'恢复 · 低溢价',OUThigh:'恢复 · 高溢价'}
const cash=x=>Math.round(x).toLocaleString('zh-CN')
const el=id=>document.getElementById(id)
const value=(x,suffix='%')=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+suffix
let active='INlow'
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
 const pct=['net','gross','median'].includes(metric)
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
 el('days').textContent=a.n+' 笔信号，'+a.positive+' 笔净赚'
 for(const id of ['gross','net','median'])el(id).textContent=value(a[id])
 el('note').textContent='与同类券毛均相差 '+value(a.B,' 个百分点。')+'去掉差值最大的五笔后，剩余差值均值为 '+value(a.drop,' 个百分点。')
 el('orders').textContent='百万账户成交 '+a.accepted+' 笔，累计盈亏 '+cash(a.after)+' 元。去掉盈利最高的五笔后为 '+cash(a.remaining)+' 元。'
 el('yearTitle').textContent=names[active]+' · 逐年表现'
 el('years').innerHTML=Object.entries(a.years).map(([y,r])=>'<tr><td>'+y+'</td><td>'+r.n+'</td><td>'+value(r.net)+'</td><td>'+value(r.B,'')+'</td><td class="'+(r.pnl<0?'loss':'')+'">'+cash(r.pnl)+'</td></tr>').join('')
}
select.onchange=draw
draw()
</script>
</html>
