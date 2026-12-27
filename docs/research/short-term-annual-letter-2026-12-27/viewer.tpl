<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>年报问询函的三个时点 · L-299</title>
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
<h1>年报问询函延期或回复后会涨吗？</h1>
<p>等到公告日收盘才判断信号，最早次日开盘买入。八组回测均未达到观察门槛。</p>
<header aria-live="polite">
<h2><span id="rule"></span>　<span id="days"></span></h2>
<div id="sequence">
<div>公告日涨跌<strong id="ret"></strong></div>
<div>隔夜跳空<strong id="overnight"></strong></div>
<div>次日买入十日净均<strong id="net"></strong></div>
</div>
<p id="note"></p>
</header>
<section>
<label>选择信号查看详情
<select aria-label="切换比较指标">
<option value="net">十日净均</option>
<option value="gross">十日毛均</option>
<option value="style">净均减同风格毛均</option>
<option value="industry">净均减同行业毛均</option>
<option value="tape">净均减同量价毛均</option>
<option value="peers">与相似股净均之差</option>
</select>
</label>
<div class="axis"><small>信号</small><small><span>−4</span><span>0</span><span>+4</span></small><small id="unit"></small></div>
<div id="rows"></div>
</section>
<footer>
<p>公告日取标注日或其后首个交易日。隔夜跳空截至买入开盘，两段都未计入十日收益。相对强弱按公告日涨幅与同池均值比较。</p>
<p>第二次延期和多次延期后回复有 77 对均模拟成交，其中 59 对持仓重叠。两组利润不能相加。</p>
<a href="RESULTS.md">查看 L-299 回测报告</a>
</footer>
</main>
<script>
const data=__DATA__
const names={D1:'第一次延期',D2:'第二次延期',R0:'回复前未见延期',R1:'一次延期后回复',R2:'多次延期后回复',R:'全部首次回复',RS:'回复当日偏强',RW:'回复当日未跑赢'}
const el=id=>document.getElementById(id)
const value=(x,suffix='%')=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+suffix
let active='D2'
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
 const pct=['net','gross'].includes(metric)
 el('unit').textContent=pct?'收益率':'百分点'
 for(const button of el('rows').children){
  const k=button.dataset.rule,x=data[k][metric],width=Math.abs(x)*1250
  const bar=button.querySelector('i')
  button.setAttribute('aria-pressed',String(k===active))
  bar.className=x<0?'neg':''
  bar.style.width=width+'%'
  bar.style.left=(x<0?50-width:50)+'%'
  button.querySelector('b').textContent=value(x,pct?'%':'')
 }
 const a=data[active]
 el('rule').textContent=names[active]
 el('days').textContent=a.matched+' 个事件，分布在 '+a.dates+' 个交易日'
 for(const id of ['ret','overnight','net'])el(id).textContent=value(a[id])
 el('note').textContent=a.drop5!==undefined?'去掉净收益最高的五个信号日，十日净均降至 '+value(a.drop5)+'，落后全部三项对照。':'十日毛均 '+value(a.gross)+'，扣费后相对同行业毛均差 '+value(a.industry,' 个百分点。')
}
select.onchange=draw
draw()
</script>
</html>
