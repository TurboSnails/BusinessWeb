<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>摘帽前后 · L-309</title>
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
#sequence{display:grid;grid-template-columns:1fr 1fr 1fr;margin-top:20px}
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
#episode{padding:16px;margin:12px 0 0;background:#f2f6f8;border-radius:8px}
#episode p{color:#415e70;font-size:14px;margin:4px 0 10px}
#episode p{margin-bottom:0}
@media(max-width:590px){#episode{padding:12px 8px}#episode p{font-size:13px}button,.axis{grid-template-columns:37% 1fr 5.6em}strong{font-size:17px}}
</style>
<main>
<h1>摘帽后再买，还能赚多少？</h1>
<p>先看摘帽生效当天，再看次日开盘买入的十日收益。选择一组股票，查看每年的表现。</p>
<header aria-live="polite">
<h2><span id="rule"></span>　<span id="days"></span></h2>
<div id="sequence">
<div>首日跳空<strong id="gap"></strong></div>
<div>首日涨跌<strong id="ret"></strong></div>
<div>十日净均<strong id="net"></strong></div>
</div>
<p id="note"></p><p id="orders" style="font-size:14px;color:#a6edda;margin:6px 0 0"></p>
</header>
<section>
<label>比较六组
<select aria-label="切换比较指标">
<option value="net">十日净均</option><option value="gross">十日毛均</option>
<option value="gap">首日跳空</option><option value="ret">首日涨跌</option><option value="intraday">首日开盘至收盘</option>
<option value="style">净均减风格组毛均</option><option value="industry">净均减同行毛均</option><option value="tape">净均减量价组毛均</option>
<option value="early">2021 年前净均</option><option value="recent">2021 年起净均</option>
<option value="late">晚一天买入净均</option><option value="stress">双倍滑点净均</option>
<option value="median">净收益中位数</option>
<option value="gain">账户累计收益</option><option value="dd">账户最大回撤</option>
</select></label>
<div class="axis"><small>信号</small><small><span id="lo"></span><span>0</span><span id="hi"></span></small><small id="unit"></small></div>
<div id="rows"></div>
<div id="episode">
<h2>相近的跳空，随后表现如何？</h2><p id="market"></p>
</div>
<table><caption id="yearTitle"></caption><thead><tr><th>摘帽年</th><th>日期数</th><th>首日涨跌</th><th>十日净均</th></tr></thead><tbody id="years"></tbody></table>
</section>
<footer>
<p>2010 年至 2023 年 7 月的沪深 A 股。首日跳空、首日涨跌分别用开盘价、收盘价与此前最近有效收盘价比较，两者不能相加。原文组要求公告出现代码及与复牌或撤销相关的生效日期。</p>
<p>信号先按日平均，再按日期等权。未买到计零。账户从 100 万元起步，每笔最多 2%，每日最多 5 只，买入限价比参考价高 5%。六组样本有重叠，均为历史探索，未验证实盘成交。</p>
<a href="RESULTS.md">查看 L-309 回测报告</a>
</footer>
</main>
<script>
const data=__DATA__
const names={A:'全部摘帽',S:'原 ST',X:'原 *ST',U:'首日上涨',D:'首日未涨',V:'原文核对组'}
const el=id=>document.getElementById(id)
const value=(x,suffix='%')=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+suffix
let active='A'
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
 const pct=!['style','industry','tape'].includes(metric)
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
 el('days').textContent=a.n+' 条信号，匹配 '+a.matched+' 条 · '+a.dates+' 天'
 for(const id of ['gap','ret','net'])el(id).textContent=value(a[id])
 el('note').textContent='首日涨跌已含跳空。次日才买入，'+a.dates+' 个信号日中有 '+a.positive+' 天对应的交易净赚。'
 el('orders').textContent='模拟账户买入 '+a.buys+' 笔，累计收益 '+value(a.gain)+'，最大回撤 '+value(a.dd)+'。'
 el('yearTitle').textContent=names[active]+' · 逐年表现'
 el('years').innerHTML=Object.entries(a.annual).map(([y,r])=>'<tr><td>'+y+'</td><td>'+r.n+'</td><td>'+value(r.ret)+'</td><td class="'+(r.net<0?'loss':'')+'">'+value(r.net)+'</td></tr>').join('')
 el('market').textContent='每只股票选 5 只在规模、成交、动量、涨幅和跳空上相近的股票。它们的平均跳空为 '+value(a.peerGap)+'，后续十日毛均为 '+value(a.net-a.tape)+'。摘帽组扣费后比它们'+(a.tape<0?'低 ':'高 ')+Math.abs(a.tape*100).toFixed(3)+' 个百分点。'
}
select.onchange=draw
draw()
</script>
</html>
